// Lógica pura do módulo Parceiros (sem Supabase/React) — testável isolada.
// Papéis canônicos gravados em client_roles.role pelo backend.
export type ParceiroRole = 'cliente' | 'responsavel' | 'indicador' | 'fornecedor'
export const ALL_ROLES: ParceiroRole[] = ['cliente', 'responsavel', 'indicador', 'fornecedor']
export const ROLE_LABELS: Record<ParceiroRole, string> = {
  cliente: 'Cliente', responsavel: 'Responsável', indicador: 'Indicador', fornecedor: 'Fornecedor',
}
const ROLE_ALIASES: Record<string, ParceiroRole> = {
  cliente: 'cliente', client: 'cliente', responsavel: 'responsavel', 'responsável': 'responsavel',
  guardian: 'responsavel', indicador: 'indicador', indicator: 'indicador',
  fornecedor: 'fornecedor', supplier: 'fornecedor',
}
export function normalizeRole(raw: unknown): ParceiroRole | null {
  return ROLE_ALIASES[String(raw || '').trim().toLowerCase()] || null
}
export const onlyDigits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
export const normalizeText = (v: unknown) =>
  String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

export interface RoleHistoryEntry { role: ParceiroRole; validFrom?: string | null; validUntil?: string | null; source?: string | null }
export interface GuardianOf { minorId: number; minorName?: string | null; relationshipLabel?: string | null; guardianshipType?: string | null; validFrom?: string | null; validUntil?: string | null; isPrimary?: boolean }
export interface Parceiro {
  key: string
  clientId: number | null
  indicatorId: number | null
  name: string
  document: string | null
  phone: string | null
  email: string | null
  type: string | null
  status: string | null
  birthDate: string | null
  isMinor: boolean
  roles: ParceiroRole[]
  roleHistory: RoleHistoryEntry[]
  guardianOf: GuardianOf[]
  guardians: GuardianOf[] // responsáveis DESTE parceiro (quando menor)
  pixKey: string | null
  supplierServices: string | null
  // Cadastro completo (formulário antigo de Clientes), para edição na ficha.
  address: string | null
  addressNumber: string | null
  addressComplement: string | null
  neighborhood: string | null
  city: string | null
  uf: string | null
  cep: string | null
  civilStatus: string | null
  nationality: string | null
  profession: string | null
  pisNisNit: string | null
  activeProcesses: number
  totalReceivable: number
}
export interface ClientRow { id: number; name: string; document?: string | null; phone?: string | null; email?: string | null; type?: string | null; status?: string | null; birthDate?: string | null; isMinor?: boolean | null; [k: string]: any }
export interface IndicatorRow { id: number; name: string; cpf?: string | null; phone?: string | null; email?: string | null; pixKey?: string | null; data_nascimento?: string | null; [k: string]: any }
export interface RoleRow { client_id: number; role: string; valid_from?: string | null; valid_until?: string | null; source?: string | null }
export interface GuardianRow { client_id: number; guardian_id: number; client_name?: string | null; guardian_name?: string | null; relationship_label?: string | null; relationship_type?: string | null; guardianship_type?: string | null; valid_from?: string | null; valid_until?: string | null; is_primary?: boolean | null }

const isActiveOn = (from?: string | null, until?: string | null, today = new Date()) => {
  const t = today.toISOString().slice(0, 10)
  return (!from || from <= t) && (!until || until >= t)
}

/**
 * Une clients + indicators numa pessoa só (dedupe por documento normalizado).
 * Sem tabela de papéis (rolesAvailable=false): todo clients é cliente,
 * quem consta como responsável ganha o selo, indicators viram indicador.
 */
