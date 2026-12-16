/**
 * Lógica pura do módulo Usuários & Organizações (desenho aprovado por Al).
 *
 * Traduz níveis em linguagem de gente — "Não vê" / "Só vê" / "Pode mexer" —
 * para os slugs EXISTENTES de `permissions` (sem migrar slug nenhum) e de
 * volta. Regras que esta lógica garante:
 *
 * - Ninguém perde nem ganha acesso silenciosamente: ajustar uma área só mexe
 *   nos slugs daquela área; o resto do acesso efetivo é preservado slug a
 *   slug (perfil + exceções permitir/negar).
 * - Estado que não cabe num nível é "personalizado" — nunca achatado para o
 *   nível mais próximo.
 * - `clients.minor.read` (cadastro de menor, decisão D4 pendente) NUNCA é
 *   concedido por aqui: é removido de qualquer alvo e o cadeado fica desligado.
 * - Excluir é cadeado separado do nível "Pode mexer" e exige confirmação.
 * - Fornecedor e responsável usam hoje os mesmos slugs de clientes
 *   (`clients.*`): as subáreas são ligadas e a tela diz isso, em vez de fingir
 *   um controle que o banco não tem.
 */

export const MINOR_SLUG = 'clients.minor.read'

export type Nivel = 'none' | 'read' | 'operate'
export type NivelDerivado = Nivel | 'personalizado'

export const ROTULO_NIVEL_ACESSO: Record<NivelDerivado, string> = {
  none: 'Não vê',
  read: 'Só vê',
  operate: 'Pode mexer',
  personalizado: 'Personalizado',
}

export const FRASE_NIVEL: Record<Nivel, string> = {
  none: 'Não vê esta área no menu e não abre as telas dela.',
  read: 'Vê e consulta, mas não cria, não edita e não exclui.',
  operate: 'Vê, cria e edita. Excluir continua sendo um cadeado separado.',
}

/** Slugs existentes por prefixo (catálogo real; CRUD varia por módulo). */
export const PREFIX_SLUGS: Record<string, string[]> = {
  dashboard: ['dashboard.read'],
  tasks: ['tasks.read', 'tasks.create', 'tasks.update', 'tasks.delete'],
  clients: ['clients.read', 'clients.create', 'clients.update', 'clients.delete'],
  lawyers: ['lawyers.read', 'lawyers.create', 'lawyers.update', 'lawyers.delete'],
  processes: ['processes.read', 'processes.create', 'processes.update', 'processes.delete'],
  contracts: ['contracts.read', 'contracts.create', 'contracts.update', 'contracts.delete'],
  receivables: ['receivables.read', 'receivables.create', 'receivables.update'],
  cashflow: ['cashflow.read', 'cashflow.create', 'cashflow.update', 'cashflow.delete'],
  products: ['products.read', 'products.create', 'products.update', 'products.delete'],
  diseases: ['diseases.read', 'diseases.create', 'diseases.update', 'diseases.delete'],
  indicators: ['indicators.read', 'indicators.create', 'indicators.update', 'indicators.delete'],
  prazos: ['prazos.read', 'prazos.create', 'prazos.update', 'prazos.delete'],
  calendario: ['calendario.read', 'calendario.create', 'calendario.update'],
  publicacoes: ['publicacoes.read', 'publicacoes.create', 'publicacoes.update'],
  documents: ['documents.read', 'documents.create', 'documents.update', 'documents.delete'],
  doc_templates: ['doc_templates.read', 'doc_templates.create', 'doc_templates.update', 'doc_templates.delete'],
  doc_generation: ['doc_generation.create'],
  leads: ['leads.read', 'leads.create', 'leads.update'],
  reports: ['reports.read', 'reports.create'],
  users: ['users.read', 'users.create', 'users.update', 'users.delete'],
  settings: ['settings.read', 'settings.update'],
  audit: ['audit.read', 'audit.delete'],
}

