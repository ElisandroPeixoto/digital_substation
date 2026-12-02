# Arquitetura

## Visão geral do Eclipse

O **Eclipse** é a plataforma (shell) que hospeda os aplicativos de simulação. O frontend é uma única SPA com
roteamento por hash: `#/` (Home), `#/about`, `#/digitalrelay` (app), `#/phaseengine` (app), `#/systemlab` (app), `#/overcurrent` (app), `#/iec61850` (app), `#/mbitconfig` (app) e `#/injecao/<sessão>` (pop-up do DigitalRelay).
O shell (`frontend/src/eclipse/EclipseShell.tsx`) desenha o header (logo, Home, About) e a Home com os ícones dos apps;
os apps ficam registrados em `frontend/src/eclipse/apps.ts`. Hoje existem o **SystemLab** (somente frontend: editor de unifilar e solver nodal em por unidade, em `frontend/src/systemlab/`; elementos Fonte, Barramento, Disjuntor, Chave, Transformador, Carga, TP e TC), o **PhaseEngine** (somente frontend: fasores, potências e componentes de sequência em `frontend/src/phaseengine/`, reaproveitando `phasor.ts` e `PhasorDiagram`) e o **DigitalRelay**
(tudo abaixo). O backend FastAPI serve a SPA e a API `/api` (hoje só do DigitalRelay); novos apps podem ganhar o seu
prefixo de rotas e compartilhar dados entre si pelo backend.

## DigitalRelay

```mermaid
flowchart LR
    RDB[(arquivo .rdb)] -->|upload| API
    subgraph Backend [FastAPI]
        API[main.py<br/>REST] --> RDBP[rdb.py<br/>OLE → txt]
        API --> SES[sessions.py<br/>sessões + tempo real]
        SES --> ENG[engine.py<br/>RelayEngine]
        ENG --> SEL[selogic.py<br/>equações]
        ENG --> PROT[protection.py<br/>50/51/27/59/81]
        ENG --> FLD[fieldsim.py<br/>falta + disjuntor]
        ENG --> PAN[panel.py<br/>LEDs + display]
        ENG --> DNP[dnp.py<br/>mapa DNP3]
        ENG --> SET[settings.py]
    end
    subgraph Frontend [React + TS]
        UI[Painel · Variáveis · DNP3 · Ajustes · SER]
    end
    UI <-->|"polling 100–500 ms + comandos"| API
```

## Backend (`backend/app`)

| Módulo | Responsabilidade |
|---|---|
| `rdb.py` | Abre o contêiner OLE (`olefile`), extrai `Relays/<nome>/set_*.txt` e `Misc/*.txt`; gera `.zip` por ajuste. |
| `settings.py` | Parser dos `set_*.txt` (`[INFO]`, `[classe]`, `NOME,"valor"` com aspas escapadas). Acesso por classe (`G`, `1..4`, `L1..L4`, `F`, `R`, `D1..D3`). |
| `selogic.py` | Interpretador SELogic (NOT/AND/OR/XOR, R_TRIG/F_TRIG, comparações, aritmética, comentários `#`). |
| `curves.py` | Curvas U1–U5 (IEEE) e C1–C5 (IEC). |
| `protection.py` | Elementos 50/51 (fase, neutro, terra, seq. negativa), 27/59 (tensão) e 81D (frequência), criados a partir do grupo ativo. |
| `fieldsim.py` | "Campo": fasores de corrente/tensão, tipos de falta, afundamento de tensão, modelo de disjuntor (tempos de abertura/fechamento). |
| `engine.py` | `RelayEngine`: ciclo de varredura, TRIP/CLOSE, religamento 79, lógica do usuário (SV, SC, MV, LT, OUT), grupos de ajuste, SER, snapshots. |
| `panel.py` | LEDs de alvo (com retenção), LEDs dos botões, pontos de display (DP). |
| `dnp.py` | Mapa DNP3: BO/BI/AI, banda morta, eventos, comandos Select/Operate/Direct. |
| `describe.py` | Rótulos legíveis (comentários, ALIAS do SER, textos de display). |
| `sessions.py` | Sessões e o laço de tempo real (varredura a cada 4 ms; velocidade 0,5×–10×). |
| `main.py` | API REST e entrega do frontend compilado. |