export function mergeParceiros(input: {
  clients: ClientRow[]; indicators: IndicatorRow[]; roles: RoleRow[]; guardians: GuardianRow[]
  rolesAvailable: boolean; today?: Date
}): Parceiro[] {
  const { clients, indicators, roles, guardians, rolesAvailable } = input
  const today = input.today || new Date()
  const byClient = new Map<number, Parceiro>()
  const byDoc = new Map<string, Parceiro>()
  for (const c of clients) {
    const p: Parceiro = {
      key: `c-${c.id}`, clientId: Number(c.id), indicatorId: null, name: c.name || 'Sem nome',
      document: c.document || null, phone: c.phone || null, email: c.email || null,
      type: c.type || null, status: c.status || null, birthDate: c.birthDate || null,
      isMinor: Boolean(c.isMinor) || isMinorByBirth(c.birthDate, today),
      roles: [], roleHistory: [], guardianOf: [], guardians: [],
      pixKey: null, supplierServices: null,
      address: c.address || null, addressNumber: c.addressNumber || null,
      addressComplement: c.addressComplement || null, neighborhood: c.neighborhood || null,
      city: c.city || null, uf: c.uf || null, cep: c.cep || null,
      civilStatus: c.civilStatus || null, nationality: c.nationality || null,
      profession: c.profession || null, pisNisNit: c.pisNisNit || null,
      activeProcesses: Number(c.active_processes_count || 0), totalReceivable: Number(c.total_receivable || 0),
    }
    byClient.set(p.clientId!, p)
    const doc = onlyDigits(c.document)
    if (doc) byDoc.set(doc, p)
  }
  for (const g of guardians) {
    const minor = byClient.get(Number(g.client_id)); const guardian = byClient.get(Number(g.guardian_id))
    const active = isActiveOn(g.valid_from, g.valid_until, today)
    if (guardian) guardian.guardianOf.push({ minorId: Number(g.client_id), minorName: g.client_name || minor?.name || null, relationshipLabel: g.relationship_label || g.relationship_type, guardianshipType: g.guardianship_type, validFrom: g.valid_from, validUntil: g.valid_until, isPrimary: Boolean(g.is_primary) })
    if (minor) minor.guardians.push({ minorId: Number(g.guardian_id), minorName: g.guardian_name || guardian?.name || null, relationshipLabel: g.relationship_label || g.relationship_type, guardianshipType: g.guardianship_type, validFrom: g.valid_from, validUntil: g.valid_until, isPrimary: Boolean(g.is_primary) })
    if (guardian && active && !guardian.roles.includes('responsavel')) guardian.roles.push('responsavel')
  }
  for (const r of roles) {
    const p = byClient.get(Number(r.client_id)); const role = normalizeRole(r.role)
    if (!p || !role) continue
    p.roleHistory.push({ role, validFrom: r.valid_from, validUntil: r.valid_until, source: r.source })
    if (isActiveOn(r.valid_from, r.valid_until, today) && !p.roles.includes(role)) p.roles.push(role)
  }
  const extras: Parceiro[] = []
  for (const ind of indicators) {
    const doc = onlyDigits(ind.cpf)
    const match = doc ? byDoc.get(doc) : undefined
    if (match) {
      match.indicatorId = Number(ind.id)
      match.pixKey = match.pixKey || ind.pixKey || null
      if (!match.roles.includes('indicador')) match.roles.push('indicador')
    } else {
      extras.push({
        key: `i-${ind.id}`, clientId: null, indicatorId: Number(ind.id), name: ind.name || 'Sem nome',
        document: ind.cpf || null, phone: ind.phone || null, email: ind.email || null,
        type: 'Pessoa Física', status: 'Ativo', birthDate: ind.data_nascimento || null, isMinor: false,
        roles: ['indicador'], roleHistory: [], guardianOf: [], guardians: [],
        pixKey: ind.pixKey || null, supplierServices: null,
        address: null, addressNumber: null, addressComplement: null, neighborhood: null,
        city: null, uf: null, cep: null, civilStatus: null, nationality: null,
        profession: null, pisNisNit: null,
        activeProcesses: 0, totalReceivable: 0,
      })
    }
  }
  for (const p of byClient.values()) {
    // Pré-SQL (ou linha sem papel gravado): ninguém some — clients nasce cliente.
    if (!rolesAvailable && !p.roles.includes('cliente')) p.roles.unshift('cliente')
    if (rolesAvailable && p.roles.length === 0) p.roles.push('cliente')
    p.roles.sort((a, b) => ALL_ROLES.indexOf(a) - ALL_ROLES.indexOf(b))
  }
  return [...byClient.values(), ...extras].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export type ParceiroTab = 'todos' | ParceiroRole
export function filterParceiros(list: Parceiro[], tab: ParceiroTab, search: string): Parceiro[] {
  const term = normalizeText(search); const digits = onlyDigits(search)
  return list.filter((p) => {
    if (tab !== 'todos' && !p.roles.includes(tab)) return false
    if (!term) return true
    return normalizeText(p.name).includes(term) || normalizeText(p.email).includes(term)
      || (digits.length >= 3 && (onlyDigits(p.document).includes(digits) || onlyDigits(p.phone).includes(digits)))
  })
}
export function tabCounts(list: Parceiro[]): Record<ParceiroTab, number> {
  const c: Record<ParceiroTab, number> = { todos: list.length, cliente: 0, responsavel: 0, indicador: 0, fornecedor: 0 }
  for (const p of list) for (const r of p.roles) c[r]++
  return c
}
export interface ParceiroKpis { clientesAtivos: number; comissaoAPagar: number; contasFornecedores: number; menoresComResponsavel: number; totalPessoas: number }
export function computeKpis(list: Parceiro[], opts: { comissaoAPagar?: number; contasFornecedores?: number } = {}): ParceiroKpis {
  return {
    // Só papel cliente conta — só-responsável/fornecedor não polui o KPI.
    clientesAtivos: list.filter((p) => p.roles.includes('cliente') && (p.status || 'Ativo') === 'Ativo').length,
    comissaoAPagar: Number(opts.comissaoAPagar || 0),
    contasFornecedores: Number(opts.contasFornecedores || 0),
    menoresComResponsavel: list.filter((p) => p.isMinor && p.guardians.length > 0).length,
    totalPessoas: list.length,
  }
}
export function ageOn(birthDate?: string | null, today = new Date()): number | null {
  if (!birthDate) return null
  const b = new Date(`${String(birthDate).slice(0, 10)}T12:00:00`)
  if (Number.isNaN(b.getTime())) return null
  let age = today.getFullYear() - b.getFullYear()
  const m = today.getMonth() - b.getMonth()
  if (m < 0 || (m === 0 && today.getDate() < b.getDate())) age--
  return age
}
export const isMinorByBirth = (birthDate?: string | null, today = new Date()) => {
  const a = ageOn(birthDate, today); return a !== null && a < 18
}
/** Alerta de ciclo de vida: faltam ≤90 dias para 16 (assistência) ou 18 (maioridade). */
export function ageAlert(birthDate?: string | null, today = new Date()): { milestone: 16 | 18; days: number; label: string } | null {
  if (!birthDate) return null
  const b = new Date(`${String(birthDate).slice(0, 10)}T12:00:00`)
  if (Number.isNaN(b.getTime())) return null
  for (const milestone of [16, 18] as const) {
    const target = new Date(b); target.setFullYear(b.getFullYear() + milestone)
    const days = Math.ceil((target.getTime() - today.getTime()) / 86400000)
    if (days >= 0 && days <= 90) return { milestone, days, label: milestone === 16 ? `Faz 16 anos em ${days} dia(s) — passa de representado a assistido` : `Faz 18 anos em ${days} dia(s) — maioridade, revisar representação` }
  }
  return null
}
export function validateCPF(value: string): boolean {
  const cpf = onlyDigits(value)
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false
  const digit = (len: number) => {
    let sum = 0; for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i)
    const d = (sum * 10) % 11; return d === 10 ? 0 : d
  }
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10])
}
export function validateCNPJ(value: string): boolean {
  const cnpj = onlyDigits(value)
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false
  const digit = (len: number) => {
    let sum = 0; let pos = len - 7
    for (let i = len; i >= 1; i--) { sum += Number(cnpj[len - i]) * pos--; if (pos < 2) pos = 9 }
    return sum % 11 < 2 ? 0 : 11 - (sum % 11)
  }
  return digit(12) === Number(cnpj[12]) && digit(13) === Number(cnpj[13])
}
/** Responsável de menor: só pessoa física, maior de idade, CPF válido. */
export function validateGuardianQuick(input: { name: string; document: string; birthDate?: string; type?: string }, today = new Date()): string[] {
  const errors: string[] = []
  if (!input.name.trim()) errors.push('Informe o nome do responsável.')
  if (input.type && input.type !== 'Pessoa Física') errors.push('Responsável de menor precisa ser pessoa física.')
  if (!validateCPF(input.document || '')) errors.push('CPF do responsável inválido.')
  const age = ageOn(input.birthDate, today)
  if (input.birthDate && (age === null || age < 18)) errors.push('Responsável precisa ser maior de idade.')
  return errors
}
export function findByDocument(list: Parceiro[], document: string): Parceiro | null {
  const doc = onlyDigits(document); if (!doc) return null
  return list.find((p) => onlyDigits(p.document) === doc) || null
}