export const EXTRA_SLUGS = ['members.manage', 'backup.create'] as const

/** Todos os slugs que o painel gerencia (o resto é preservado como está). */
export const CATALOGO_SLUGS: string[] = Array.from(
  new Set([...Object.values(PREFIX_SLUGS).flat(), ...EXTRA_SLUGS])
).sort()

export type Subarea = {
  id: string
  rotulo: string
  prefixes: string[]
  /** Subáreas que dividem os mesmos slugs (não dá para separar no banco). */
  ligadaA?: string
  nota?: string
}

export type Area = {
  id: string
  rotulo: string
  descricao: string
  prefixes: string[]
  extraSlugs?: string[]
  subareas?: Subarea[]
  menu: string[]
}

export const AREAS: Area[] = [
  {
    id: 'parceiros',
    rotulo: 'Parceiros',
    descricao: 'Clientes, indicadores e comissões, fornecedores e responsáveis.',
    prefixes: ['clients', 'indicators'],
    menu: ['Parceiros'],
    subareas: [
      { id: 'clientes', rotulo: 'Clientes', prefixes: ['clients'] },
      { id: 'indicadores', rotulo: 'Indicadores e comissões', prefixes: ['indicators'] },
      {
        id: 'fornecedores',
        rotulo: 'Fornecedores',
        prefixes: ['clients'],
        ligadaA: 'clientes',
        nota: 'Hoje fornecedor usa o mesmo acesso de clientes no sistema: mudar um muda o outro.',
      },
      {
        id: 'responsaveis',
        rotulo: 'Responsáveis e menor',
        prefixes: ['clients'],
        ligadaA: 'clientes',
        nota: 'Responsável usa o mesmo acesso de clientes. O cadastro de menor tem cadeado próprio, desligado.',
      },
    ],
  },
  {
    id: 'documentos',
    rotulo: 'Documentos',
    descricao: 'Arquivos, modelos e geração de documentos.',
    prefixes: ['documents', 'doc_templates', 'doc_generation'],
    menu: ['Documentos'],
  },
  {
    id: 'processos',
    rotulo: 'Processos',
    descricao: 'Processos e publicações.',
    prefixes: ['processes', 'publicacoes'],
    menu: ['Processos', 'Publicações'],
  },
  {
    id: 'contratos',
    rotulo: 'Contratos',
    descricao: 'Contratos do escritório.',
    prefixes: ['contracts'],
    menu: ['Contratos'],
  },
  {
    id: 'financeiro',
    rotulo: 'Financeiro',
    descricao: 'Contas a receber e fluxo de caixa — valores do escritório.',
    prefixes: ['receivables', 'cashflow'],
    menu: ['Contas a Receber', 'Fluxo de Caixa'],
  },
  {
    id: 'agenda',
    rotulo: 'Agenda',
    descricao: 'Calendário, prazos e tarefas.',
    prefixes: ['calendario', 'prazos', 'tasks'],
    menu: ['Calendário', 'Prazos'],
  },
  {
    id: 'relatorios',
    rotulo: 'Relatórios',
    descricao: 'Relatórios do escritório.',
    prefixes: ['reports'],
    menu: ['Relatórios'],
  },
  {
    id: 'usuarios',
    rotulo: 'Usuários e organizações',
    descricao: 'Quem entra, organizações, configurações e auditoria.',
    prefixes: ['users', 'settings', 'audit'],
    extraSlugs: ['members.manage', 'backup.create'],
    menu: ['Usuários & Organizações', 'Configurações', 'Auditoria'],
  },
]

/** Prefixos fora das áreas do desenho: preservados, nunca mexidos em silêncio. */
export const PREFIXOS_PRESERVADOS = ['dashboard', 'lawyers', 'leads', 'products', 'diseases']

