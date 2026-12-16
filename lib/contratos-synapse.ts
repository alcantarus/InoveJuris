// Contratos Synapse — lógica pura do mockup aprovado (16/12/2026).
// Sem número inventado: tudo deriva de contratos/parcelas/guias reais,
// sempre escopados por environment + organization na consulta.
// Decisões padrão do mockup:
//  * pró-bono pode coexistir com GPS adiantada, sem honorários;
//  * parcela paga é imutável; editar o caso não toca parcela paga;
//  * cancelar é barrado com pagamento ou GPS adiantada em aberto;
//  * excedente de GPS não gera comissão; comissão só sobre honorários,
//    gerada rateada pelo total de honorários do contrato;
//  * não há conta nem saldo de cliente; sem integração de saída com o
//    Fluxo de Caixa (a saída da GPS é lançamento manual de Al).

export type ContractFilter =
  | 'ativos' | 'atrasados' | 'gps' | 'despesas' | 'assinatura' | 'probono'
  | 'financiado' | 'quitados' | 'cancelados' | 'todos'

export const CONTRACT_FILTERS: { key: ContractFilter; label: string }[] = [
  { key: 'ativos', label: 'Ativos' },
  { key: 'atrasados', label: 'Atrasados' },
  { key: 'gps', label: 'GPS adiantada' },
  { key: 'despesas', label: 'Despesas financiadas' },
  { key: 'assinatura', label: 'Assinatura pendente' },
  { key: 'probono', label: 'Pró-bono' },
  { key: 'financiado', label: 'Financiados' },
  { key: 'quitados', label: 'Quitados' },
  { key: 'cancelados', label: 'Cancelados' },
  { key: 'todos', label: 'Todos' },
]

export type ContractSort = 'vencimento' | 'maior-receber' | 'cliente' | 'recentes'
export const CONTRACT_SORTS: { key: ContractSort; label: string }[] = [
  { key: 'vencimento', label: 'Vencimento mais próximo' },
  { key: 'maior-receber', label: 'Maior valor a receber' },
  { key: 'cliente', label: 'Cliente de A a Z' },
  { key: 'recentes', label: 'Contratos mais recentes' },
]

export interface InstallmentRow {
  id?: number | null
  contract_id?: number | null
  installmentNumber?: number | null
  dueDate?: string | null
  original_due_date?: string | null
  amount?: number | null
  amountPaid?: number | null
  status?: string | null
  kind?: string | null
  type?: string | null
  is_excess?: boolean | null
  parent_installment_id?: number | null
  gps_guide_id?: number | null
  gps_competence?: string | null
  expense_id?: number | null
  expense_type?: string | null
  expense_description?: string | null
  awaiting_benefit?: boolean | null
}

export interface GpsGuideRow {
  id?: number | null
  contract_id?: number | null
  competence?: string | null
  due_date?: string | null
  amount?: number | null
  paid_amount?: number | null
  paid_date?: string | null
  paid_by?: string | null
  status?: string | null
  guide_file?: string | null
  receipt_file?: string | null
  installment_id?: number | null
  reimbursed_amount?: number | null
  notes?: string | null
}

/** Despesa financiada: adiantamento que vira parcela de reembolso própria. */
export interface ExpenseRow {
  id?: number | null
  contract_id?: number | null
  type?: string | null
  description?: string | null
  amount?: number | null
  advanced_date?: string | null
  due_date?: string | null
  advanced_by?: string | null
  advanced_by_name?: string | null
  receipt_file?: string | null
  receipt_file_id?: string | null
  status?: string | null
  installment_id?: number | null
  reimbursed_amount?: number | null
  notes?: string | null
  created_at?: string | null
}

