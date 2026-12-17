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
 * - Cadeado Valores tem TRÊS estados (Não vê / Só vê / Pode mexer), derivados
 *   do nível do Financeiro: só ver valores nunca é chamado de "ver e mexer",
 *   e desligar o "mexer" volta para "Só vê", sem zerar a consulta.
 * - Ganhar valores, comissões, excluir, Usuários ou cofre exige confirmação
 *   venha de onde vier (perfil pronto, área ou cadeado): `ganhosSensiveis`.
 * - Cofre (`vault.*`) nunca entra em aplicar-a-vários: no lote cada pessoa
 *   mantém o cofre que já tem e ninguém ganha cofre novo (`alvoParaLote`).
 * - Conta Google do escritório (`integrations.google.read/.connect`):
 *   mesmo desenho do cofre — cadeado pessoa a pessoa, fora de perfil
 *   pronto e fora do lote (preservada, nunca concedida/retirada em lote).
 *   Fora do CATALOGO_SLUGS de propósito: entrar no catálogo faria todo
 *   aplicar-acesso revogar/conceder junto do nível de uma área.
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

/**
 * Frase de consequência por área × nível, com o nome da pessoa: é o que a
 * tela mostra embaixo de cada área para a escolha se explicar sozinha.
 */
const CONSEQUENCIA: Record<string, Record<Nivel, string>> = {
  parceiros: {
    none: '{nome} não vê clientes, indicadores, fornecedores nem responsáveis.',
    read: '{nome} consulta parceiros e comissões, mas não cadastra nem edita ninguém.',
    operate: '{nome} cadastra e edita clientes, fornecedores e responsáveis. Comissões e excluir são cadeados separados.',
  },
  documentos: {
    none: '{nome} não vê documentos nem modelos, e não gera documento nenhum.',
    read: '{nome} abre e consulta documentos e modelos, mas não cria nem gera.',
    operate: '{nome} cria e edita documentos e modelos, e gera documentos a partir dos modelos.',
  },
  processos: {
    none: '{nome} não vê processos nem publicações.',
    read: '{nome} consulta processos e publicações, mas não cadastra nem edita.',
    operate: '{nome} cadastra e edita processos e publicações.',
  },
  contratos: {
    none: '{nome} não vê os contratos do escritório.',
    read: '{nome} consulta contratos, mas não cria nem edita.',
    operate: '{nome} cria e edita contratos.',
  },
  financeiro: {
    none: '{nome} não vê contas a receber nem fluxo de caixa: nenhum valor do escritório.',
    read: '{nome} vê os valores (contas a receber e fluxo de caixa), mas não lança nem edita nada.',
    operate: '{nome} vê e mexe nos valores: lança e edita contas a receber e fluxo de caixa.',
  },
  agenda: {
    none: '{nome} não vê calendário, prazos nem tarefas.',
    read: '{nome} consulta calendário, prazos e tarefas, mas não cria nem edita.',
    operate: '{nome} cria e edita compromissos, prazos e tarefas.',
  },
  relatorios: {
    none: '{nome} não vê relatórios.',
    read: '{nome} consulta relatórios, mas não gera novos.',
    operate: '{nome} consulta e gera relatórios.',
  },
  usuarios: {
    none: '{nome} não vê usuários, organizações, configurações nem auditoria.',
    read: '{nome} vê quem entra e as configurações, mas não altera nada disso.',
    operate: '{nome} mexe em usuários e organizações: pode mudar o acesso de outras pessoas.',
  },
}