export function slugsDaArea(area: Area): string[] {
  const out = new Set<string>()
  for (const p of area.prefixes) for (const s of PREFIX_SLUGS[p] || []) out.add(s)
  for (const s of area.extraSlugs || []) out.add(s)
  out.delete(MINOR_SLUG)
  return Array.from(out).sort()
}

export function slugsDoNivel(area: Area, nivel: Nivel): string[] {
  if (nivel === 'none') return []
  const todos = slugsDaArea(area)
  if (nivel === 'read') return todos.filter((s) => s.endsWith('.read'))
  // Pode mexer = ver + criar + editar (+ gerar documento, + gerenciar membros
  // na área de usuários). Excluir NÃO entra: é cadeado separado.
  // Parceiros: mexer é em clientes/fornecedores/responsáveis; escrever
  // comissões de indicador é o cadeado "comissões", separado do nível.
  if (area.id === 'parceiros') {
    return todos.filter(
      (s) => !s.endsWith('.delete') && !(s.startsWith('indicators.') && s !== 'indicators.read')
    )
  }
  return todos.filter((s) => !s.endsWith('.delete'))
}

export function slugsExcluir(area: Area): string[] {
  return slugsDaArea(area).filter((s) => s.endsWith('.delete'))
}

const igual = (a: Set<string>, b: string[]) =>
  a.size === b.length && b.every((s) => a.has(s))

export type NivelInfo = {
  nivel: NivelDerivado
  /** Cadeado de excluir ligado (todas as exclusões da área). */
  excluir: boolean
  /** Parte das exclusões ligada — estado personalizado no cadeado. */
  excluirParcial: boolean
  presentes: string[]
}

/** Deriva o nível do acesso efetivo. Não representável = personalizado. */
export function nivelDaArea(efetivo: Iterable<string>, area: Area): NivelInfo {
  const eff = new Set(efetivo)
  const daArea = slugsDaArea(area)
  const presentes = daArea.filter((s) => eff.has(s))
  const presenteSet = new Set(presentes)
  const excluirSlugs = slugsExcluir(area)
  const excluirPresentes = excluirSlugs.filter((s) => eff.has(s))
  const excluir = excluirSlugs.length > 0 && excluirPresentes.length === excluirSlugs.length
  const excluirParcial = excluirPresentes.length > 0 && !excluir

  // Parceiros: o nível da área é o nível de clientes; comissões são cadeado
  // à parte, então indicators.create/update não tornam a área personalizada.
  if (area.id === 'parceiros') {
    const clientes = presentes.filter((s) => s.startsWith('clients.'))
    const indicadores = presentes.filter((s) => s.startsWith('indicators.'))
    const indicadoresOk =
      igual(new Set(indicadores), []) ||
      igual(new Set(indicadores), ['indicators.read']) ||
      ['indicators.read', 'indicators.create', 'indicators.update'].every((s) =>
        indicadores.includes(s)
      )
    if (indicadoresOk) {
      for (const nivel of ['none', 'read', 'operate'] as Nivel[]) {
        const esperado = slugsDoNivel(area, nivel).filter((s) => s.startsWith('clients.'))
        const semExcluir = clientes.filter((s) => !s.endsWith('.delete'))
        if (igual(new Set(semExcluir), esperado)) {
          const temExcluir = clientes.includes('clients.delete')
          if (nivel === 'operate' || !temExcluir) {
            return { nivel, excluir: temExcluir && excluir, excluirParcial, presentes }
          }
        }
      }
    }
    return { nivel: 'personalizado', excluir, excluirParcial, presentes }
  }
  for (const nivel of ['none', 'read', 'operate'] as Nivel[]) {
    if (igual(presenteSet, slugsDoNivel(area, nivel))) {
      return { nivel, excluir: false, excluirParcial: false, presentes }
    }
  }
  // Pode mexer + cadeado de excluir (todo ou parte) continua representável:
  // o nível é "Pode mexer" e o cadeado mostra o estado real.
  const operate = slugsDoNivel(area, 'operate')
  const semExcluir = presentes.filter((s) => !s.endsWith('.delete'))
  if (igual(new Set(semExcluir), operate) && excluirPresentes.length > 0) {
    return { nivel: 'operate', excluir, excluirParcial, presentes }
  }
  return { nivel: 'personalizado', excluir, excluirParcial, presentes }
}

