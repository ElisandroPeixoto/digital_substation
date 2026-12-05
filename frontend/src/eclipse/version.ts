// Controle de versão do Eclipse (versionamento semântico MAIOR.MENOR.CORREÇÃO).
// A versão vem do package.json (injetada pelo Vite); ao lançar uma versão nova, atualize o package.json,
// backend/app/version.py, o CHANGELOG.md da raiz, docs/historico-versoes.md e a lista VERSION_HISTORY abaixo.
declare const __APP_VERSION__: string
declare const __BUILD_DATE__: string
declare const __GIT_COMMIT__: string

export const APP_VERSION: string = __APP_VERSION__
export const BUILD_DATE: string = __BUILD_DATE__
export const GIT_COMMIT: string = __GIT_COMMIT__

export interface VersionEntry { version: string; date: string; notes: string[] }

/** Histórico de versões (mais recente primeiro), mostrado na página #/about/versoes. */
export const VERSION_HISTORY: VersionEntry[] = [
  {
    version: '1.3.1',
    date: '2026-12-05',
    notes: [
      'SEL-787: o SER passa a registrar os eventos. As listas SER1 a SER4 do 787 vêm separadas por espaço e o motor só aceitava vírgula, então nenhum bit (entradas, trips, saídas) era monitorado; agora aceita vírgula ou espaço (751, 311C e 2440 seguem iguais).',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-05',
    notes: [
      'Disjuntores: abertura monofásica. O tipo de abertura (Trifásica ou Monofásica) é escolhido no disjuntor do SystemLab e no cartão Disjuntor (campo) do DigitalRelay (751, 311C e 787, por enrolamento); no modo monofásico aparecem os botões para abrir e fechar as fases A, B e C.',
      'SystemLab: solver desequilibrado para fase aberta (e para fase aberta com falta): cada disjuntor com polos abertos e fechados vira uma porta série acoplada às redes de sequência 1, 2 e 0; correntes e tensões por fase em cada terminal, nos TCs e TPs e nos relés associados (fase aberta = corrente zero no TC).',
      'Os relés enxergam corrente zero na fase aberta; a entrada de estado do disjuntor (52A) vale 1 só com as três fases fechadas. A posição por fase é compartilhada entre o SystemLab e o DigitalRelay (bknet) e entra na exportação da simulação.',
      'SystemLab: corrigida a tensão de linha mostrada nos terminais em estudo de falta (estava √3 acima do valor real).',
      'Testes: test_breaker_poles.py (backend) e npm test no frontend (solver com fase aberta).',
      'Overcurrent: importa os relés do DigitalRelay (751, 787 e 311C) com os ajustes 50/51 do grupo ativo (TC, curva, dial, CT/MR e atrasos), pelo botão ⇩ DigitalRelay; importar de novo atualiza os relés já importados.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-01',
    notes: [
      'PWA instalável: o Eclipse tem manifest, ícones e service worker (cache do frontend, versão nova sempre buscada na rede e tela "servidor parado" que volta sozinha quando o servidor responde); a simulação continua no servidor local.',
      'Launcher renovado: janela maior com o logo, a lista dos aplicativos com ícones e os botões Executar (sobe o servidor e abre o Eclipse como aplicativo/PWA numa janela própria), Sobre (versão, data e build) e Encerrar.',
      'SystemLab: aviso de bases de tensão conflitantes (laço de transformadores com relações incompatíveis, ex.: um 69/13,8 kV ligado numa barra de 34,5 kV em paralelo com um 34,5/13,8 kV), no Resumo do sistema e nos elementos envolvidos; antes um lado do disjuntor mostrava kV e A numa base errada sem nenhum aviso.',
      'SystemLab: atalhos Ctrl+Z (desfaz as alterações do diagrama, até 100 passos) e B (abre/fecha o disjuntor sob o mouse ou selecionado); botão Atalhos de teclado no Resumo do sistema lista todos os atalhos.',
      'Header do Eclipse: botão Exportar simulação, que baixa um único JSON com os relés do DigitalRelay, o diagrama do SystemLab, o projeto IEC61850, os links Mirrored Bits, o estado do SCADA e todas as interconexões entre eles.',
      'Header do Eclipse: botão Importar simulação, que recria a simulação inteira a partir do JSON de Exportar simulação (relés, SystemLab, IEC61850 com as edições, Mirrored Bits e SCADA) refazendo as interconexões com os novos ids dos relés; substitui a simulação atual, com confirmação.',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-12-01',
    notes: [
      'DigitalRelay: no cartão Disjuntor (campo) do SEL-787, chave Simular disjuntor (no lugar da opção "Simular o estado do disjuntor automaticamente" das Entradas digitais), com estado, operações e manobra do disjuntor de cada enrolamento.',
      'DigitalRelay: com Simular disjuntor desligado, a posição do disjuntor é desconsiderada na simulação (as correntes injetadas chegam sempre ao relé, mesmo após um trip), no SEL-751, SEL-311C e SEL-787.',
      'SystemLab: sinalizações do disjuntor e dos transformadores (ex.: disparo do relé de gás) ligadas a entradas digitais dos relés e simuladas direto do diagrama (Atuar/Normalizar).',
      'SystemLab: o disjuntor tem a sinalização fixa Estado do Disjuntor, que leva a posição à entrada digital escolhida em cada relé (num relé monitor vira a entrada de estado dele).',
      'SystemLab: TRIP e CLOSE do disjuntor por saídas digitais de relés do diagrama (só com Simular disjuntor ligado); um mesmo disjuntor pode ser compartilhado por um SEL-751 e um SEL-787, com todos vendo a mesma posição.',
      'SystemLab: no SEL-787, transformador de 2 ou 3 enrolamentos e disjuntores W1, W2 e W3 associáveis.',
      'DigitalRelay: disjuntor associado no SystemLab é comandado só por ele; o cartão Disjuntor (campo) mostra as associações (TRIP, CLOSE, estado) e trava as variáveis de abertura/fechamento e a entrada de estado.',
      'Executável: o index.html passa a sair sem cache e o run.ps1 recompila o frontend quando o dist está desatualizado (a versão mostrada não fica mais presa na anterior).',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-11-27',
    notes: [
      'DigitalRelay: novo modelo SEL-311C (proteção de linha: distância mho/quadrilateral, 50/67/51, direcionais 32Q/32G/32P, LOP, SOTF, religamento 79), com frontal próprio e uso no SystemLab, SCADA, IEC61850 e MBitConfig.',
      'DigitalRelay: no cartão Disjuntor (campo) do SEL-751 e do SEL-311C, chave Simular disjuntor e escolha das variáveis de abertura, de fechamento e da entrada de estado (também respeitadas no SystemLab).',
      'DigitalRelay: coluna Ajuste (primário) nos Elementos de proteção (751, 787 e 311C); colunas × pickup e Tempo previsto removidas.',
      'SystemLab: carga ajustável por P e Q ou por S e FP, fonte por Ssc e relações ou por Isc, linha por R/X ou por |Z| e ângulo, com conversão automática entre os modos.',
      'SystemLab: diagrama fasorial das tensões e correntes do IED; ocultar o painel de comandos DNP3; janela de propriedades esticável; textos explicativos no botão Detalhes.',
      'Overcurrent: várias marcações fixas de corrente, cada uma com sua tabela de tempos.',
      'Sobre: histórico de versões em página própria.',
      'Executável: a janela de controle abre também com outro Eclipse em execução e o Encerrar fecha esse servidor (rota POST /api/shutdown).',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-11-26',
    notes: [
      'Primeira versão numerada do Eclipse.',
      'Aplicativos: DigitalRelay (SEL-751, SEL-787 e SEL-2440), PhaseEngine, SystemLab, Overcurrent, IEC61850, MBitConfig e SCADA.',
      'SystemLab: marca de polaridade do TC e inversão da polaridade sem alterar o desenho.',
    ],
  },
]
