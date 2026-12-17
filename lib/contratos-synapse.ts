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
//    Fluxo de Caixa (a saída da GPS é lançamento manual de Al);
//  * recebimento parcial desdobra em árvore residual 1 -> 1.1 -> 1.1.1
//    (modelo restaurado, decisão de Al em 17/12/2026): a mãe fecha
//    Quitado com o valor pago nela, só a folha ativa carrega o saldo,
//    recebe e prorroga; ancestrais desdobrados não contam saldo em
//    nenhum total. Ex.: contrato 144 saneado — 281 parcela 1 Quitado
//    pago 500 (saldo na 1.1), 286 parcela 1.1 Quitado pago 500 (saldo
//    na 1.1.1), 287 parcela 1.1.1 Aberto 2.000 (folha), 282 GPS 178,31
//    Quitado. Antes do saneamento (mãe Parcial com filhas irmãs), a
//    tela mostra a árvore sem duplicar: só a folha mais recente conta.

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
  installment_path?: string | null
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

/** Excedente quitado vinculado ao pagamento: é parcela real, nunca residual. */
export const isExcessInstallment = (i: InstallmentRow): boolean =>
  Boolean(i.is_excess) || norm(i.kind) === 'excedente' || norm(i.type) === 'excedente'

/**
 * Filha residual do desdobramento: filha de outra parcela
 * (parent_installment_id) ou caminho com ponto (1.1, 1.1.1).
 * Excedente é exceção expressa: parcela própria quitada vinculada ao
 * pagamento, nunca nó da árvore residual.
 */
export const isResidualChildInstallment = (i: InstallmentRow): boolean =>
  !isExcessInstallment(i) &&
  (i.parent_installment_id != null || String(i.installment_path || '').includes('.'))

/** @deprecated Nome da rodada saldo-na-mãe; use isResidualChildInstallment. */
export const isLegacyResidualInstallment = isResidualChildInstallment

const HIDDEN_STATUSES = ['reabsorvida', 'cancelada', 'cancelado']

/**
 * Parcela que a tela mostra: toda a árvore residual aparece (mãe
 * desdobrada, nós intermediários e folha); só Reabsorvida/Cancelada(o)
 * ficam fora. Quem conta saldo é outra pergunta — ver countableBalance.
 */
export const isVisibleInstallment = (i: InstallmentRow): boolean =>
  !HIDDEN_STATUSES.includes(norm(i.status))

export const visibleInstallments = (c: ContractRow): InstallmentRow[] =>
  (c.installments || []).filter(isVisibleInstallment)

export const honorInstallments = (c: ContractRow) =>
  visibleInstallments(c).filter((i) => installmentKind(i) === 'honorarios')
export const gpsInstallments = (c: ContractRow) =>
  visibleInstallments(c).filter((i) => installmentKind(i) === 'gps')
export const expenseInstallments = (c: ContractRow) =>
  visibleInstallments(c).filter((i) => installmentKind(i) === 'despesa')
export const excessInstallments = (c: ContractRow) =>
  visibleInstallments(c).filter((i) => installmentKind(i) === 'excedente')

/** Caminho da parcela na árvore: "1", "1.1", "1.1.1" (ou o número). */
export const installmentPathLabel = (i: InstallmentRow): string =>
  String(i.installment_path || '').trim() ||
  (i.installmentNumber != null ? String(i.installmentNumber) : '—')

export const installmentTreeDepth = (i: InstallmentRow): number =>
  Math.max(0, installmentPathLabel(i).split('.').filter(Boolean).length - 1)

/** Caminho que a próxima filha residual terá se esta folha desdobrar. */
export const nextChildPathLabel = (i: InstallmentRow): string =>
  `${installmentPathLabel(i)}.1`

const sameContract = (a: InstallmentRow, b: InstallmentRow): boolean =>
  a.contract_id == null || b.contract_id == null ||
  Number(a.contract_id) === Number(b.contract_id)

