/**
 * Aparência do ambiente de homologação.
 *
 * A configuração é global (organization_id nulo), vive em `system_settings`
 * na chave `environment_appearance` e vale SOMENTE para o ambiente `test`.
 * Guardamos apenas booleanos de uma lista fechada: nada de HTML, texto livre
 * ou valores arbitrários vindos do banco. O núcleo (`ribbon` + `logoBadge`)
 * não pode ser desligado, nem pela tela, nem pela gravação, nem pela leitura.
 */

export const ENV_APPEARANCE_KEY = 'environment_appearance'
export const ENV_APPEARANCE_TAG = 'environment-appearance'
export const ENV_APPEARANCE_VERSION = 1

export const ENV_UI_LAYER_IDS = [
  'theme',
  'topbar',
  'stripes',
  'ribbon',
  'frame',
  'hazard',
  'watermark',
  'logoBadge',
  'tabTitle',
  'headerChip',
  'avatarRing',
  'sidebarTint',
  'kpiStamp',
  'toast',
] as const

export type EnvUiLayer = (typeof ENV_UI_LAYER_IDS)[number]

export type EnvUiConfig = Record<EnvUiLayer, boolean> & {
  v: typeof ENV_APPEARANCE_VERSION
}

/**
 * Núcleo inegociável: mesmo que alguém edite o banco direto, a faixa com texto
 * e o selo ao lado do logo continuam aparecendo na homologação.
 */
export const ENV_UI_LOCKED: readonly EnvUiLayer[] = ['ribbon', 'logoBadge']

export const ENV_UI_DEFAULTS: EnvUiConfig = {
  v: ENV_APPEARANCE_VERSION,
  theme: true,
  topbar: true,
  stripes: true,
  ribbon: true,
  frame: false,
  hazard: false,
  watermark: false,
  logoBadge: true,
  tabTitle: true,
  headerChip: true,
  avatarRing: true,
  sidebarTint: false,
  kpiStamp: true,
  toast: true,
}

export type EnvUiItem = {
  id: EnvUiLayer
  label: string
  description: string
  group: 'existing' | 'chrome' | 'navigation' | 'content' | 'entry'
  existing?: boolean
}

export const ENV_UI_ITEMS: readonly EnvUiItem[] = [
  { id: 'theme', label: 'Tema âmbar global', description: 'Marca, botões e destaques trocam do azul para o laranja.', group: 'existing', existing: true },
  { id: 'topbar', label: 'Faixa superior de 5px', description: 'Gradiente laranja fixo no topo da janela.', group: 'existing', existing: true },
  { id: 'stripes', label: 'Listras diagonais sutis', description: 'Textura de ~4,5% de opacidade no fundo do sistema.', group: 'existing', existing: true },
  { id: 'ribbon', label: 'Faixa com texto fixo', description: '“Ambiente de homologação · dados fictícios” sempre visível.', group: 'chrome' },
  { id: 'frame', label: 'Moldura da janela', description: 'Contorno âmbar de 3px em volta de toda a área do sistema.', group: 'chrome' },
  { id: 'hazard', label: 'Cantoneira de fita de obra', description: 'Listras diagonais nos cantos, estilo “área em teste”.', group: 'chrome' },
  { id: 'watermark', label: 'Marca d’água no conteúdo', description: 'Texto grande e repetido por trás das telas, bem discreto.', group: 'chrome' },
  { id: 'logoBadge', label: 'Selo ao lado do logo', description: 'Pill “HOMOLOGAÇÃO” com ponto pulsante na sidebar.', group: 'navigation' },
  { id: 'tabTitle', label: 'Título da aba prefixado', description: '“[HOMOLOG]” no título do navegador.', group: 'navigation' },
  { id: 'headerChip', label: 'Chip no topo do app', description: '“Dados fictícios” ao lado da busca global.', group: 'navigation' },
  { id: 'avatarRing', label: 'Anel no avatar', description: 'Contorno âmbar no avatar do usuário.', group: 'navigation' },
  { id: 'sidebarTint', label: 'Sidebar levemente âmbar', description: 'Fundo amanteigado para diferenciar sem mudar a estrutura.', group: 'navigation' },
  { id: 'kpiStamp', label: 'Selo nos indicadores', description: 'Cada KPI do dashboard ganha a etiqueta “SIMULADO”.', group: 'content' },
  { id: 'toast', label: 'Aviso ao entrar', description: 'Toast “Você está na homologação” na primeira tela da sessão.', group: 'entry' },
]