/** Pessoa já cadastrada candidata a responsável (cadastro único). */
export interface GuardianCandidate {
  clientId: number
  name: string
  document: string | null
  phone: string | null
  type: string | null
  birthDate: string | null
  isMinor: boolean
  capacityStatus?: string | null
  emancipationDate?: string | null
  roles: ParceiroRole[]
  environment?: string | null
  organizationId?: string | null
}

/** Valida pessoa existente como responsável: PF, CPF válido, maior/emancipada, nunca o próprio menor. */
export function validateGuardianCandidate(
  candidate: Pick<GuardianCandidate, 'clientId' | 'type' | 'document' | 'birthDate' | 'isMinor' | 'capacityStatus' | 'emancipationDate'>,
  minorId: number,
  today = new Date(),
): string[] {
  const errors: string[] = []
  if (Number(candidate.clientId) === Number(minorId)) errors.push('O responsável não pode ser o próprio menor.')
  if (candidate.type && candidate.type !== 'Pessoa Física') errors.push('Responsável de menor precisa ser pessoa física.')
  if (!validateCPF(candidate.document || '')) errors.push('CPF do responsável inválido ou não cadastrado.')
  const capacity = normalizeText(candidate.capacityStatus)
  if (capacity === 'curatelado') errors.push('Pessoa curatelada não pode ser responsável legal.')
  const emancipated = capacity === 'emancipado' || Boolean(candidate.emancipationDate)
  const age = ageOn(candidate.birthDate, today)
  if (!emancipated && (candidate.isMinor || capacity === 'menor' || (age !== null && age < 18))) {
    errors.push('Responsável precisa ser maior de idade ou emancipado.')
  }
  return errors
}

