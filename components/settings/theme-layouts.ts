/**
 * Catálogo puramente visual dos layouts/temas da interface.
 * Nenhum dado daqui é usado em regras de negócio: serve ao seletor de
 * aparência e à janela-demo em miniatura.
 */

export type LayoutThemeId =
  | 'synapse'
  | 'aurora'
  | 'prisma'
  | 'command'
  | 'workbench'
  | 'ledger'
  | 'cockpit'
  | 'quantum'
  | 'apex'

export interface LayoutThemeColors {
  canvas: string
  surface: string
  sidebar: string
  sidebarActive: string
  topbar: string
  border: string
  text: string
  muted: string
  accent: string
  accent2: string
  accentSoft: string
  pillBg: string
  pillText: string
  okBg: string
  okText: string
}

export interface LayoutTheme {
  id: LayoutThemeId
  name: string
  description: string
  mode: 'light' | 'dark'
  colors: LayoutThemeColors
}

export const LAYOUT_THEMES: LayoutTheme[] = [
  {
    id: 'synapse',
    name: 'SYNAPSE',
    description: 'Padrão InoveJuris: superfícies claras, azul elétrico e ciano.',
    mode: 'light',
    colors: {
      canvas: '#f3f7fb',
      surface: '#ffffff',
      sidebar: '#ffffff',
      sidebarActive: '#edf5ff',
      topbar: '#ffffff',
      border: '#e3e8f2',
      text: '#16263f',
      muted: '#6f83a0',
      accent: '#2563eb',
      accent2: '#06b6d4',
      accentSoft: '#e8f1ff',
      pillBg: '#e8f1ff',
      pillText: '#2563eb',
      okBg: '#eaf8ef',
      okText: '#16a34a',
    },
  },
  {
    id: 'aurora',
    name: 'Aurora',
    description: 'Azul/ciano suaves com brilho aurora e superfícies translúcidas.',
    mode: 'light',
    colors: {
      canvas: '#eef6ff',
      surface: '#ffffff',
      sidebar: '#f7fbff',
      sidebarActive: '#e0f2fe',
      topbar: '#ffffff',
      border: '#d6e8f7',
      text: '#0c2a44',
      muted: '#5b7a96',
      accent: '#0284c7',
      accent2: '#22d3ee',
      accentSoft: '#e0f2fe',
      pillBg: '#e0f2fe',
      pillText: '#0369a1',
      okBg: '#ccfbf1',
      okText: '#0d9488',
    },
  },
  {
    id: 'prisma',
    name: 'Prisma',
    description: 'Violeta e magenta com cartões brancos e borda lilás.',
    mode: 'light',
    colors: {
      canvas: '#faf7ff',
      surface: '#ffffff',
      sidebar: '#fdfbff',
      sidebarActive: '#f3e8ff',
      topbar: '#ffffff',
      border: '#ece4f7',
      text: '#241b3a',
      muted: '#7a6b93',
      accent: '#7c3aed',
      accent2: '#ec4899',
      accentSoft: '#f3e8ff',
      pillBg: '#f3e8ff',
      pillText: '#6d28d9',
      okBg: '#eaf8ef',
      okText: '#16a34a',
    },
  },
  {
    id: 'command',
    name: 'Command',
    description: 'Command center escuro: azul-marinho profundo com ciano e violeta.',
    mode: 'dark',
    colors: {
      canvas: '#070d1a',
      surface: '#0e1730',
      sidebar: '#0a1225',
      sidebarActive: 'rgba(34, 211, 238, 0.12)',
      topbar: '#0b1428',
      border: '#1e2a45',
      text: '#e2e8f0',
      muted: '#8fa3c0',
      accent: '#22d3ee',
      accent2: '#8b5cf6',
      accentSoft: 'rgba(34, 211, 238, 0.14)',
      pillBg: 'rgba(34, 211, 238, 0.16)',
      pillText: '#67e8f9',
      okBg: 'rgba(52, 211, 153, 0.16)',
      okText: '#34d399',
    },
  },
  {
    id: 'workbench',
    name: 'Workbench',
    description: 'Mesa de trabalho quente: areia, papel e âmbar.',
    mode: 'light',
    colors: {
      canvas: '#faf7f2',
      surface: '#ffffff',
      sidebar: '#fffdf9',
      sidebarActive: '#fef3c7',
      topbar: '#ffffff',
      border: '#ece2d3',
      text: '#2b2118',
      muted: '#8a7560',
      accent: '#d97706',
      accent2: '#f59e0b',
      accentSoft: '#fef3c7',
      pillBg: '#fef3c7',
      pillText: '#b45309',
      okBg: '#eaf8ef',
      okText: '#16a34a',
    },
  },
  {
    id: 'ledger',
    name: 'Ledger',
    description: 'Livro-caixa claro: verde esmeralda e teal para números.',
    mode: 'light',
    colors: {
      canvas: '#f4faf7',
      surface: '#ffffff',
      sidebar: '#fbfffd',
      sidebarActive: '#d1fae5',
      topbar: '#ffffff',
      border: '#dcefe5',
      text: '#10271f',
      muted: '#5f7d72',
      accent: '#059669',
      accent2: '#14b8a6',
      accentSoft: '#d1fae5',
      pillBg: '#d1fae5',
      pillText: '#047857',
      okBg: '#d1fae5',
      okText: '#059669',
    },
  },
  {
    id: 'cockpit',
    name: 'Cockpit',
    description: 'Cabine escura com instrumentos âmbar e alerta vermelho.',
    mode: 'dark',
    colors: {
      canvas: '#0b1220',
      surface: '#111a2c',
      sidebar: '#0d1525',
      sidebarActive: 'rgba(245, 158, 11, 0.14)',
      topbar: '#0e1728',
      border: '#243147',
      text: '#e5edf8',
      muted: '#93a4bc',
      accent: '#f59e0b',
      accent2: '#ef4444',
      accentSoft: 'rgba(245, 158, 11, 0.16)',
      pillBg: 'rgba(245, 158, 11, 0.18)',
      pillText: '#fcd34d',
      okBg: 'rgba(52, 211, 153, 0.16)',
      okText: '#34d399',
    },
  },
  {
    id: 'quantum',
    name: 'Quantum',
    description: 'Vazio violeta com energia ciano e brilho neon.',
    mode: 'dark',
    colors: {
      canvas: '#0a0618',
      surface: '#130d2a',
      sidebar: '#0d0820',
      sidebarActive: 'rgba(139, 92, 246, 0.2)',
      topbar: '#100a24',
      border: '#2a2050',
      text: '#ede9fe',
      muted: '#a89ec9',
      accent: '#8b5cf6',
      accent2: '#22d3ee',
      accentSoft: 'rgba(139, 92, 246, 0.2)',
      pillBg: 'rgba(139, 92, 246, 0.22)',
      pillText: '#c4b5fd',
      okBg: 'rgba(52, 211, 153, 0.16)',
      okText: '#34d399',
    },
  },
  {
    id: 'apex',
    name: 'Apex',
    description: 'Preto nobuck com dourado e laranja: acabamento premium.',
    mode: 'dark',
    colors: {
      canvas: '#0c0a09',
      surface: '#171310',
      sidebar: '#120f0d',
      sidebarActive: 'rgba(234, 179, 8, 0.16)',
      topbar: '#141110',
      border: '#2d2620',
      text: '#f5efe6',
      muted: '#a89b88',
      accent: '#eab308',
      accent2: '#f97316',
      accentSoft: 'rgba(234, 179, 8, 0.16)',
      pillBg: 'rgba(234, 179, 8, 0.18)',
      pillText: '#fde047',
      okBg: 'rgba(52, 211, 153, 0.16)',
      okText: '#34d399',
    },
  },
]

export const DEFAULT_LAYOUT_THEME: LayoutThemeId = 'synapse'

export function isLayoutThemeId(value: unknown): value is LayoutThemeId {
  return typeof value === 'string' && LAYOUT_THEMES.some((theme) => theme.id === value)
}

export function getLayoutTheme(id: LayoutThemeId): LayoutTheme {
  return LAYOUT_THEMES.find((theme) => theme.id === id) ?? LAYOUT_THEMES[0]
}