export interface ContractRow {
  id: number
  client_id?: number | null
  product_id?: number | null
  indicator_id?: number | null
  lawyer_id?: number | null
  status?: string | null
  product?: string | null
  lawArea?: string | null
  contractValue?: number | null
  base_comissao?: number | null
  commissionPercent?: number | null
  commissionValue?: number | null
  commission_override_value?: number | null
  amountReceived?: number | null
  amountReceivable?: number | null
  installmentsCount?: number | null
  paymentMethod?: string | null
  processNumber?: string | null
  contractNumber?: string | null
  inssNB?: string | null
  inssProtocol?: string | null
  inssDeferred?: boolean | null
  inss_deferment_status?: string | null
  inss_deferment_date?: string | null
  contractSigned?: boolean | null
  proxySigned?: boolean | null
  contract_signed_at?: string | null
  contract_signed_file?: string | null
  proxy_signed_at?: string | null
  proxy_signed_file?: string | null
  isProBono?: boolean | null
  isFinanced?: boolean | null
  financed_by?: string | null
  gps_entity?: string | null
  childbirthDate?: string | null
  rn_birth_date?: string | null
  rn_name?: string | null
  rn_sex?: string | null
  observations?: string | null
  launchDate?: string | null
  contractDate?: string | null
  created_at?: string | null
  clients?: { name?: string | null; document?: string | null; phone?: string | null } | null
  indicators?: { name?: string | null } | null
  installments?: InstallmentRow[] | null
  gps_guides?: GpsGuideRow[] | null
  expenses?: ExpenseRow[] | null
}

export const norm = (s?: string | null) => String(s ?? '').trim().toLowerCase()
export const day = (s?: string | null) => String(s ?? '').slice(0, 10)
export const money = (v?: number | null) => Number(v || 0)

const OPEN = ['aberto', 'aberta', 'parcial', 'atrasada', 'atrasado', 'prorrogada', 'prorrogado', 'estornado', 'estornada']
const PAID = ['quitado', 'quitada', 'pago', 'paga']

export const isOpenInstallment = (i: InstallmentRow) => OPEN.includes(norm(i.status))
export const isPaidInstallment = (i: InstallmentRow) => PAID.includes(norm(i.status))
export const installmentBalance = (i: InstallmentRow) =>
  Math.max(0, money(i.amount) - money(i.amountPaid))

/** Tipo da parcela: honorários, reembolso GPS, reembolso de despesa
 *  financiada ou excedente (reembolsos e excedente sem comissão).
 *  A parcela de despesa grava kind='gps_reembolso' + expense_id no banco
 *  (mesmas travas do reembolso GPS); aqui o expense_id distingue. */
export function installmentKind(i: InstallmentRow): 'honorarios' | 'gps' | 'despesa' | 'excedente' {
  if (i.is_excess) return 'excedente'
  const k = norm(i.kind)
  if (k === 'despesa_reembolso' || k === 'reembolso_despesa' || i.expense_id) return 'despesa'
  if (k === 'gps' || k === 'gps_reembolso' || k === 'reembolso_gps') return 'gps'
  if (k === 'excedente') return 'excedente'
  return 'honorarios'
}

export const visibleInstallments = (c: ContractRow): InstallmentRow[] =>
  (c.installments || []).filter((i) => !['reabsorvida', 'cancelada', 'cancelado'].includes(norm(i.status)))

export const honorInstallments = (c: ContractRow) =>
  visibleInstallments(c).filter((i) => installmentKind(i) === 'honorarios')
export const gpsInstallments = (c: ContractRow) =>
  visibleInstallments(c).filter((i) => installmentKind(i) === 'gps')
export const expenseInstallments = (c: ContractRow) =>
  visibleInstallments(c).filter((i) => installmentKind(i) === 'despesa')

const sumPaid = (rows: InstallmentRow[]) =>
  rows.reduce((s, i) => s + Math.min(money(i.amountPaid), money(i.amount)), 0)
const sumOpen = (rows: InstallmentRow[]) =>
  rows.filter(isOpenInstallment).reduce((s, i) => s + installmentBalance(i), 0)