### Ciclo de varredura (`RelayEngine.step(dt)`)

1. Consome **um** evento da fila (botão pressionado/solto, pulso de bit remoto/OC/CC, target reset). Um evento por ciclo
   garante que `pressionar → soltar` gere bordas distintas para `R_TRIG`/`F_TRIG`.
2. Entradas digitais com *debounce* (ajustes `INxxxD`) e grandezas analógicas (fasores → valores secundários/primários).
3. Elementos de proteção.
4. `TR → TRIP` (retenção, `TDURD`, `ULTRIP`), religamento 79, `CL → CLOSE` (`CFD`, `ULCL`).
5. Lógica do usuário, **nesta ordem**: variáveis SV → contadores → variáveis matemáticas → latches → saídas OUT.
6. Disjuntor: bobinas (saídas de abertura/fechamento) → posição → entrada 52A (no ciclo seguinte).
7. Seleção de grupo de ajustes (`SS1..SS4`, atraso `TGR`), LEDs, SER e DNP3.

Cada equação é avaliada exatamente uma vez por ciclo (sem curto-circuito), para que os detectores de borda funcionem.

## Frontend (`frontend/src`)

| Arquivo | Conteúdo |
|---|---|
| `App.tsx` | Roteador por hash do Eclipse; contém o `DigitalRelayApp` (fluxo: upload → seleção do ajuste → simulador; restaura a sessão ao recarregar (localStorage)). |
| `eclipse/EclipseShell.tsx`, `eclipse/apps.ts` | Header (logo, Home/About), Home com ícones dos apps, About e registro de aplicativos. |
| `components/RelayFront.tsx`, `Lcd.tsx` | Frontal do relé; lógica do display (rotação dos pontos, menu MEDIÇÃO/ALVOS/STATUS) e dos botões. |
| `components/TestBench.tsx` | Tela inicial da simulação: disjuntor (campo), medição, entradas digitais (com IN101 auto/manual), saídas digitais, auxiliares. |
| `components/MeasurementCard.tsx` | Medição: módulo/ângulo primário e secundário, frequência, P/Q/S/FP. |
| `components/InjectionWindow.tsx`, `PhasorDiagram.tsx`, `phasor.ts` | Janela de injeção (pop-up em `#/injecao/<sessão>`): módulo/ângulo, primário/secundário, diagrama fasorial, componentes de sequência, falta. |
| `components/VariablesView.tsx` | Estado interno completo, com filtro e "só ativos". |
| `components/DnpView.tsx` | Comandos BO, BI, AI e eventos. |
| `components/SettingsView.tsx` | Consulta/edição dos ajustes e texto original. |
| `components/EventsView.tsx` | SER. |
| `api.ts`, `hooks.ts`, `types.ts` | Cliente REST (com fila ordenada para eventos de botão), `usePoll`, tipos. |

O estado do relé é obtido por **polling** (`/panel` a 10 Hz; `/state`, `/dnp`, `/ser` a 2–2,5 Hz quando a aba está aberta).
Os eventos de botão vão por `POST` em ordem (fila no cliente).


## Executável, launcher e PWA

- **Launcher** (`launcher.py`, entrada do `Eclipse.exe`): janela Tk com logo, lista dos aplicativos (ícones de `assets/app-icons/`, mesma lista de `frontend/src/eclipse/apps.ts`; `test_launcher.py` confere) e os botões *Executar*, *Sobre* e *Encerrar*. *Executar* sobe o uvicorn numa thread (porta 8000, ou a próxima livre até 8010; reaproveita um Eclipse que já esteja rodando) e abre o aplicativo com `msedge`/`chrome --app=<url>` (se o PWA estiver instalado, é a janela dele; sem Edge/Chrome, abre o navegador padrão). *Sobre* mostra só versão, data (do `CHANGELOG.md` embutido) e build = código do commit (`build_info.json`, gerado pelo `build-exe.ps1`), como no Sobre do sistema.
- **PWA**: `assets/manifest.webmanifest` (ícones `pwa-192.png`/`pwa-512.png`), `assets/sw.js` e `assets/offline.html`, servidos na raiz (Vite `publicDir`). O registro (`main.tsx`) só ocorre na versão compilada e passa a versão em `/sw.js?v=<versão>`: cada versão tem seu cache (`eclipse-<versão>`) e apaga os antigos. O service worker nunca intercepta `/api`; a navegação (index.html) é rede primeiro, e sem servidor mostra `offline.html`, que consulta `/api/sessions` a cada 2 s e recarrega quando o servidor volta; `/assets/*` (com hash) é cache primeiro. O PWA continua dependendo do servidor local (o motor roda em Python) e fica preso à origem `127.0.0.1:8000`.