export const ENV_UI_GROUP_TITLES: Record<EnvUiItem['group'], string> = {
  existing: 'Já existe hoje',
  chrome: 'Moldura do app',
  navigation: 'Navegação',
  content: 'Conteúdo',
  entry: 'Entrada na sessão',
}

export const ENV_UI_GROUP_ORDER: readonly EnvUiItem['group'][] = [
  'existing',
  'chrome',
  'navigation',
  'content',
  'entry',
]

export const ENV_UI_PRESETS: Record<'minimo' | 'recomendado' | 'maximo', readonly EnvUiLayer[]> = {
  minimo: ['theme', 'topbar', 'ribbon', 'logoBadge'],
  recomendado: ['theme', 'topbar', 'ribbon', 'logoBadge', 'tabTitle', 'headerChip', 'avatarRing', 'kpiStamp', 'toast'],
  maximo: ENV_UI_LAYER_IDS,
}

export function isEnvUiLayer(value: unknown): value is EnvUiLayer {
  return typeof value === 'string' && (ENV_UI_LAYER_IDS as readonly string[]).includes(value)
}

/**
 * Normaliza qualquer valor vindo do banco ou do navegador:
 * - chaves desconhecidas e valores não booleanos são descartados;
 * - formato antigo (array de camadas ligadas) continua aceito;
 * - o núcleo é religado no fim.
 */
export function resolveEnvUi(raw: unknown): EnvUiConfig {
  const out: EnvUiConfig = { ...ENV_UI_DEFAULTS }

  if (Array.isArray(raw)) {
    for (const layer of raw) {
      if (isEnvUiLayer(layer)) out[layer] = true
    }
  } else if (raw && typeof raw === 'object') {
    const source = raw as Record<string, unknown>
    for (const layer of ENV_UI_LAYER_IDS) {
      if (typeof source[layer] === 'boolean') out[layer] = source[layer] as boolean
    }
  }

  for (const locked of ENV_UI_LOCKED) out[locked] = true

  return out
}

/** Configuração “tudo desligado”: usada em produção e como fallback neutro. */
export function disabledEnvUi(): EnvUiConfig {
  const out = { v: ENV_APPEARANCE_VERSION } as EnvUiConfig
  for (const layer of ENV_UI_LAYER_IDS) out[layer] = false
  return out
}

/** Tudo desligado, exceto o núcleo inegociável. */
export function lockedOnlyEnvUi(): EnvUiConfig {
  const out = disabledEnvUi()
  for (const locked of ENV_UI_LOCKED) out[locked] = true
  return out
}

export function activeEnvUiLayers(config: EnvUiConfig): EnvUiLayer[] {
  return ENV_UI_LAYER_IDS.filter((layer) => config[layer])
}

/** Configuração de um preset (o núcleo sempre entra). */
export function presetEnvUi(preset: keyof typeof ENV_UI_PRESETS): EnvUiConfig {
  const enabled = new Set<EnvUiLayer>(ENV_UI_PRESETS[preset])
  const raw: Record<string, boolean> = {}
  for (const layer of ENV_UI_LAYER_IDS) raw[layer] = enabled.has(layer)
  return resolveEnvUi(raw)
}

/** Compara só as camadas (ignora a versão do payload). */
export function sameEnvUi(a: EnvUiConfig, b: EnvUiConfig): boolean {
  return ENV_UI_LAYER_IDS.every((layer) => a[layer] === b[layer])
}

/** Nome do preset que corresponde exatamente à configuração, se houver. */
export function matchEnvUiPreset(config: EnvUiConfig): keyof typeof ENV_UI_PRESETS | null {
  for (const preset of Object.keys(ENV_UI_PRESETS) as Array<keyof typeof ENV_UI_PRESETS>) {
    if (sameEnvUi(config, presetEnvUi(preset))) return preset
  }
  return null
}