/**
 * Aplica um nível a UMA área sobre o acesso efetivo atual, preservando todo
 * o resto slug a slug. `excluir` undefined mantém o cadeado como está.
 */
export function aplicarNivel(
  efetivoAtual: Iterable<string>,
  area: Area,
  nivel: Nivel,
  excluir?: boolean
): string[] {
  const atual = new Set(efetivoAtual)
  const daArea = new Set(slugsDaArea(area))
  const excluirSlugs = slugsExcluir(area)
  const manterExcluir =
    excluir === undefined ? excluirSlugs.filter((s) => atual.has(s)) : excluir ? excluirSlugs : []
  const alvo = new Set<string>()
  for (const s of atual) if (!daArea.has(s)) alvo.add(s)
  for (const s of slugsDoNivel(area, nivel)) alvo.add(s)
  // Parceiros: preserva o cadeado de comissões como está (só some se a área
  // inteira deixar de ser vista).
  if (area.id === 'parceiros' && nivel !== 'none') {
    for (const s of ['indicators.create', 'indicators.update', 'indicators.delete']) {
      if (atual.has(s)) alvo.add(s)
    }
  }
  // Cadeado de excluir só faz sentido junto de "Pode mexer".
  if (nivel === 'operate') for (const s of manterExcluir) alvo.add(s)
  alvo.delete(MINOR_SLUG)
  return Array.from(alvo).sort()
}

export type Preset = {
  id: string
  rotulo: string
  descricao: string
  /** Níveis por área. */
  niveis: Record<string, Nivel>
  excluir: boolean
  /** Slugs preservados que o perfil pronto também define. */
  extras: string[]
  /** Nomes de perfil do banco que correspondem a este perfil pronto. */
  nomesBanco: string[]
}

const ler = (prefixes: string[]) =>
  prefixes.flatMap((p) => (PREFIX_SLUGS[p] || []).filter((s) => s.endsWith('.read')))
const mexer = (prefixes: string[]) =>
  prefixes.flatMap((p) => (PREFIX_SLUGS[p] || []).filter((s) => !s.endsWith('.delete')))

export const PRESETS: Preset[] = [
  {
    id: 'socio',
    rotulo: 'Sócio / Administrador',
    descricao: 'Vê e mexe em tudo, incluindo valores, comissões e usuários. O cadastro de menor continua desligado.',
    niveis: Object.fromEntries(AREAS.map((a) => [a.id, 'operate' as Nivel])),
    excluir: true,
    extras: [...mexer(PREFIXOS_PRESERVADOS), 'lawyers.delete', 'products.delete', 'diseases.delete'],
    nomesBanco: ['administrador', 'sócio', 'socio', 'admin'],
  },
  {
    id: 'advogado',
    rotulo: 'Advogado',
    descricao: 'Trabalha nos casos: parceiros, documentos, processos, contratos e agenda. Vê valores, não mexe neles.',
    niveis: {
      parceiros: 'operate', documentos: 'operate', processos: 'operate', contratos: 'operate',
      financeiro: 'read', agenda: 'operate', relatorios: 'read', usuarios: 'none',
    },
    excluir: false,
    extras: ['dashboard.read', 'lawyers.read', ...mexer(['leads']), 'products.read', 'diseases.read'],
    nomesBanco: ['advogado'],
  },
  {
    id: 'assistente',
    rotulo: 'Assistente',
    descricao: 'Apoia o dia a dia: cadastra parceiros, gera documentos e cuida da agenda. Não vê valores.',
    niveis: {
      parceiros: 'operate', documentos: 'operate', processos: 'read', contratos: 'read',
      financeiro: 'none', agenda: 'operate', relatorios: 'none', usuarios: 'none',
    },
    excluir: false,
    extras: ['dashboard.read', ...mexer(['leads'])],
    nomesBanco: ['assistente', 'estagiário', 'estagiario', 'secretária', 'secretaria'],
  },
  {
    id: 'financeiro',
    rotulo: 'Financeiro',
    descricao: 'Cuida dos valores e das comissões. Consulta parceiros e contratos, não mexe nos casos.',
    niveis: {
      parceiros: 'read', documentos: 'read', processos: 'none', contratos: 'read',
      financeiro: 'operate', agenda: 'read', relatorios: 'operate', usuarios: 'none',
    },
    excluir: false,
    extras: ['dashboard.read'],
    nomesBanco: ['financeiro'],
  },
  {
    id: 'leitura',
    rotulo: 'Somente leitura',
    descricao: 'Só consulta o trabalho do escritório. Não vê valores nem usuários.',
    niveis: {
      parceiros: 'read', documentos: 'read', processos: 'read', contratos: 'read',
      financeiro: 'none', agenda: 'read', relatorios: 'read', usuarios: 'none',
    },
    excluir: false,
    extras: ['dashboard.read', 'lawyers.read', 'leads.read'],
    nomesBanco: ['somente leitura', 'leitura', 'viewer', 'consulta'],
  },
]