/**
 * Busca candidatos no cadastro único por nome/CPF/telefone.
 * Segunda barreira de escopo: linha de outro environment/organization
 * nunca aparece, mesmo se a consulta devolver a mais. O próprio menor
 * fica fora dos resultados.
 */
export function selectGuardianCandidates(
  candidates: GuardianCandidate[],
  opts: { minorId: number; search: string; environment: string; organizationId?: string | null; limit?: number },
): GuardianCandidate[] {
  const term = normalizeText(opts.search)
  const digits = onlyDigits(opts.search)
  if (term.length < 2 && digits.length < 3) return []
  return candidates
    .filter((c) => Number(c.clientId) !== Number(opts.minorId))
    .filter((c) => !c.environment || c.environment === opts.environment)
    .filter((c) => !opts.organizationId || !c.organizationId || c.organizationId === opts.organizationId)
    .filter((c) => normalizeText(c.name).includes(term)
      || (digits.length >= 3 && (onlyDigits(c.document).includes(digits) || onlyDigits(c.phone).includes(digits))))
    .sort((a, b) => {
      const exactA = digits && onlyDigits(a.document) === digits ? 0 : 1
      const exactB = digits && onlyDigits(b.document) === digits ? 0 : 1
      return exactA - exactB || a.name.localeCompare(b.name, 'pt-BR')
    })
    .slice(0, opts.limit ?? 8)
}
/** Encerrar papel cliente é bloqueado com contrato/processo ativo. */
export function canEndClientRole(input: { activeContracts: number; activeProcesses: number }): { allowed: boolean; reason: string } {
  if (input.activeContracts > 0 || input.activeProcesses > 0) {
    const parts = [input.activeContracts ? `${input.activeContracts} contrato(s) ativo(s)` : '', input.activeProcesses ? `${input.activeProcesses} processo(s) ativo(s)` : ''].filter(Boolean).join(' e ')
    return { allowed: false, reason: `Não dá para encerrar o papel de cliente: há ${parts}. Encerre ou transfira antes.` }
  }
  return { allowed: true, reason: '' }
}
/** Guarda compartilhada exige dois responsáveis vigentes ou dispensa registrada. */
export function sharedCustodyCheck(guardians: GuardianOf[], waiverReason?: string | null): { ok: boolean; message: string } {
  const shared = guardians.some((g) => normalizeText(g.guardianshipType).includes('compartilhada'))
  if (!shared) return { ok: true, message: '' }
  if (guardians.length >= 2) return { ok: true, message: 'Guarda compartilhada com os dois responsáveis vinculados.' }
  if (waiverReason?.trim()) return { ok: true, message: `Guarda compartilhada com dispensa registrada: ${waiverReason.trim()}` }
  return { ok: false, message: 'Guarda compartilhada exige os dois responsáveis vinculados ou uma dispensa registrada com motivo.' }
}
export const maskMinorName = (name: string) => {
  const first = (name || '').trim().split(/\s+/)[0] || 'Menor'
  return `${first} ••• (menor)`
}
export function commissionTotals(rows: Array<{ total_commission?: any; total_paid?: any; remaining_balance?: any }>) {
  return rows.reduce((acc, r) => ({
    total: acc.total + Number(r.total_commission || 0),
    paid: acc.paid + Number(r.total_paid || 0),
    balance: acc.balance + Number(r.remaining_balance || 0),
  }), { total: 0, paid: 0, balance: 0 })
}
export const formatBRL = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** Grupos com mesmo documento — candidatos à mesclagem assistida (nunca automática). */
export function findDuplicates(list: Parceiro[]): Parceiro[][] {
  const byDoc = new Map<string, Parceiro[]>()
  for (const p of list) { const d = onlyDigits(p.document); if (d) byDoc.set(d, [...(byDoc.get(d) || []), p]) }
  return [...byDoc.values()].filter((g) => g.length > 1)
}