export function fraseConsequencia(areaId: string, nivel: NivelDerivado, nome: string): string {
  const primeiro = nome.trim().split(/\s+/)[0] || 'A pessoa'
  if (nivel === 'personalizado') {
    return `O acesso de ${primeiro} aqui não cabe num nível só e foi mantido como está. Escolher um nível substitui só esta área, com conferência.`
  }
  const frase = CONSEQUENCIA[areaId]?.[nivel] || FRASE_NIVEL[nivel]
  return frase.replaceAll('{nome}', primeiro)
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

export type DivergenciaAcesso = { faltando: string[]; sobrando: string[] }

/**
 * Conferência pós-gravação: compara o alvo com o efetivo relido, slug a
 * slug, sem duplicidade (a leitura do banco pode repetir slug vindo de
 * perfil + exceção; repetir não é divergir). Divergência real nomeia os
 * slugs — faltando = pedido e não gravado; sobrando = gravado sem pedir —
 * para a mensagem e a auditoria dizerem exatamente o que não bateu.
 */
export function divergenciaAcesso(
  esperado: Iterable<string>,
  efetivo: Iterable<string>
): DivergenciaAcesso {
  const esp = new Set(esperado)
  const efe = new Set(efetivo)
  return {
    faltando: Array.from(esp).filter((s) => !efe.has(s)).sort(),
    sobrando: Array.from(efe).filter((s) => !esp.has(s)).sort(),
  }
}

export const acessoConfere = (d: DivergenciaAcesso) =>
  d.faltando.length === 0 && d.sobrando.length === 0

/** Frase legível da divergência, nomeando os slugs (nunca segredo). */
export function fraseDivergenciaAcesso(d: DivergenciaAcesso): string {
  const partes: string[] = []
  if (d.faltando.length) partes.push(`não gravou: ${d.faltando.join(', ')}`)
  if (d.sobrando.length) partes.push(`gravou a mais: ${d.sobrando.join(', ')}`)
  return partes.join('; ')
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
 * Slugs do cofre existentes no catálogo GLOBAL de permissões.
 * `public.permissions.slug` é único global (permissions_slug_key):
 * environment/organization_id na linha são registro de origem, não escopo
 * do catálogo. O isolamento mora na concessão (vínculo pessoa ×
 * organização × ambiente), nunca na existência do slug — por isso slug
 * criado em production vale como catálogo também em homologação.
 */
export function slugsCofreDoCatalogo(
  linhas: Array<{ slug?: unknown }> | null | undefined
): string[] {
  return Array.from(
    new Set(
      (linhas || [])
        .map((r) => String(r?.slug ?? ''))
        .filter(ehSlugCofre)
    )
  ).sort()
}

/** Slugs do cofre pedidos que ainda não existem no catálogo global. */
export function slugsCofreFaltantes(
  alvo: Iterable<string>,
  existentesNoCatalogo: Iterable<string>
): string[] {
  const existentes = new Set(existentesNoCatalogo)
  return Array.from(alvo).filter(
    (slug) => ehSlugCofre(slug) && !existentes.has(slug)
  )
}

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

/** Conta Google do escritório (Configurações › Integrações › Google). */
export const GOOGLE_READ_SLUG = 'integrations.google.read'
export const GOOGLE_CONNECT_SLUG = 'integrations.google.connect'
export const GOOGLE_SLUGS = [GOOGLE_READ_SLUG, GOOGLE_CONNECT_SLUG] as const
export const ehSlugGoogle = (slug: string) =>
  slug === GOOGLE_READ_SLUG || slug === GOOGLE_CONNECT_SLUG

export type EstadoCadeadoGoogle = 'off' | 'ver' | 'mexer'

/**
 * Liga/desliga o cadeado da conta Google sobre o alvo. "Pode mexer"
 * inclui "só vê" (quem conecta também vê status/pastas no servidor).
 * Perfil pronto nunca liga isto: é concessão pessoa a pessoa.
 */
export function aplicarCadeadoGoogle(
  alvoAtual: Iterable<string>,
  estado: EstadoCadeadoGoogle
): string[] {
  const alvo = new Set(alvoAtual)
  for (const s of GOOGLE_SLUGS) alvo.delete(s)
  if (estado === 'ver' || estado === 'mexer') alvo.add(GOOGLE_READ_SLUG)
  if (estado === 'mexer') alvo.add(GOOGLE_CONNECT_SLUG)
  alvo.delete(MINOR_SLUG)
  return Array.from(alvo).sort()
}

export function estadoCadeadoGoogle(efetivo: Iterable<string>): EstadoCadeadoGoogle {
  const eff = new Set(efetivo)
  if (eff.has(GOOGLE_CONNECT_SLUG)) return 'mexer'
  if (eff.has(GOOGLE_READ_SLUG)) return 'ver'
  return 'off'
}

/** Slugs Google existentes no catálogo GLOBAL de permissões (como o cofre). */
export function slugsGoogleDoCatalogo(
  linhas: Array<{ slug?: unknown }> | null | undefined
): string[] {
  return Array.from(
    new Set((linhas || []).map((r) => String(r?.slug ?? '')).filter(ehSlugGoogle))
  ).sort()
}

export function slugsGoogleFaltantes(
  alvo: Iterable<string>,
  existentesNoCatalogo: Iterable<string>
): string[] {
  const existentes = new Set(existentesNoCatalogo)
  return Array.from(alvo).filter((slug) => ehSlugGoogle(slug) && !existentes.has(slug))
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

/**
 * Efetivo de um membro vindo de `app_unified_access`: `keys` são SÓ as
 * chaves do perfil (role_permissions) e `overrides` as exceções da pessoa.
 * Conferir alvo contra `keys` sozinho reprova tudo que foi concedido por
 * exceção (ex.: cashflow.create/update e vault.* em homologação, 16/12) e
 * restaura indevidamente. Efetivo é sempre perfil + exceções.
 */
export function efetivoDoMembro(membro: {
  keys?: string[] | null
  overrides?: Array<{ key: string; allow: boolean }> | null
} | null | undefined): string[] {
  return efetivoDe(membro?.keys || [], membro?.overrides || [])
}

/** Estado de um cadeado liga/desliga: parcial é indeterminado, nunca "ligado". */
export type EstadoCadeado = 'off' | 'parcial' | 'on'

export type Cadeados = {
  /**
   * Valores em 3 estados, derivado do nível do Financeiro: 'none' não vê
   * valor nenhum, 'read' só vê, 'operate' vê e mexe. 'personalizado' é
   * estado real que não cabe num nível (não é achatado).
   */
  valoresEstado: NivelDerivado
  /** Tem algum acesso a valores (só ver já conta). Nunca leia como "mexe". */
  valores: boolean
  /** Comissões: 'on' cria e edita; 'parcial' só parte da escrita ligada. */
  comissoesEstado: EstadoCadeado
  comissoes: boolean
  menor: false
  /** Excluir: 'on' em todas as áreas em que pode mexer; 'parcial' em parte. */
  excluirEstado: EstadoCadeado
  excluirAlguma: boolean
}

export function cadeadosDe(efetivo: Iterable<string>): Cadeados {
  const eff = new Set(efetivo)
  const financeiro = AREAS.find((a) => a.id === 'financeiro')!
  const valoresEstado = nivelDaArea(eff, financeiro).nivel
  const escritaComissoes = ['indicators.create', 'indicators.update']
  const comissoesPresentes = escritaComissoes.filter((s) => eff.has(s))
  const comissoesEstado: EstadoCadeado =
    comissoesPresentes.length === escritaComissoes.length
      ? 'on'
      : comissoesPresentes.length > 0 || eff.has('indicators.delete')
        ? 'parcial'
        : 'off'
  const excluirPresentes = CATALOGO_SLUGS.filter((s) => s.endsWith('.delete') && eff.has(s))
  const excluirEsperados = AREAS.flatMap((area) =>
    nivelDaArea(eff, area).nivel === 'operate' ? slugsExcluir(area) : []
  )
  // 'on' = excluir ligado em toda área em que pode mexer. Exclusão extra
  // fora das áreas (ex.: advogados, no perfil Sócio) não torna parcial.
  const excluirEstado: EstadoCadeado =
    excluirPresentes.length === 0
      ? 'off'
      : excluirEsperados.length > 0 && excluirEsperados.every((s) => eff.has(s))
        ? 'on'
        : 'parcial'
  return {
    valoresEstado,
    valores: valoresEstado !== 'none',
    comissoesEstado,
    comissoes: comissoesEstado === 'on',
    menor: false,
    excluirEstado,
    excluirAlguma: excluirPresentes.length > 0,
  }
}

/** Hoje o cadastro de menor está ligado para esta pessoa? (selo F9) */
export function menorLigadoHoje(efetivo: Iterable<string>): boolean {
  return new Set(efetivo).has(MINOR_SLUG)
}

/**
 * Cadeado Valores no modelo de 3 estados: é o nível do Financeiro.
 * Trocar para 'read' mantém a consulta e tira a escrita/exclusão;
 * 'none' só acontece por escolha explícita de "Não vê".
 */
export function aplicarValores(alvoAtual: Iterable<string>, nivel: Nivel): string[] {
  const financeiro = AREAS.find((a) => a.id === 'financeiro')!
  return aplicarNivel(alvoAtual, financeiro, nivel, nivel === 'operate' ? undefined : false)
}

/** Liga/desliga cadeado sensível sobre o alvo, preservando o resto. */
export function aplicarCadeado(
  alvoAtual: Iterable<string>,
  cadeado: 'valores' | 'comissoes' | 'excluir',
  ligado: boolean
): string[] {
  const alvo = new Set(alvoAtual)
  if (cadeado === 'valores') {
    // Ligar = pode mexer nos valores. Desligar = volta para "Só vê":
    // quem só consultava continua consultando (não zera o Financeiro).
    // Para não ver valor nenhum, a escolha é o "Não vê" do 3 estados.
    if (ligado) return aplicarValores(alvo, 'operate')
    return cadeadosDe(alvo).valoresEstado === 'none' ? Array.from(alvo).sort() : aplicarValores(alvo, 'read')
  }
  if (cadeado === 'comissoes') {
    // Criar/editar comissões. Excluir comissão continua no cadeado excluir.
    const escrita = ['indicators.create', 'indicators.update']
    if (ligado) {
      alvo.add('indicators.read')
      for (const s of escrita) alvo.add(s)
    } else {
      for (const s of [...escrita, 'indicators.delete']) alvo.delete(s)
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
    if (!ligado) {
      // Desligar é desligar: some também exclusão solta em área
      // personalizada, para o cadeado não continuar aceso pela metade.
      for (const s of CATALOGO_SLUGS) if (s.endsWith('.delete')) alvo.delete(s)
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
  if (slug === GOOGLE_READ_SLUG) return 'Ver a conta Google do escritório (status e pastas)'
  if (slug === GOOGLE_CONNECT_SLUG)
    return 'Conectar, trocar, testar e desconectar a conta Google do escritório'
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
 * pessoa falhar no meio, o executor restaura o estado anterior e o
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

/* ------------------------------------------------------------------ */
/* Confirmação de ganhos sensíveis (F2), lote sem cofre (F3),          */
/* perfil ajustado (F5), comparar, resumo em frases e histórico.      */
/* ------------------------------------------------------------------ */

export type GanhoSensivel = {
  id: 'valores' | 'comissoes' | 'excluir' | 'usuarios' | 'cofre' | 'google'
  rotulo: string
  detalhe: string
  slugs: string[]
}

const SENSIVEIS: Array<{
  id: GanhoSensivel['id']
  rotulo: string
  detalhe: string
  teste: (slug: string) => boolean
}> = [
  {
    id: 'valores',
    rotulo: 'Valores do escritório',
    detalhe: 'passa a ver (ou mexer em) contas a receber e fluxo de caixa',
    teste: (s) => s.startsWith('receivables.') || s.startsWith('cashflow.'),
  },
  {
    id: 'comissoes',
    rotulo: 'Comissões de indicadores',
    detalhe: 'passa a criar, editar ou excluir indicadores e comissões',
    teste: (s) => ['indicators.create', 'indicators.update', 'indicators.delete'].includes(s),
  },
  {
    id: 'excluir',
    rotulo: 'Excluir registros',
    detalhe: 'passa a poder apagar registros',
    teste: (s) => s.endsWith('.delete'),
  },
  {
    id: 'usuarios',
    rotulo: 'Usuários e organizações',
    detalhe: 'passa a ver ou mexer em quem entra no sistema e no acesso dos outros',
    teste: (s) => s.startsWith('users.') || s === 'members.manage',
  },
  {
    id: 'cofre',
    rotulo: 'Cofre de segredos',
    detalhe: 'passa a revelar (ou trocar) segredos guardados na ficha, com registro de cada revelação',
    teste: (s) => ehSlugCofre(s),
  },
  {
    id: 'google',
    rotulo: 'Conta Google do escritório',
    detalhe:
      'passa a ver — ou a conectar, trocar e desconectar — a conta Google onde Acervo, Documentos e Backup gravam',
    teste: (s) => ehSlugGoogle(s),
  },
]

/**
 * O que o alvo GANHA de sensível em relação à referência. A tela confirma
 * sempre que isto não é vazio — venha o ganho de perfil pronto, de ajuste
 * por área ou de cadeado. Ganhar só ver valores já conta como ganho.
 */
export function ganhosSensiveis(referencia: Iterable<string>, alvo: Iterable<string>): GanhoSensivel[] {
  const ref = new Set(referencia)
  const ganhos = Array.from(new Set(alvo)).filter((s) => !ref.has(s) && s !== MINOR_SLUG)
  return SENSIVEIS.flatMap((def) => {
    const slugs = ganhos.filter(def.teste).sort()
    return slugs.length ? [{ id: def.id, rotulo: def.rotulo, detalhe: def.detalhe, slugs }] : []
  })
}

/** Alvo sem nenhum slug de cofre (o lote nunca concede cofre). */
export function alvoSemCofre(alvo: Iterable<string>): string[] {
  return Array.from(new Set(alvo))
    .filter((s) => !ehSlugCofre(s) && !ehSlugGoogle(s) && s !== MINOR_SLUG)
    .sort()
}

/**
 * Alvo de UMA pessoa dentro do aplicar-a-vários: o acesso montado sem o
 * cofre, mais o cofre que ESTA pessoa já tem hoje (preservado, nunca
 * concedido nem retirado em lote).
 */
export function alvoParaLote(alvoMontado: Iterable<string>, atualDaPessoa: Iterable<string>): string[] {
  const preservadosDeHoje = Array.from(new Set(atualDaPessoa)).filter(
    (s) => ehSlugCofre(s) || ehSlugGoogle(s)
  )
  return Array.from(new Set([...alvoSemCofre(alvoMontado), ...preservadosDeHoje])).sort()
}

/** Barrinha do cartão de perfil pronto: quantas áreas em cada nível. */
export function distribuicaoPreset(preset: Preset): { mexe: number; ve: number; naoVe: number; total: number } {
  const niveis = AREAS.map((a) => preset.niveis[a.id] || 'none')
  return {
    mexe: niveis.filter((n) => n === 'operate').length,
    ve: niveis.filter((n) => n === 'read').length,
    naoVe: niveis.filter((n) => n === 'none').length,
    total: AREAS.length,
  }
}

/** O alvo ainda é exatamente o perfil pronto, ou foi ajustado à mão? (F5) */
export function perfilFoiAjustado(alvo: Iterable<string>, alvoBaseDoPerfil: Iterable<string>): boolean {
  const a = new Set(Array.from(alvo).filter((s) => s !== MINOR_SLUG))
  const b = new Set(Array.from(alvoBaseDoPerfil).filter((s) => s !== MINOR_SLUG))
  return a.size !== b.size || Array.from(a).some((s) => !b.has(s))
}

export function rotuloPerfil(preset: Preset, ajustado: boolean): string {
  return ajustado ? `${preset.rotulo} (ajustado)` : preset.rotulo
}

export type LinhaComparacao = {
  id: string
  rotulo: string
  a: string
  b: string
  diferente: boolean
  cadeado?: boolean
}

function rotuloValores(estado: NivelDerivado): string {
  if (estado === 'operate') return 'Vê e mexe'
  if (estado === 'read') return 'Só vê'
  if (estado === 'personalizado') return 'Personalizado'
  return 'Não vê'
}
function rotuloCadeado(estado: EstadoCadeado, ligado: string): string {
  if (estado === 'on') return ligado
  if (estado === 'parcial') return 'Em parte'
  return 'Desligado'
}

/** Comparar dois perfis prontos lado a lado, incluindo os cadeados. */
export function compararPresets(a: Preset, b: Preset): LinhaComparacao[] {
  const alvoA = alvoDoPreset(a)
  const alvoB = alvoDoPreset(b)
  const cadA = cadeadosDe(alvoA)
  const cadB = cadeadosDe(alvoB)
  const linhas: LinhaComparacao[] = AREAS.map((area) => {
    const na = ROTULO_NIVEL_ACESSO[a.niveis[area.id] || 'none']
    const nb = ROTULO_NIVEL_ACESSO[b.niveis[area.id] || 'none']
    return { id: area.id, rotulo: area.rotulo, a: na, b: nb, diferente: na !== nb }
  })
  const cadeados: Array<[string, string, string, string]> = [
    ['valores', 'Cadeado · Valores do escritório', rotuloValores(cadA.valoresEstado), rotuloValores(cadB.valoresEstado)],
    ['comissoes', 'Cadeado · Comissões', rotuloCadeado(cadA.comissoesEstado, 'Cria e edita'), rotuloCadeado(cadB.comissoesEstado, 'Cria e edita')],
    ['excluir', 'Cadeado · Excluir registros', rotuloCadeado(cadA.excluirEstado, 'Pode excluir'), rotuloCadeado(cadB.excluirEstado, 'Pode excluir')],
    ['menor', 'Cadeado · Cadastro de menor', 'Desligado', 'Desligado'],
    ['cofre', 'Cadeado · Cofre de segredos', 'Trancado (pessoa a pessoa)', 'Trancado (pessoa a pessoa)'],
    ['google', 'Cadeado · Conta Google do escritório', 'Trancado (pessoa a pessoa)', 'Trancado (pessoa a pessoa)'],
  ]
  for (const [id, rotulo, va, vb] of cadeados) {
    linhas.push({ id: `cadeado-${id}`, rotulo, a: va, b: vb, diferente: va !== vb, cadeado: true })
  }
  return linhas
}

/** Chips do resumo lateral: áreas agrupadas pelo que a pessoa consegue. */
export function resumoAreas(alvo: Iterable<string>): {
  mexe: string[]
  ve: string[]
  naoVe: string[]
  personalizado: string[]
} {
  const eff = Array.from(alvo)
  const out = { mexe: [] as string[], ve: [] as string[], naoVe: [] as string[], personalizado: [] as string[] }
  for (const area of AREAS) {
    const { nivel } = nivelDaArea(eff, area)
    if (nivel === 'operate') out.mexe.push(area.rotulo)
    else if (nivel === 'read') out.ve.push(area.rotulo)
    else if (nivel === 'personalizado') out.personalizado.push(area.rotulo)
    else out.naoVe.push(area.rotulo)
  }
  return out
}

const ORDEM_NIVEL: Record<NivelDerivado, number> = { none: 0, read: 1, operate: 2, personalizado: 1 }

/**
 * Mudanças em frases de gente (sem contagem solta): o que a pessoa passa a
 * poder e o que deixa de poder, área por área e cadeado por cadeado.
 */
export function frasesMudancas(
  atual: Iterable<string>,
  alvo: Iterable<string>
): { ganha: string[]; perde: string[] } {
  const antes = Array.from(atual)
  const depois = Array.from(alvo)
  const ganha: string[] = []
  const perde: string[] = []
  for (const area of AREAS) {
    const de = nivelDaArea(antes, area).nivel
    const para = nivelDaArea(depois, area).nivel
    if (de === para) continue
    if (para === 'personalizado') {
      ganha.push(`ter ajuste personalizado em ${area.rotulo}`)
    } else if (de === 'personalizado' || ORDEM_NIVEL[para] > ORDEM_NIVEL[de]) {
      ganha.push(
        para === 'operate'
          ? `mexer em ${area.rotulo}`
          : para === 'read'
            ? `ver ${area.rotulo}`
            : `deixar de ver ${area.rotulo}`
      )
      if (para === 'none') perde.push(ganha.pop()!.replace('deixar de ver', 'ver'))
    } else {
      perde.push(
        para === 'none'
          ? `ver ${area.rotulo}`
          : `mexer em ${area.rotulo} (passa a só ver)`
      )
    }
  }
  const cadAntes = cadeadosDe(antes)
  const cadDepois = cadeadosDe(depois)
  if (cadAntes.comissoesEstado !== 'on' && cadDepois.comissoesEstado === 'on') {
    ganha.push('criar e editar comissões de indicadores')
  }
  if (cadAntes.comissoesEstado === 'on' && cadDepois.comissoesEstado !== 'on') {
    perde.push('criar e editar comissões de indicadores')
  }
  if (!cadAntes.excluirAlguma && cadDepois.excluirAlguma) ganha.push('excluir registros onde pode mexer')
  if (cadAntes.excluirAlguma && !cadDepois.excluirAlguma) perde.push('excluir registros')
  const cofreAntes = antes.filter(ehSlugCofre)
  const cofreDepois = depois.filter(ehSlugCofre)
  if (cofreDepois.some((s) => !cofreAntes.includes(s))) ganha.push('usar o cofre de segredos liberado')
  if (cofreAntes.some((s) => !cofreDepois.includes(s))) perde.push('usar parte do cofre de segredos')
  const googleAntes = estadoCadeadoGoogle(antes)
  const googleDepois = estadoCadeadoGoogle(depois)
  if (googleAntes !== googleDepois) {
    if (googleDepois === 'mexer') ganha.push('conectar e mexer na conta Google do escritório')
    else if (googleDepois === 'ver' && googleAntes === 'off')
      ganha.push('ver a conta Google do escritório')
    else if (googleDepois === 'ver') perde.push('conectar e mexer na conta Google do escritório')
    else perde.push('ver a conta Google do escritório')
  }
  if (antes.includes(MINOR_SLUG) && !depois.includes(MINOR_SLUG)) {
    perde.push('ver o cadastro de menor (cadeado desligado para todo mundo)')
  }
  return { ganha, perde }
}

/** Uma frase só com as mudanças, para conferência e relatório. */
export function fraseMudancas(nome: string, atual: Iterable<string>, alvo: Iterable<string>): string {
  const primeiro = nome.trim().split(/\s+/)[0] || nome
  const { ganha, perde } = frasesMudancas(atual, alvo)
  const partes: string[] = []
  if (ganha.length) partes.push(`${primeiro} passa a poder ${juntar(ganha)}`)
  if (perde.length) partes.push(`${primeiro} deixa de poder ${juntar(perde)}`)
  if (partes.length === 0) return `${primeiro} continua com o mesmo acesso de hoje.`
  return partes.join('; ') + '.'
}

export type ItemHistorico = {
  action: string
  performed_by: number | null
  created_at: string
  new_data: Record<string, unknown> | null
}

/** Histórico só da pessoa em foco, quando há uma selecionada. */
export function filtrarHistorico<T extends ItemHistorico>(itens: T[], userId: number | null): T[] {
  if (userId == null) return itens
  return itens.filter((h) => Number(h.new_data?.user_id) === userId)
}

function listaTraduzida(slugs: unknown, limite = 4): string {
  if (!Array.isArray(slugs) || slugs.length === 0) return ''
  const traduzidos = slugs.map((s) => traduzirSlug(String(s)))
  const visiveis = traduzidos.slice(0, limite)
  const resto = traduzidos.length - visiveis.length
  return juntar(visiveis) + (resto > 0 ? ` e mais ${resto} ${resto === 1 ? 'permissão' : 'permissões'}` : '')
}

/** Uma linha do histórico em linguagem simples, sem slug nem contagem solta. */
export function traduzirHistorico(item: ItemHistorico, nomeDe: (userId: number) => string): string {
  const meta = item.new_data || {}
  const alvoId = Number(meta.user_id)
  const quem = Number.isFinite(alvoId) && alvoId > 0 ? nomeDe(alvoId) : 'uma pessoa'
  const por = item.performed_by ? `, aplicado por ${nomeDe(Number(item.performed_by))}` : ''
  if (item.action === 'access.apply') {
    const ganha = listaTraduzida(meta.ganha)
    const perde = listaTraduzida(meta.perde)
    const partes: string[] = []
    if (ganha) partes.push(`passou a poder ${ganha}`)
    if (perde) partes.push(`deixou de poder ${perde}`)
    const detalhe = partes.length ? `: ${quem} ${partes.join('; ')}` : ` de ${quem}, sem mudança de permissão`
    return `Acesso atualizado${detalhe}${por}.`
  }
  if (item.action === 'access.apply_failed') {
    const restaurado = meta.restaurado === true
    return `A atualização do acesso de ${quem} não deu certo${por}. ${
      restaurado
        ? 'O acesso anterior foi restaurado e conferido.'
        : 'Confira o acesso desta pessoa antes de tentar de novo.'
    }`
  }
  if (item.action === 'access.replace') return `Acesso de ${quem} foi substituído${por}.`
  if (item.action === 'access.set_expiration') {
    const validade = typeof meta.expiration_date === 'string' ? meta.expiration_date : null
    return validade
      ? `Validade do login de ${quem} definida para ${validade.split('-').reverse().join('/')}${por}.`
      : `Validade do login de ${quem} foi removida (sem vencimento)${por}.`
  }
  return `Mudança de acesso registrada para ${quem}${por}.`
}

/**
 * Estado inicial da seleção do painel. Trocar de organização volta para
 * exatamente isto: nenhuma pessoa, alvo, vários ou resultado da
 * organização anterior atravessa a troca (F4).
 */
export type EstadoSelecaoAcessos = {
  membroId: number | null
  presetId: string | null
  alvo: string[]
  alvoBasePreset: string[]
  varios: number[]
  busca: string
}
export function estadoInicialAcessos(): EstadoSelecaoAcessos {
  return { membroId: null, presetId: null, alvo: [], alvoBasePreset: [], varios: [], busca: '' }
}