/** Acesso efetivo alvo de um perfil pronto (sem o cadastro de menor, nunca). */
export function alvoDoPreset(preset: Preset, preservarDesconhecidos: Iterable<string> = []): string[] {
  const alvo = new Set<string>()
  for (const area of AREAS) {
    const nivel = preset.niveis[area.id] || 'none'
    for (const s of slugsDoNivel(area, nivel)) alvo.add(s)
    if (preset.excluir && nivel === 'operate') for (const s of slugsExcluir(area)) alvo.add(s)
  }
  // Indicadores: quem não é financeiro/sócio só consulta comissões, mesmo
  // quando "Pode mexer" em Parceiros (o nível da área é puxado por clientes).
  if (preset.id === 'socio' || preset.id === 'financeiro') {
    alvo.add('indicators.read')
    alvo.add('indicators.create')
    alvo.add('indicators.update')
  }
  for (const s of preset.extras) alvo.add(s)
  const catalogo = new Set(CATALOGO_SLUGS)
  for (const s of preservarDesconhecidos) if (!catalogo.has(s)) alvo.add(s)
  alvo.delete(MINOR_SLUG)
  return Array.from(alvo).sort()
}

/** Perfil do banco correspondente ao perfil pronto, no ambiente da organização. */
export function perfilBancoDoPreset<T extends { name: string; environment: string }>(
  preset: Preset,
  perfis: T[],
  environment: 'production' | 'test'
): T | null {
  const doAmbiente = perfis.filter((p) => p.environment === environment)
  for (const nome of preset.nomesBanco) {
    const hit = doAmbiente.find((p) => p.name.trim().toLowerCase() === nome)
    if (hit) return hit
  }
  for (const nome of preset.nomesBanco) {
    const hit = doAmbiente.find((p) => p.name.trim().toLowerCase().includes(nome))
    if (hit) return hit
  }
  return null
}

export type Diff = { ganha: string[]; perde: string[]; mantem: number }

export function diffAcesso(atual: Iterable<string>, alvo: Iterable<string>): Diff {
  const a = new Set(atual)
  const b = new Set(alvo)
  return {
    ganha: Array.from(b).filter((s) => !a.has(s)).sort(),
    perde: Array.from(a).filter((s) => !b.has(s)).sort(),
    mantem: Array.from(a).filter((s) => b.has(s)).length,
  }
}

/**
 * Exceções explícitas para gravar via `set_access`: todo slug gerenciado vai
 * como permitir ou negar, então o resultado não depende de semântica aditiva
 * nem do perfil base. Slugs fora do catálogo não são tocados.
 */