export const receivedHonor = (c: ContractRow) => sumPaid(honorInstallments(c))
export const receivedGps = (c: ContractRow) => sumPaid(gpsInstallments(c))
export const receivedDespesa = (c: ContractRow) => sumPaid(expenseInstallments(c))
export const receivedTotal = (c: ContractRow) =>
  receivedHonor(c) + receivedGps(c) + receivedDespesa(c)
export const receivableHonor = (c: ContractRow) => sumOpen(honorInstallments(c))
export const receivableGps = (c: ContractRow) => sumOpen(gpsInstallments(c))
export const receivableDespesa = (c: ContractRow) => sumOpen(expenseInstallments(c))
export const receivableTotal = (c: ContractRow) =>
  receivableHonor(c) + receivableGps(c) + receivableDespesa(c)

/** Total de honorários contratados (sem GPS). Pró-bono = 0. */
export const honorTotal = (c: ContractRow) =>
  c.isProBono ? 0 : money(c.contractValue) ||
    honorInstallments(c).reduce((s, i) => s + money(i.amount), 0)

export function overdueInstallments(c: ContractRow, today: string): InstallmentRow[] {
  if (norm(c.status) === 'cancelado') return []
  return visibleInstallments(c).filter((i) =>
    isOpenInstallment(i) && !i.awaiting_benefit &&
    !['prorrogada', 'prorrogado'].includes(norm(i.status)) &&
    day(i.dueDate) !== '' && day(i.dueDate) < today && installmentBalance(i) > 0.005)
}

export function nextInstallment(c: ContractRow): InstallmentRow | null {
  const open = visibleInstallments(c)
    .filter((i) => isOpenInstallment(i) && installmentBalance(i) > 0.005)
    .sort((a, b) => day(a.dueDate).localeCompare(day(b.dueDate)))
  return open[0] || null
}

export type Situacao = 'ativo' | 'atrasado' | 'quitado' | 'cancelado'
export const SITUACAO_LABEL: Record<Situacao, string> = {
  ativo: 'Ativo', atrasado: 'Com atraso', quitado: 'Quitado', cancelado: 'Cancelado',
}

export function situacao(c: ContractRow, today: string): Situacao {
  const st = norm(c.status)
  if (st === 'cancelado') return 'cancelado'
  const rows = visibleInstallments(c)
  const hasOpen = rows.some((i) => isOpenInstallment(i) && installmentBalance(i) > 0.005)
  if (st === 'quitado' && !hasOpen) return 'quitado'
  if (!hasOpen && rows.length > 0 && rows.every((i) => isPaidInstallment(i))) return 'quitado'
  if (overdueInstallments(c, today).length > 0) return 'atrasado'
  return 'ativo'
}

export const isActive = (c: ContractRow, today: string) =>
  ['ativo', 'atrasado'].includes(situacao(c, today))

export const signaturePending = (c: ContractRow, today: string) =>
  isActive(c, today) && (!c.contractSigned || !c.proxySigned)

export type DefermentStatus = 'aguardando' | 'deferido' | 'indeferido' | 'nao_se_aplica'
export function defermentStatus(c: ContractRow): DefermentStatus {
  const s = norm(c.inss_deferment_status)
  if (s === 'deferido' || s === 'indeferido' || s === 'aguardando' || s === 'nao_se_aplica') return s
  if (c.inssDeferred) return 'deferido'
  return 'aguardando'
}

export const isMaternity = (c: Pick<ContractRow, 'product'>) =>
  norm(c.product).includes('maternidade')

export function badges(c: ContractRow): string[] {
  const out: string[] = []
  if (c.isProBono) out.push('Pró-bono')
  if (c.isFinanced) out.push('Financiado')
  if (receivableGps(c) > 0.005) out.push('GPS adiantada')
  if (receivableDespesa(c) > 0.005) out.push('Despesa financiada')
  if (!c.contractSigned) out.push('Contrato sem assinatura')
  if (!c.proxySigned) out.push('Procuração sem assinatura')
  return out
}