/**
 * Filhas ativas de um nó dentro do conjunto informado (parcelas do
 * mesmo contrato). Vínculo principal: parent_installment_id; sem ele,
 * o caminho (1 -> 1.1) identifica a filha. Excedente nunca é filha.
 */
export function activeChildrenOf<T extends InstallmentRow>(rows: T[], i: T): T[] {
  const path = installmentPathLabel(i)
  return (rows || []).filter((r) => {
    if (r === i || (r.id != null && i.id != null && Number(r.id) === Number(i.id))) return false
    if (!isVisibleInstallment(r) || isExcessInstallment(r) || !sameContract(r, i)) return false
    if (r.parent_installment_id != null && i.id != null) {
      return Number(r.parent_installment_id) === Number(i.id)
    }
    const rp = String(r.installment_path || '').trim()
    return Boolean(rp) && rp.startsWith(`${path}.`) &&
      rp.split('.').length === path.split('.').length + 1
  })
}

export const hasActiveChild = <T extends InstallmentRow>(rows: T[], i: T): boolean =>
  activeChildrenOf(rows, i).length > 0

/**
 * Irmã superada (estado pré-saneamento, ex.: 1.1 e 1.2 nascidas da
 * mesma mãe pelo modelo quebrado): no modelo residual uma mãe tem uma
 * única filha; havendo irmãs ativas, só a mais recente carrega o
 * saldo — as anteriores aparecem como Desdobrada, sem duplicar.
 */
export function isSupersededSibling<T extends InstallmentRow>(rows: T[], i: T): boolean {
  if (i.parent_installment_id == null || isExcessInstallment(i)) return false
  const siblings = (rows || []).filter((r) =>
    isVisibleInstallment(r) && !isExcessInstallment(r) && sameContract(r, i) &&
    r.parent_installment_id != null &&
    Number(r.parent_installment_id) === Number(i.parent_installment_id))
  if (siblings.length < 2) return false
  const latest = [...siblings].sort((a, b) =>
    Number(b.id || 0) - Number(a.id || 0) ||
    installmentPathLabel(b).localeCompare(installmentPathLabel(a), 'pt-BR', { numeric: true }))[0]
  return Number(latest.id || 0) !== Number(i.id || 0)
}

/** Folha ativa da árvore: é ela que conta saldo, recebe e prorroga. */
export const isActiveLeaf = <T extends InstallmentRow>(rows: T[], i: T): boolean =>
  isVisibleInstallment(i) && !hasActiveChild(rows, i) && !isSupersededSibling(rows, i)

/** Nó fechado pelo desdobramento: saldo mora na folha descendente. */
export const isDesdobrada = <T extends InstallmentRow>(rows: T[], i: T): boolean =>
  isVisibleInstallment(i) && (hasActiveChild(rows, i) || isSupersededSibling(rows, i))

/** Folha ativa descendente de um nó (ele mesmo, se já for a folha). */
export function treeLeafFor<T extends InstallmentRow>(rows: T[], i: T): T {
  let current: T = i
  for (let guard = 0; guard < 50; guard += 1) {
    if (isSupersededSibling(rows, current)) {
      const siblings = (rows || []).filter((r) =>
        isVisibleInstallment(r) && !isExcessInstallment(r) && sameContract(r, current) &&
        r.parent_installment_id != null &&
        Number(r.parent_installment_id) === Number(current.parent_installment_id))
      const latest = [...siblings].sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0]
      if (latest && latest !== current) { current = latest; continue }
    }
    const children = activeChildrenOf(rows, current)
    if (!children.length) return current
    current = [...children].sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0]
  }
  return current
}

/**
 * Saldo que conta em totais/fila/extrato: só folha ativa aberta.
 * Mãe Quitado desdobrada (amountPaid < amount) conta zero — o saldo
 * dela já mora na folha. Folha Parcial legada sem filha conta o que
 * falta nela mesma.
 */
export function countableBalance<T extends InstallmentRow>(rows: T[], i: T): number {
  if (!isActiveLeaf(rows, i) || !isOpenInstallment(i)) return 0
  return installmentBalance(i)
}