## Exportação geral da simulação

O botão **⬇ Exportar simulação** do header (`eclipse/EclipseShell.tsx`, lógica em `eclipse/exportAll.ts`) baixa um único JSON, `eclipse-simulacao-AAAAMMDD-HHMM.json`, com o estado de todos os apps. Tudo é montado no navegador (o que só existe nele, como o diagrama do SystemLab, vem do `localStorage`; o resto, da API).

| Campo | Conteúdo |
|---|---|
| `format` / `version` | `eclipse-simulation` / 1; `exported_at`; `eclipse` = versão, build e commit |
| `digitalrelay.relays[]` | um item por relé em execução, no formato da exportação individual (`GET /sessions/<sid>/export`: ajustes com as edições, arquivos originais, injeção, entradas, forçamentos) + `front_panel` (textos e títulos dos botões) + `sid` |
| `systemlab` | `{format: 'eclipse-systemlab', settings, diagram}` (o mesmo do Exportar JSON do SystemLab); `null` se o diagrama está vazio |
| `iec61850` | `project` (visão: IEDs do SCL com as edições), `state` (estado completo: IEDs editados + originais do SCL, `GET /iec61850/state`) e `network` (latência, perda, VLAN, IEDs com cabo cortado) |
| `mirrored_bits.links[]` | `id`, `a`/`b` = `{sid, port}`, `cut`, `loss_pct` |
| `scada.state` | o `scada.state` do navegador (relés monitorados, intervalo, planilhas de mapa) |
| `connections` | as interconexões já resolvidas, com `sid` e nome do relé (`device`): SystemLab (IED ↔ relé e seus TC/TP/disjuntores, disjuntores compartilhados com monitores, TRIP/CLOSE e entradas de estado, sinalizações de equipamentos), IEC61850 (IED ↔ relé e os GOOSE publicador → assinante com os VBs), Mirrored Bits (relé/porta ↔ relé/porta) e os relés do SCADA |

Todas as referências entre apps usam o id da sessão (`sid`); a tabela `digitalrelay.relays[]` traz o `sid` de cada relé. 
### Importação geral

O botão **⬆ Importar simulação** (`eclipse/importAll.ts`) lê esse JSON e **substitui** a simulação atual (pede confirmação, mostrando o que o arquivo traz). Ordem: (1) apaga relés, links Mirrored Bits e o projeto IEC61850 atuais; (2) restaura o projeto IEC61850 (`POST /iec61850/state`) e a rede; (3) importa cada relé (`POST /sessions/import`, o mesmo do botão Importar JSON do DigitalRelay; a associação com o IED do SCL é refeita por ele) e guarda o mapa `sid antigo → sid novo`; (4) recria os links Mirrored Bits com os novos ids, corte e perda; (5) grava no navegador o diagrama do SystemLab (cada IED aponta para o novo `sid`; IED sem relé importado perde a associação, com aviso), as configurações, o estado do SCADA (relés remapeados, planilhas mantidas) e a lista de relés do DigitalRelay (`sel751.sim`); (6) recarrega a página. Itens que não puderam ser restaurados saem num aviso. Exportações antigas, sem `iec61850.state`, restauram o IEC a partir de `project` (sem os originais do SCL, então "restaurar original" passa a valer para o estado importado). `connections` é só informativo: as ligações são refeitas a partir dos dados de cada app. Limite: 8 relés (o do backend) e arquivo de 300 MB.