export function matchesFilter(c: ContractRow, filter: ContractFilter, today: string): boolean {
  const s = situacao(c, today)
  switch (filter) {
    case 'ativos': return s === 'ativo' || s === 'atrasado'
    case 'atrasados': return s === 'atrasado'
    case 'gps': return isActive(c, today) && receivableGps(c) > 0.005
    case 'despesas': return isActive(c, today) && receivableDespesa(c) > 0.005
    case 'assinatura': return signaturePending(c, today)
    case 'probono': return Boolean(c.isProBono) && s !== 'cancelado'
    case 'financiado': return Boolean(c.isFinanced) && s !== 'cancelado'
    case 'quitados': return s === 'quitado'
    case 'cancelados': return s === 'cancelado'
    default: return true
  }
}

const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export function matchesSearch(c: ContractRow, term: string): boolean {
  const t = strip(term.trim())
  if (!t) return true
  const digits = t.replace(/\D/g, '')
  const hay = strip([
    c.clients?.name || '', c.product || '', c.lawArea || '',
    c.indicators?.name || '', String(c.id), c.contractNumber || '',
  ].join(' '))
  if (hay.includes(t)) return true
  if (digits.length >= 3) {
    const ids = [c.processNumber || '', c.inssNB || '', c.inssProtocol || '', c.clients?.document || '']
      .map((v) => v.replace(/\D/g, ''))
    return ids.some((v) => v.includes(digits))
  }
  return false
}

export function sortContracts(rows: ContractRow[], sort: ContractSort): ContractRow[] {
  const arr = [...rows]
  switch (sort) {
    case 'maior-receber':
      return arr.sort((a, b) => receivableTotal(b) - receivableTotal(a))
    case 'cliente':
      return arr.sort((a, b) => String(a.clients?.name || '').localeCompare(String(b.clients?.name || ''), 'pt-BR'))
    case 'recentes':
      return arr.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    default:
      return arr.sort((a, b) => {
        const da = day(nextInstallment(a)?.dueDate) || '9999-12-31'
        const db = day(nextInstallment(b)?.dueDate) || '9999-12-31'
        return da.localeCompare(db) || receivableTotal(b) - receivableTotal(a)
      })
  }
}

export function paginate<T>(rows: T[], page: number, perPage: number) {
  const totalPages = Math.max(1, Math.ceil(rows.length / perPage))
  const current = Math.min(Math.max(1, page), totalPages)
  return { page: current, totalPages, items: rows.slice((current - 1) * perPage, current * perPage) }
}

/** Comissão total: valor digitado (override) manda; senão base digitada × %. */
export function commissionTotal(c: ContractRow): number {
  if (c.isProBono || !c.indicator_id) return 0
  if (c.commission_override_value != null) return money(c.commission_override_value)
  const base = money(c.base_comissao)
  const pct = money(c.commissionPercent)
  if (base > 0 && pct > 0) return Math.round(base * pct) / 100
  return money(c.commissionValue)
}

/**
 * Comissão já gerada: rateada pelo total de honorários conforme o cliente
 * paga honorários. GPS e excedente nunca geram comissão.
 */
export function commissionGenerated(c: ContractRow): number {
  const total = commissionTotal(c)
  const honor = honorTotal(c)
  if (total <= 0 || honor <= 0) return 0
  const ratio = Math.min(1, receivedHonor(c) / honor)
  return Math.round(total * ratio * 100) / 100
}

export function progressPercent(c: ContractRow): number {
  const honor = honorTotal(c)
  if (honor <= 0) return 0
  return Math.min(100, Math.round((receivedHonor(c) / honor) * 100))
}