/** Receber e prorrogar só na folha ativa com saldo. */
export const canReceiveInstallment = <T extends InstallmentRow>(rows: T[], i: T): boolean =>
  countableBalance(rows, i) > 0.005
export const canProrrogarInstallment = canReceiveInstallment

export function descendantsOf<T extends InstallmentRow>(rows: T[], i: T): T[] {
  const out: T[] = []
  const walk = (node: T) => {
    for (const child of activeChildrenOf(rows, node)) { out.push(child); walk(child) }
  }
  walk(i)
  return out
}

export type ReversalMode = 'desfazer' | 'estornar' | 'bloqueado'

/**
 * Estorno por pagamento, colapso nível a nível:
 *  - nó com filha ativa e nenhum descendente pago: "Desfazer
 *    desdobramento" (colapso de um nível, folha reabsorvida);
 *  - descendente com pagamento: bloqueado aqui — estorna-se primeiro
 *    a folha, um nível por vez, sem travar o nível certo;
 *  - folha/raiz sem filha: estorno comum do pagamento;
 *  - irmãs anômalas pré-saneamento: bloqueado até sanear a árvore.
 */
export function reversalMode<T extends InstallmentRow>(rows: T[], i: T): ReversalMode | null {
  if (!isVisibleInstallment(i) || money(i.amountPaid) <= 0.005) return null
  if (isSupersededSibling(rows, i)) return 'bloqueado'
  const children = activeChildrenOf(rows, i)
  if (!children.length) return 'estornar'
  if (children.length > 1) return 'bloqueado'
  const descendantPaid = descendantsOf(rows, i).some((d) => money(d.amountPaid) > 0.005)
  return descendantPaid ? 'bloqueado' : 'desfazer'
}

export const canUndoDesdobramento = <T extends InstallmentRow>(rows: T[], i: T): boolean =>
  reversalMode(rows, i) === 'desfazer'

/** Ordem da árvore: 1, 1.1, 1.1.1, 2 (GPS), ... pelo caminho. */
export function sortInstallmentTree<T extends InstallmentRow>(rows: T[]): T[] {
  const seg = (i: T) => installmentPathLabel(i).split('.').map((x) => Number(x) || 0)
  return [...(rows || [])].sort((a, b) => {
    const sa = seg(a); const sb = seg(b)
    for (let k = 0; k < Math.max(sa.length, sb.length); k += 1) {
      if (sa[k] == null) return -1
      if (sb[k] == null) return 1
      if (sa[k] !== sb[k]) return sa[k] - sb[k]
    }
    return day(a.dueDate).localeCompare(day(b.dueDate)) || Number(a.id || 0) - Number(b.id || 0)
  })
}

const sumPaid = (rows: InstallmentRow[]) =>
  rows.reduce((s, i) => s + Math.min(money(i.amountPaid), money(i.amount)), 0)
const sumOpen = (all: InstallmentRow[], rows: InstallmentRow[]) =>
  rows.reduce((s, i) => s + countableBalance(all, i), 0)

export const receivedHonor = (c: ContractRow) => sumPaid(honorInstallments(c))
export const receivedGps = (c: ContractRow) => sumPaid(gpsInstallments(c))
export const receivedDespesa = (c: ContractRow) => sumPaid(expenseInstallments(c))
export const receivedExcedente = (c: ContractRow) => sumPaid(excessInstallments(c))
/** Recebido total por tipo: honorários + GPS + despesas + excedente. */
export const receivedTotal = (c: ContractRow) =>
  receivedHonor(c) + receivedGps(c) + receivedDespesa(c) + receivedExcedente(c)
export const receivableHonor = (c: ContractRow) => sumOpen(visibleInstallments(c), honorInstallments(c))
export const receivableGps = (c: ContractRow) => sumOpen(visibleInstallments(c), gpsInstallments(c))
export const receivableDespesa = (c: ContractRow) => sumOpen(visibleInstallments(c), expenseInstallments(c))
export const receivableExcedente = (c: ContractRow) => sumOpen(visibleInstallments(c), excessInstallments(c))
/** A receber total por tipo: honorários + GPS + despesas + excedente. */
export const receivableTotal = (c: ContractRow) =>
  receivableHonor(c) + receivableGps(c) + receivableDespesa(c) + receivableExcedente(c)