export function excecoesExplicitas(
  alvo: Iterable<string>,
  slugsExtrasGerenciados: Iterable<string> = []
): { allow: string[]; deny: string[] } {
  const alvoSet = new Set(alvo)
  alvoSet.delete(MINOR_SLUG)
  // Slugs dinâmicos gerenciados (cadeados do cofre vault.<area>.* que já
  // existem no banco): entram como permitir/negar explícitos. Antes do SQL
  // do cofre eles não existem e ficam de fora — aplicar acesso não quebra
  // nem concede cofre silenciosamente.
  const gerenciados = Array.from(new Set([...CATALOGO_SLUGS, ...slugsExtrasGerenciados]))
    .filter((s) => s !== MINOR_SLUG)
    .sort()
  const allow = gerenciados.filter((s) => alvoSet.has(s))
  const deny = gerenciados.filter((s) => !alvoSet.has(s))
  return { allow, deny }
}

/** Cadeado do cofre de uma área jurídica: vault.<codigo>.read/.update. */
export const ehSlugCofre = (slug: string) =>
  /^vault\.[a-z][a-z0-9_]*\.(read|update)$/.test(slug)
export const slugsCofreDaArea = (codigo: string) => [
  `vault.${codigo}.read`,
  `vault.${codigo}.update`,
]

/**
 * Liga/desliga o cadeado do cofre de UMA área jurídica sobre o alvo.
 * Ligar concede revelar (.read) e, se mexer, também trocar/cadastrar
 * (.update). Perfil pronto nunca liga isto: é concessão pessoa a pessoa.
 */
export function aplicarCadeadoCofre(
  alvoAtual: Iterable<string>,
  codigoArea: string,
  estado: 'off' | 'revelar' | 'mexer'
): string[] {
  const alvo = new Set(alvoAtual)
  for (const s of slugsCofreDaArea(codigoArea)) alvo.delete(s)
  if (estado === 'revelar' || estado === 'mexer') alvo.add(`vault.${codigoArea}.read`)
  if (estado === 'mexer') alvo.add(`vault.${codigoArea}.update`)
  alvo.delete(MINOR_SLUG)
  return Array.from(alvo).sort()
}

export function estadoCadeadoCofre(
  efetivo: Iterable<string>,
  codigoArea: string
): 'off' | 'revelar' | 'mexer' {
  const eff = new Set(efetivo)
  if (eff.has(`vault.${codigoArea}.update`)) return 'mexer'
  if (eff.has(`vault.${codigoArea}.read`)) return 'revelar'
  return 'off'
}

/** Acesso efetivo a partir de perfil + exceções (permitir/negar). */
export function efetivoDe(
  perfilKeys: Iterable<string>,
  overrides: Array<{ key: string; allow: boolean }>
): string[] {
  const eff = new Set(perfilKeys)
  for (const o of overrides) {
    if (o.allow) eff.add(o.key)
    else eff.delete(o.key)
  }
  return Array.from(eff).sort()
}

export type Cadeados = {
  valores: boolean
  comissoes: boolean
  menor: false
  excluirAlguma: boolean
}

export function cadeadosDe(efetivo: Iterable<string>): Cadeados {
  const eff = new Set(efetivo)
  return {
    valores: ['receivables.read', 'cashflow.read'].some((s) => eff.has(s)),
    comissoes: ['indicators.create', 'indicators.update', 'indicators.delete'].some((s) => eff.has(s)),
    menor: false,
    excluirAlguma: CATALOGO_SLUGS.some((s) => s.endsWith('.delete') && eff.has(s)),
  }
}