/** Trava forte de cancelamento (mockup): pagamento ou GPS aberta barra. */
export function cancelBlockReason(c: ContractRow): string | null {
  const s = norm(c.status)
  if (s === 'cancelado') return 'Este contrato já está cancelado.'
  if (receivableGps(c) > 0.005) {
    return 'Não é possível cancelar: há GPS adiantada aguardando reembolso. Receba o reembolso ou estorne o lançamento antes.'
  }
  if (receivableDespesa(c) > 0.005) {
    return 'Não é possível cancelar: há despesa financiada aguardando reembolso. Receba o reembolso ou estorne o lançamento antes.'
  }
  const paid = visibleInstallments(c).some((i) => money(i.amountPaid) > 0.005)
  if (paid) {
    return 'Não é possível cancelar títulos com pagamentos atrelados. Estorne os pagamentos primeiro.'
  }
  if (s === 'quitado') return 'Não é possível cancelar um contrato já quitado.'
  return null
}

/** Editar o caso é permitido sem tocar parcela paga (imutável). */
export function editBlockReason(c: ContractRow): string | null {
  if (norm(c.status) === 'cancelado') return 'Contrato cancelado não pode ser editado.'
  return null
}

export const hasPaidInstallment = (c: ContractRow) =>
  visibleInstallments(c).some((i) => money(i.amountPaid) > 0.005)

/**
 * Banner da edição geral travada (mockup despesas financiadas): parcela
 * recebida nunca muda e contrato quitado não reabre pela edição geral.
 * A operação separada "Lançar despesa financiada" continua permitida nos
 * dois casos — ela só acrescenta despesa + parcela nova, sem tocar paga.
 */
export function generalEditLockBanner(c: ContractRow, today: string): string | null {
  if (norm(c.status) === 'cancelado') return null
  if (situacao(c, today) === 'quitado') {
    return 'Contrato quitado: a edição geral está travada e nenhuma parcela recebida muda. '
      + 'Para adiantar uma despesa, use "Lançar despesa financiada" — ela só acrescenta uma '
      + 'parcela nova de reembolso, sem tocar nas parcelas pagas.'
  }
  if (hasPaidInstallment(c)) {
    return 'Edição geral travada nas parcelas já recebidas: elas são imutáveis e não mudam. '
      + 'Para adiantar uma despesa, use "Lançar despesa financiada" — ela só acrescenta uma '
      + 'parcela nova de reembolso, sem tocar nas parcelas pagas.'
  }
  return null
}

/** Lançar despesa financiada: permitido com parcela recebida e até com o
 *  contrato quitado; só contrato cancelado não recebe despesa nova. */
export const canLaunchExpense = (c: ContractRow) => norm(c.status) !== 'cancelado'

export interface ContractsSummary {
  ativos: number
  contratado: number
  recebido: number
  recebidoHonor: number
  recebidoGps: number
  recebidoDespesa: number
  aReceber: number
  aReceberHonor: number
  aReceberGps: number
  aReceberDespesa: number
  gpsAberto: number
  gpsClientes: number
  despesasAberto: number
  despesasClientes: number
  atrasados: number
  atrasadoValor: number
  vencendo7: number
  guiasAPagar: number
  guiasVencidas: number
  guiasVencendo7: number
  guiasAPagarValor: number
  semAssinatura: number
  aguardandoInss: number
}

