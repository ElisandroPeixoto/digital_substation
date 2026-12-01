# Histórico de versões do Eclipse

Versionamento semântico (`MAIOR.MENOR.CORREÇÃO`). A versão fica em `frontend/package.json` e `backend/app/version.py`
(o teste `backend/tests/test_version.py` confere as duas e este arquivo); o histórico mostrado no app (Sobre → Histórico de versões)
fica em `frontend/src/eclipse/version.ts` e é repetido em `docs/historico-versoes.md`.

## 1.1.1 – 2026-12-01

- DigitalRelay: no cartão Disjuntor (campo) do SEL-787, chave Simular disjuntor (no lugar da opção "Simular o estado do disjuntor automaticamente" das Entradas digitais), com estado, operações e manobra do disjuntor de cada enrolamento.
- DigitalRelay: com Simular disjuntor desligado, a posição do disjuntor é desconsiderada na simulação (as correntes injetadas chegam sempre ao relé, mesmo após um trip), no SEL-751, SEL-311C e SEL-787.
- SystemLab: sinalizações do disjuntor e dos transformadores (ex.: disparo do relé de gás) ligadas a entradas digitais dos relés e simuladas direto do diagrama (Atuar/Normalizar).
- SystemLab: o disjuntor tem a sinalização fixa Estado do Disjuntor, que leva a posição à entrada digital escolhida em cada relé (num relé monitor vira a entrada de estado dele).
- SystemLab: TRIP e CLOSE do disjuntor por saídas digitais de relés do diagrama (só com Simular disjuntor ligado); um mesmo disjuntor pode ser compartilhado por um SEL-751 e um SEL-787, com todos vendo a mesma posição.
- SystemLab: no SEL-787, transformador de 2 ou 3 enrolamentos e disjuntores W1, W2 e W3 associáveis.
- DigitalRelay: disjuntor associado no SystemLab é comandado só por ele; o cartão Disjuntor (campo) mostra as associações (TRIP, CLOSE, estado) e trava as variáveis de abertura/fechamento e a entrada de estado.
- Executável: o index.html passa a sair sem cache e o run.ps1 recompila o frontend quando o dist está desatualizado (a versão mostrada não fica mais presa na anterior).

## 1.1.0 – 2026-11-27

- DigitalRelay: novo modelo SEL-311C (proteção de linha: distância mho/quadrilateral, 50/67/51, direcionais 32Q/32G/32P, LOP, SOTF, religamento 79), com frontal próprio e uso no SystemLab, SCADA, IEC61850 e MBitConfig.
- DigitalRelay: no cartão Disjuntor (campo) do SEL-751 e do SEL-311C, chave Simular disjuntor e escolha das variáveis de abertura, de fechamento e da entrada de estado (também respeitadas no SystemLab).
- DigitalRelay: coluna Ajuste (primário) nos Elementos de proteção (751, 787 e 311C); colunas × pickup e Tempo previsto removidas.
- SystemLab: carga ajustável por P e Q ou por S e FP, fonte por Ssc e relações ou por Isc, linha por R/X ou por |Z| e ângulo, com conversão automática entre os modos.
- SystemLab: diagrama fasorial das tensões e correntes do IED; ocultar o painel de comandos DNP3; janela de propriedades esticável; textos explicativos no botão Detalhes.
- Overcurrent: várias marcações fixas de corrente, cada uma com sua tabela de tempos.
- Sobre: histórico de versões em página própria.
- Executável: a janela de controle abre também com outro Eclipse em execução e o Encerrar fecha esse servidor (rota POST /api/shutdown).

## 1.0.0 – 2026-11-26

- Primeira versão numerada do Eclipse.
- Aplicativos: DigitalRelay (SEL-751, SEL-787 e SEL-2440), PhaseEngine, SystemLab, Overcurrent, IEC61850, MBitConfig e SCADA.
- SystemLab: marca de polaridade do TC e inversão da polaridade sem alterar o desenho.