/** Liga/desliga cadeado sensível sobre o alvo, preservando o resto. */
export function aplicarCadeado(
  alvoAtual: Iterable<string>,
  cadeado: 'valores' | 'comissoes' | 'excluir',
  ligado: boolean
): string[] {
  const alvo = new Set(alvoAtual)
  if (cadeado === 'valores') {
    const financeiro = AREAS.find((a) => a.id === 'financeiro')!
    return aplicarNivel(alvo, financeiro, ligado ? 'operate' : 'none', ligado ? undefined : false)
  }
  if (cadeado === 'comissoes') {
    const escrita = ['indicators.create', 'indicators.update', 'indicators.delete']
    if (ligado) {
      alvo.add('indicators.read')
      for (const s of escrita) alvo.add(s)
    } else {
      for (const s of escrita) alvo.delete(s)
    }
  }
  if (cadeado === 'excluir') {
    for (const area of AREAS) {
      const info = nivelDaArea(alvo, area)
      if (info.nivel === 'operate') {
        for (const s of slugsExcluir(area)) {
          if (ligado) alvo.add(s)
          else alvo.delete(s)
        }
      }
    }
  }
  alvo.delete(MINOR_SLUG)
  return Array.from(alvo).sort()
}

const MENU_POR_SLUG: Array<{ rotulo: string; slug: string }> = [
  { rotulo: 'Início', slug: 'dashboard.read' },
  { rotulo: 'Parceiros', slug: 'clients.read' },
  { rotulo: 'Advogados', slug: 'lawyers.read' },
  { rotulo: 'Processos', slug: 'processes.read' },
  { rotulo: 'Documentos', slug: 'documents.read' },
  { rotulo: 'Contratos', slug: 'contracts.read' },
  { rotulo: 'Contas a Receber', slug: 'receivables.read' },
  { rotulo: 'Fluxo de Caixa', slug: 'cashflow.read' },
  { rotulo: 'Prazos', slug: 'prazos.read' },
  { rotulo: 'Calendário', slug: 'calendario.read' },
  { rotulo: 'Publicações', slug: 'publicacoes.read' },
  { rotulo: 'Produtos', slug: 'products.read' },
  { rotulo: 'Gestão de Leads', slug: 'leads.read' },
  { rotulo: 'Relatórios', slug: 'reports.read' },
  { rotulo: 'Usuários & Organizações', slug: 'users.read' },
  { rotulo: 'Configurações', slug: 'settings.read' },
  { rotulo: 'Auditoria', slug: 'audit.read' },
]

export function previaMenu(efetivo: Iterable<string>): string[] {
  const eff = new Set(efetivo)
  return MENU_POR_SLUG.filter((m) => eff.has(m.slug)).map((m) => m.rotulo)
}

function juntar(itens: string[]): string {
  if (itens.length === 0) return ''
  if (itens.length === 1) return itens[0]
  return itens.slice(0, -1).join(', ') + ' e ' + itens[itens.length - 1]
}

/** Resumo ao vivo em uma frase, a partir dos níveis derivados das áreas. */
export function resumoFrase(efetivo: Iterable<string>): string {
  const eff = Array.from(efetivo)
  const mexe: string[] = []
  const ve: string[] = []
  const personalizadas: string[] = []
  for (const area of AREAS) {
    const { nivel } = nivelDaArea(eff, area)
    if (nivel === 'operate') mexe.push(area.rotulo)
    else if (nivel === 'read') ve.push(area.rotulo)
    else if (nivel === 'personalizado') personalizadas.push(area.rotulo)
  }
  const partes: string[] = []
  if (mexe.length) partes.push('pode mexer em ' + juntar(mexe))
  if (ve.length) partes.push('só vê ' + juntar(ve))
  if (personalizadas.length) partes.push('tem ajuste personalizado em ' + juntar(personalizadas))
  if (partes.length === 0) return 'Não vê nenhuma área do sistema.'
  return 'A pessoa ' + juntar(partes) + '.'
}

