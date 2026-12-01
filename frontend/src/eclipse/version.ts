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
    version: '1.1.1',
    date: '2026-12-01',
    notes: [
      'DigitalRelay: no cartão Disjuntor (campo) do SEL-787, chave Simular disjuntor (no lugar da opção "Simular o estado do disjuntor automaticamente" das Entradas digitais), com estado, operações e manobra do disjuntor de cada enrolamento.',
      'DigitalRelay: com Simular disjuntor desligado, a posição do disjuntor é desconsiderada na simulação (as correntes injetadas chegam sempre ao relé, mesmo após um trip), no SEL-751, SEL-311C e SEL-787.',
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