/** Campos cadastrais editáveis na ficha (allowlist; nunca papel/documento). */
export const PARCEIRO_DADOS_FIELDS = [
  'name', 'phone', 'email', 'birthDate', 'civilStatus', 'nationality', 'profession',
  'address', 'addressNumber', 'addressComplement', 'neighborhood', 'city', 'uf', 'cep',
  'pisNisNit',
] as const
export type ParceiroDadosField = (typeof PARCEIRO_DADOS_FIELDS)[number]

/** Monta o payload de edição cadastral: só allowlist, vazio vira null. */
export function parceiroDadosPayload(
  input: Partial<Record<ParceiroDadosField, string>>
): { payload: Record<string, string | null>; errors: string[] } {
  const payload: Record<string, string | null> = {}
  const errors: string[] = []
  for (const field of PARCEIRO_DADOS_FIELDS) {
    if (!(field in input)) continue
    const value = String(input[field] ?? '').trim()
    if (field === 'name' && !value) errors.push('Informe o nome.')
    if (field === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      errors.push('E-mail inválido.')
    }
    if (field === 'uf' && value && !/^[A-Za-z]{2}$/.test(value)) errors.push('UF deve ter 2 letras.')
    if (field === 'cep' && value && onlyDigits(value).length !== 8) errors.push('CEP deve ter 8 dígitos.')
    payload[field] = field === 'uf' && value ? value.toUpperCase() : value || null
  }
  if (Object.keys(payload).length === 0) errors.push('Nada para salvar.')
  return { payload, errors }
}

/** Valor digitado em reais ("1.234,56" ou "1234.56") -> número; inválido -> 0. */
export function parseBRLInput(value: string): number {
  const raw = String(value || '').trim().replace(/[^\d.,-]/g, '')
  if (!raw) return 0
  const normalized = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : raw
  const amount = Number(normalized)
  return Number.isFinite(amount) && amount > 0 ? amount : 0
}

export interface CommissionContractRow {
  id: number; status?: string | null; base_comissao?: any
  commissionValue?: any; commissionPercent?: any; commissionPaid?: boolean | null
  [k: string]: any
}
export interface CommissionStatusRow {
  contract_id?: number; total_commission?: any; total_paid?: any; remaining_balance?: any
  [k: string]: any
}
/** Estado de uma linha de comissão (mesma regra da tela antiga de Indicadores). */
export function commissionRowState(contract: CommissionContractRow, status?: CommissionStatusRow | null) {
  const isCancelado = contract.status === 'Cancelado'
  const balance = isCancelado ? 0 : Number(status?.remaining_balance || 0)
  return {
    isCancelado,
    hasBalance: balance > 0,
    totalCommission: isCancelado ? 0 : Number(status?.total_commission ?? contract.commissionValue ?? 0),
    totalPaid: Number(status?.total_paid || 0),
    balance,
    commissionPaid: Boolean(contract.commissionPaid),
  }
}