/** Tradução de um slug para linguagem de gente (detalhe técnico do Avançado). */
export function traduzirSlug(slug: string): string {
  if (slug === MINOR_SLUG) return 'Ver cadastro de menor (desligado — decisão pendente)'
  if (ehSlugCofre(slug)) {
    const [, codigo, acao] = slug.split('.')
    return acao === 'update'
      ? `Cadastrar/trocar segredo no cofre da área ${codigo}`
      : `Revelar segredo do cofre da área ${codigo}`
  }
  if (slug === 'members.manage') return 'Gerenciar quem entra nas organizações'
  if (slug === 'backup.create') return 'Fazer cópia de segurança'
  if (slug === 'doc_generation.create') return 'Gerar documentos a partir de modelos'
  const [prefixo, acao] = slug.split('.')
  const area = AREAS.find((a) => a.prefixes.includes(prefixo))
  const nomes: Record<string, string> = {
    dashboard: 'Início', tasks: 'Tarefas', clients: 'Parceiros (clientes, fornecedores e responsáveis)',
    lawyers: 'Advogados', processes: 'Processos', contracts: 'Contratos',
    receivables: 'Contas a receber', cashflow: 'Fluxo de caixa', products: 'Produtos',
    diseases: 'Doenças', indicators: 'Indicadores e comissões', prazos: 'Prazos',
    calendario: 'Calendário', publicacoes: 'Publicações', documents: 'Documentos',
    doc_templates: 'Modelos de documentos', leads: 'Gestão de leads', reports: 'Relatórios',
    users: 'Usuários', settings: 'Configurações', audit: 'Auditoria',
  }
  const acoes: Record<string, string> = {
    read: 'ver', create: 'criar', update: 'editar', delete: 'excluir',
  }
  const nome = nomes[prefixo] || area?.rotulo || prefixo
  return `${acoes[acao] || acao} ${nome.charAt(0).toLowerCase()}${nome.slice(1)}`
}

/** E-mail duplicado entre pessoas já cadastradas (assistente de novo usuário). */
export function emailDuplicado<T extends { id: number; email: string }>(
  email: string,
  pessoas: T[],
  ignorarId?: number | null
): T | null {
  const alvo = email.trim().toLowerCase()
  if (!alvo) return null
  return (
    pessoas.find((p) => p.email.trim().toLowerCase() === alvo && p.id !== ignorarId) || null
  )
}

export const VALIDADES_CONVITE = [1, 7, 15, 30] as const
export function validadeConviteValida(dias: unknown): dias is (typeof VALIDADES_CONVITE)[number] {
  return (VALIDADES_CONVITE as readonly number[]).includes(Number(dias))
}

export type ResultadoPessoa = {
  userId: number
  ok: boolean
  restaurado?: boolean
  erro?: string
  ganha: number
  perde: number
}

/**
 * Aplica o mesmo alvo a várias pessoas, tudo-ou-nada POR PESSOA: se uma
 * pessoa falhar no meio, o executor restaura o estado anterior dela e o
 * relatório diz o que aconteceu com cada uma. Uma falha não para as demais.
 */
export async function aplicarAVarios<T extends { userId: number; atual: string[] }>(
  pessoas: T[],
  alvo: string[],
  executor: (pessoa: T, alvo: string[]) => Promise<void>
): Promise<ResultadoPessoa[]> {
  const resultados: ResultadoPessoa[] = []
  for (const pessoa of pessoas) {
    const diff = diffAcesso(pessoa.atual, alvo)
    try {
      await executor(pessoa, alvo)
      resultados.push({ userId: pessoa.userId, ok: true, ganha: diff.ganha.length, perde: diff.perde.length })
    } catch (err) {
      const e = err as Error & { restaurado?: boolean }
      resultados.push({
        userId: pessoa.userId,
        ok: false,
        restaurado: e?.restaurado,
        erro: e instanceof Error ? e.message : 'Falha ao aplicar.',
        ganha: diff.ganha.length,
        perde: diff.perde.length,
      })
    }
  }
  return resultados
}