export function addDays(dayStr: string, days: number): string {
  const d = new Date(`${dayStr}T12:00:00`)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

export function summarizeContracts(rows: ContractRow[], today: string): ContractsSummary {
  const ativos = rows.filter((c) => isActive(c, today))
  const s: ContractsSummary = {
    ativos: ativos.length, contratado: 0, recebido: 0, recebidoHonor: 0,
    recebidoGps: 0, recebidoDespesa: 0, aReceber: 0, aReceberHonor: 0,
    aReceberGps: 0, aReceberDespesa: 0,
    gpsAberto: 0, gpsClientes: 0, despesasAberto: 0, despesasClientes: 0,
    atrasados: 0, atrasadoValor: 0,
    vencendo7: 0, guiasAPagar: 0, guiasVencidas: 0, guiasVencendo7: 0,
    guiasAPagarValor: 0, semAssinatura: 0, aguardandoInss: 0,
  }
  for (const c of ativos) {
    s.contratado += honorTotal(c)
    s.recebidoHonor += receivedHonor(c)
    s.recebidoGps += receivedGps(c)
    s.recebidoDespesa += receivedDespesa(c)
    s.aReceberHonor += receivableHonor(c)
    s.aReceberGps += receivableGps(c)
    s.aReceberDespesa += receivableDespesa(c)
    if (receivableGps(c) > 0.005) s.gpsClientes += 1
    if (receivableDespesa(c) > 0.005) s.despesasClientes += 1
    const atr = overdueInstallments(c, today)
    if (atr.length) {
      s.atrasados += 1
      s.atrasadoValor += atr.reduce((x, i) => x + installmentBalance(i), 0)
    }
    const prox = nextInstallment(c)
    if (prox && day(prox.dueDate) >= today && day(prox.dueDate) <= addDays(today, 7)) s.vencendo7 += 1
    if (signaturePending(c, today)) s.semAssinatura += 1
    if (defermentStatus(c) === 'aguardando') s.aguardandoInss += 1
    for (const g of c.gps_guides || []) {
      if (norm(g.status) === 'a_pagar') {
        s.guiasAPagar += 1
        s.guiasAPagarValor += money(g.amount)
        if (day(g.due_date) < today) s.guiasVencidas += 1
        else if (day(g.due_date) <= addDays(today, 7)) s.guiasVencendo7 += 1
      }
    }
  }
  s.recebido = s.recebidoHonor + s.recebidoGps + s.recebidoDespesa
  s.aReceber = s.aReceberHonor + s.aReceberGps + s.aReceberDespesa
  s.gpsAberto = s.aReceberGps
  s.despesasAberto = s.aReceberDespesa
  return s
}

/** Gera o cronograma de honorários do wizard (pró-bono: sem parcelas). */
export function buildHonorSchedule(input: {
  total: number; count: number; firstDue: string; proBono: boolean
}): { installmentNumber: number; dueDate: string; amount: number }[] {
  if (input.proBono || input.total <= 0) return []
  const count = Math.max(1, Math.min(120, Math.floor(input.count) || 1))
  const base = Math.floor((input.total / count) * 100) / 100
  const out: { installmentNumber: number; dueDate: string; amount: number }[] = []
  const first = new Date(`${input.firstDue}T12:00:00`)
  for (let n = 1; n <= count; n += 1) {
    const d = new Date(first)
    d.setMonth(d.getMonth() + (n - 1))
    const amount = n === count
      ? Math.round((input.total - base * (count - 1)) * 100) / 100
      : base
    out.push({ installmentNumber: n, dueDate: d.toISOString().slice(0, 10), amount })
  }
  return out
}

export function installmentLabel(c: ContractRow, i: InstallmentRow): string {
  if (installmentKind(i) === 'despesa') {
    const tipo = i.expense_type
      ? ({ gps: 'GPS', autenticacao: 'autenticação', xerox: 'xerox',
           deslocamento: 'deslocamento', combustivel: 'combustível',
           outra: 'outra despesa' } as Record<string, string>)[norm(i.expense_type)]
      : null
    return `Reembolso de despesa${tipo ? ` · ${tipo}` : ' financiada'}${
      i.expense_description ? ` — ${i.expense_description}` : ''}`
  }
  if (installmentKind(i) === 'gps') {
    return `Reembolso GPS${i.gps_competence ? ` · competência ${i.gps_competence}` : ''}`
  }
  if (installmentKind(i) === 'excedente') return 'Excedente (sem comissão)'
  const total = honorInstallments(c).length
  return `Parcela ${i.installmentNumber ?? '—'}${total ? ` de ${total}` : ''} — honorários`
}