export interface PortalTokenRow {
  // token em claro não vem mais da listagem (só o hash fica no banco);
  // o link só é copiável no momento da geração.
  id: string; token?: string | null; type?: string | null; is_active?: boolean | null
  created_at?: string | null; expires_at?: string | null; last_accessed_at?: string | null
  [k: string]: any
}
/** Status do acesso ao portal: Ativo, Revogado ou Expirado (qualquer tipo
 *  com expires_at vencido expira — mesma regra da rota pública). */
export function portalTokenStatus(token: PortalTokenRow, now = new Date()) {
  const expiry = token.expires_at ? new Date(token.expires_at).getTime() : null
  const isExpired = expiry !== null && (!Number.isFinite(expiry) || now.getTime() >= expiry)
  return {
    label: !token.is_active ? 'Revogado' : isExpired ? 'Expirado' : 'Ativo',
    colorClass: !token.is_active
      ? 'border-red-200 bg-red-100 text-red-700'
      : isExpired
        ? 'border-amber-200 bg-amber-100 text-amber-700'
        : 'border-emerald-200 bg-emerald-100 text-emerald-700',
    isExpired,
  }
}
export const portalLink = (origin: string, token: string) =>
  `${String(origin || '').replace(/\/$/, '')}/portal/indicador/${token}`
/** Validade do link temporário a partir da duração em horas escolhida. */
export function tempLinkExpiry(hours: number, now = new Date()): string {
  const expires = new Date(now)
  expires.setHours(expires.getHours() + Math.max(1, Math.floor(hours) || 24))
  return expires.toISOString()
}

/** Valor para preencher o campo de pagamento (pagar saldo inteiro). */
export const brlInputValue = (v: number) =>
  Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Filtro "só com saldo a pagar" da tabela de comissões. */
export function filterCommissionContracts<T extends CommissionContractRow>(
  contracts: T[],
  statusRows: CommissionStatusRow[],
  onlyWithBalance: boolean,
): T[] {
  if (!onlyWithBalance) return contracts
  return contracts.filter((contract) =>
    commissionRowState(contract, statusRows.find((row) => row.contract_id === contract.id)).hasBalance)
}

export interface CommissionPaymentRow {
  id?: number | string; contract_id?: number; amount_paid?: any
  description?: string | null; created_at?: string | null
  [k: string]: any
}
/** Histórico de pagamentos agrupado por contrato, mais recente primeiro. */
export function groupPaymentsByContract(payments: CommissionPaymentRow[]): Map<number, CommissionPaymentRow[]> {
  const grouped = new Map<number, CommissionPaymentRow[]>()
  for (const payment of payments || []) {
    const key = Number(payment.contract_id)
    if (!key) continue
    grouped.set(key, [...(grouped.get(key) || []), payment])
  }
  for (const list of grouped.values()) {
    list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
  }
  return grouped
}

/** Link fixo ativo e não expirado do portal (o que vale agora), se existir. */
export function activeFixedToken(tokens: PortalTokenRow[], now = new Date()): PortalTokenRow | null {
  return (tokens || []).find(
    (token) => token.type === 'fixed' && token.is_active && !portalTokenStatus(token, now).isExpired,
  ) || null
}

/** Validação do pagamento antes da RPC: > 0 e nunca acima do saldo exibido.
 *  A validação definitiva de saldo/vínculo continua no banco (RPC). */
export function validateCommissionPaymentInput(value: string, balance: number): { amount: number; error: string | null } {
  const amount = parseBRLInput(value)
  if (!amount) return { amount: 0, error: 'Informe um valor válido para o pagamento.' }
  if (amount > Number(balance || 0) + 0.004) {
    return { amount, error: `Valor maior que o saldo a pagar (${formatBRL(balance)}). Confira e tente de novo.` }
  }
  return { amount, error: null }
}

/** Trava de envio único: enquanto uma ação está em voo, repetir o clique
 *  (ou disparar a mesma ação) não executa de novo. */