/** Total de honorários contratados (sem GPS). Pró-bono = 0. */
export const honorTotal = (c: ContractRow) => {
  if (c.isProBono) return 0
  if (money(c.contractValue) > 0) return money(c.contractValue)
  // Sem valor gravado: soma só as raízes de honorários — somar a árvore
  // inteira (1 + 1.1 + 1.1.1) inflaria o contratado.
  const roots = honorInstallments(c).filter((i) => !isResidualChildInstallment(i))
  return (roots.length ? roots : honorInstallments(c))
    .reduce((s, i) => s + money(i.amount), 0)
}

export function overdueInstallments(c: ContractRow, today: string): InstallmentRow[] {
  if (norm(c.status) === 'cancelado') return []
  const all = visibleInstallments(c)
  return all.filter((i) =>
    !i.awaiting_benefit &&
    !['prorrogada', 'prorrogado'].includes(norm(i.status)) &&
    day(i.dueDate) !== '' && day(i.dueDate) < today && countableBalance(all, i) > 0.005)
}

export function nextInstallment(c: ContractRow): InstallmentRow | null {
  const all = visibleInstallments(c)
  const open = all
    .filter((i) => countableBalance(all, i) > 0.005)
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
  const hasOpen = rows.some((i) => countableBalance(rows, i) > 0.005)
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
  recebidoExcedente: number
  aReceber: number
  aReceberHonor: number
  aReceberGps: number
  aReceberDespesa: number
  aReceberExcedente: number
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
    recebidoGps: 0, recebidoDespesa: 0, recebidoExcedente: 0, aReceber: 0, aReceberHonor: 0,
    aReceberGps: 0, aReceberDespesa: 0, aReceberExcedente: 0,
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
    s.recebidoExcedente += receivedExcedente(c)
    s.aReceberHonor += receivableHonor(c)
    s.aReceberGps += receivableGps(c)
    s.aReceberDespesa += receivableDespesa(c)
    s.aReceberExcedente += receivableExcedente(c)
    if (receivableGps(c) > 0.005) s.gpsClientes += 1
    if (receivableDespesa(c) > 0.005) s.despesasClientes += 1
    const atr = overdueInstallments(c, today)
    if (atr.length) {
      s.atrasados += 1
      s.atrasadoValor += atr.reduce((x, i) => x + countableBalance(visibleInstallments(c), i), 0)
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
  s.recebido = s.recebidoHonor + s.recebidoGps + s.recebidoDespesa + s.recebidoExcedente
  s.aReceber = s.aReceberHonor + s.aReceberGps + s.aReceberDespesa + s.aReceberExcedente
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
  const path = installmentPathLabel(i)
  const childSuffix = isResidualChildInstallment(i) ? ` · parcela ${path}` : ''
  if (installmentKind(i) === 'despesa') {
    const tipo = i.expense_type
      ? ({ gps: 'GPS', autenticacao: 'autenticação', xerox: 'xerox',
           deslocamento: 'deslocamento', combustivel: 'combustível',
           outra: 'outra despesa' } as Record<string, string>)[norm(i.expense_type)]
      : null
    return `Reembolso de despesa${tipo ? ` · ${tipo}` : ' financiada'}${
      i.expense_description ? ` — ${i.expense_description}` : ''}${childSuffix}`
  }
  if (installmentKind(i) === 'gps') {
    return `Reembolso GPS${i.gps_competence ? ` · competência ${i.gps_competence}` : ''}${childSuffix}`
  }
  if (installmentKind(i) === 'excedente') return 'Excedente (sem comissão)'
  if (isResidualChildInstallment(i)) return `Parcela ${path} — honorários`
  const total = honorInstallments(c).filter((x) => !isResidualChildInstallment(x)).length
  return `Parcela ${path}${total ? ` de ${total}` : ''} — honorários`
}