export class SingleFlight {
  private running = new Set<string>()
  isRunning(key: string) { return this.running.has(key) }
  async run<T>(key: string, fn: () => Promise<T>): Promise<T | null> {
    if (this.running.has(key)) return null
    this.running.add(key)
    try { return await fn() } finally { this.running.delete(key) }
  }
}

export interface FixedLinkSwapOps {
  listActiveFixedIds: () => Promise<{ ids: string[]; error: string | null }>
  revokeIds: (ids: string[]) => Promise<{ error: string | null }>
  insertFixed: () => Promise<{ token: string | null; error: string | null }>
  reactivateIds: (ids: string[]) => Promise<{ error: string | null }>
}
/**
 * Troca do link fixo com compensação: revoga os fixos ativos e insere o
 * novo; se a inserção falhar, reativa os anteriores para o indicador nunca
 * ficar sem link. Sem SQL novo — a janela entre revogar e inserir é curta
 * e qualquer falha volta ao estado anterior ou avisa explicitamente.
 */
export async function swapFixedPortalLink(ops: FixedLinkSwapOps): Promise<{ token: string | null; error: string | null }> {
  const current = await ops.listActiveFixedIds()
  if (current.error) return { token: null, error: 'Erro ao gerar link fixo. Nada foi alterado.' }
  if (current.ids.length) {
    const revoked = await ops.revokeIds(current.ids)
    if (revoked.error) return { token: null, error: 'Erro ao gerar link fixo. O link atual continua valendo.' }
  }
  const inserted = await ops.insertFixed()
  if (!inserted.error && inserted.token) return { token: inserted.token, error: null }
  if (current.ids.length) {
    const restored = await ops.reactivateIds(current.ids)
    if (!restored.error) {
      return { token: null, error: 'Não foi possível gerar o novo link fixo. O link anterior foi mantido e continua valendo.' }
    }
    return { token: null, error: 'Não foi possível gerar o novo link fixo e o anterior não pôde ser reativado automaticamente. Gere um novo link fixo para restabelecer o acesso.' }
  }
  return { token: null, error: 'Erro ao gerar link fixo.' }
}

/** Aba do painel de papéis (Dados, papéis existentes, Histórico de papéis). */
export interface FichaPanelTab { id: string; label: string; count?: number }
export interface UnifiedFichaTab { id: string; label: string; count?: number }

/**
 * Barra ÚNICA da ficha do parceiro: mescla as abas do painel de papéis com
 * as abas da ficha (Processos, Contratos & Financeiro, Documentos, Dados
 * por Área), sem duplicar conteúdo:
 * - "Dados" do painel vira "Visão Geral" (dados cadastrais uma vez só);
 * - papéis existentes entram logo depois, com seus contadores;
 * - "Histórico de papéis" vira "Histórico", somando interações do CRM.
 */
export function buildUnifiedFichaTabs(
  panelTabs: FichaPanelTab[],
  counts: { processes: number; contracts: number; documents: number; interactions: number },
  permissions: { processes: boolean; contracts: boolean; documents: boolean },
): UnifiedFichaTab[] {
  const roleTabs = panelTabs.filter((t) => !['dados', 'historico'].includes(t.id))
  const history = panelTabs.find((t) => t.id === 'historico')
  const tabs: UnifiedFichaTab[] = [
    { id: 'overview', label: 'Visão Geral' },
    ...roleTabs.map((t) => ({ id: t.id, label: t.label, count: t.count })),
  ]
  if (permissions.processes) tabs.push({ id: 'processes', label: 'Processos', count: counts.processes })
  if (permissions.contracts) tabs.push({ id: 'contracts', label: 'Contratos & Financeiro', count: counts.contracts })
  if (permissions.documents) tabs.push({ id: 'documents', label: 'Documentos', count: counts.documents })
  tabs.push({ id: 'areas', label: 'Dados por Área' })
  tabs.push({
    id: 'history', label: 'Histórico',
    count: (history?.count || 0) + counts.interactions || undefined,
  })
  return tabs
}

/** Qual aba do painel de papéis corresponde à aba ativa da barra única. */
export function panelTabForUnified(activeTab: string): string {
  if (activeTab === 'overview') return 'dados'
  if (activeTab === 'history') return 'historico'
  if (['cliente', 'indicador', 'fornecedor', 'responsavel'].includes(activeTab)) return activeTab
  return 'none'
}
