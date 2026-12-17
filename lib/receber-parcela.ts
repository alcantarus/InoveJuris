// Recebimento de parcela no modelo residual restaurado (árvore
// 1 → 1.1 → 1.1.1, decisão de Al em 17/12/2026): só a folha ativa
// recebe e carrega saldo. Parcial fecha o nó Quitado com o pagamento
// dele e nasce a filha residual com o saldo (child_installment_id /
// child_installment_path); mãe já desdobrada é recusada pelo banco
// apontando a folha — nunca nasce irmã 1.2 pelo mesmo saldo.
// A chave de idempotência nasce ao abrir o modal / montar a fila do
// lote e acompanha a operação: repetir o envio devolve o mesmo
// resultado do banco, sem gravar de novo. Excedente acima do saldo
// da folha vira parcela automática já quitada vinculada ao
// pagamento, fora da árvore, de comissão e dos totais principais.

export interface ReceberParcelaInput {
  installmentId: number | string
  amount: number
  date: string
  description?: string
  accountId: number | string
  categoryId: number | string
  paymentMethod: string
  userId?: string | number | null
  idempotencyKey: string
  environment: string
  organizationId: string
}

export function newIdempotencyKey(): string {
  const c: any = (globalThis as any).crypto
  if (c?.randomUUID) return c.randomUUID()
  return `rec-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}

export function buildReceberParcelaArgs(input: ReceberParcelaInput) {
  // bank_accounts.id e financial_categories.id são bigint no banco real
  // (confirmado no SQL corretivo que abortou). O UUID do erro 22P02 vinha
  // de outro parâmetro bigint: p_user_id recebia o id de sessão (UUID,
  // muda a cada sessão) sem conversão. Agora todo id bigint é convertido
  // e validado aqui; userId não numérico vira null, nunca UUID cru.
  const idBigint = (valor: number | string, rotulo: string): number => {
    const n = Number(valor)
    if (!Number.isInteger(n) || n <= 0) {
      throw new Error(`${rotulo} inválido para o recebimento. Nada foi gravado.`)
    }
    return n
  }
  const userIdNumber = input.userId != null ? Number(input.userId) : NaN
  return {
    p_installment_id: idBigint(input.installmentId, 'Parcela'),
    p_amount_paid: Number(input.amount),
    p_date: input.date,
    p_description: input.description || '',
    p_account_id: idBigint(input.accountId, 'Conta'),
    p_category_id: idBigint(input.categoryId, 'Categoria'),
    p_payment_method: input.paymentMethod,
    p_user_id: Number.isFinite(userIdNumber) ? userIdNumber : null,
    p_interest: 0,
    p_fine: 0,
    p_idempotency_key: input.idempotencyKey,
    p_environment: input.environment,
    p_organization_id: input.organizationId,
  }
}

/** Totais do contrato por tipo, quando o banco os devolve no resultado. */
export interface ParcelaTotals {
  honorarios: number | null
  gps: number | null
  despesas: number | null
  excedente: number | null
  recebido: number | null
  aReceber: number | null
}

const numOrNull = (v: any): number | null =>
  v != null && Number.isFinite(Number(v)) ? Number(v) : null

/** Aceita totais aninhados (totals/totais) ou planos, em pt/en. */
export function parseParcelaTotals(data: any): ParcelaTotals | null {
  if (!data || typeof data !== 'object') return null
  const t = data.totals || data.totais || data
  const totals: ParcelaTotals = {
    honorarios: numOrNull(t.honorarios ?? t.honor ?? t.received_honor ?? t.recebido_honorarios),
    gps: numOrNull(t.gps ?? t.received_gps ?? t.recebido_gps),
    despesas: numOrNull(t.despesas ?? t.despesa ?? t.received_despesa ?? t.recebido_despesas),
    excedente: numOrNull(t.excedente ?? t.excess ?? t.received_excedente ?? t.recebido_excedente),
    recebido: numOrNull(t.recebido ?? t.received ?? t.received_total ?? t.total_recebido ?? t.new_received),
    aReceber: numOrNull(t.a_receber ?? t.receivable ?? t.receivable_total ?? t.total_a_receber ?? t.new_receivable),
  }
  return Object.values(totals).some((v) => v != null) ? totals : null
}

/** Saldo da parcela após a operação, nos nomes que o banco pode usar. */
export function parseBalanceAfter(data: any): number | null {
  if (!data || typeof data !== 'object') return null
  return numOrNull(
    data.new_balance ?? data.balance_after ?? data.saldo_apos ??
    data.installment_balance ?? data.balance ?? data.saldo,
  )
}

/** Status do nó após a operação (ex.: Quitado ao fechar o parcial). */
export function parseStatusAfter(data: any): string | null {
  if (!data || typeof data !== 'object') return null
  const v = data.installment_status ?? data.status_after ??
    data.novo_status ?? data.new_status ?? data.status
  return v != null && String(v).trim() !== '' ? String(v) : null
}

export interface ReceberParcelaResult {
  paymentId: string | null
  transactionId: number | null
  installmentId: number | null
  /** Filha residual (folha nova) quando o recebimento foi parcial. */
  childInstallmentId: number | null
  /** Caminho da folha nova na árvore (ex.: '1.1', '1.1.1'). */
  childInstallmentPath: string | null
  /** Folha ativa após a operação: a filha nova ou o próprio nó. */
  leafInstallmentId: number | null
  excessInstallmentId: number | null
  excessAmount: number
  appliedAmount: number
  /** Saldo restante, que vive na folha (filha nova ou o próprio nó). */
  balanceAfter: number | null
  /** Status do nó recebido após a operação (Quitado ao fechar). */
  statusAfter: string | null
  totals: ParcelaTotals | null
  replayed: boolean
}

export function parseReceberParcelaResult(
  data: any
): { ok: true; result: ReceberParcelaResult } | { ok: false; error: string } {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Resposta inesperada do banco ao receber a parcela. Nada foi confirmado.' }
  }
  if (data.success === false) {
    return { ok: false, error: String(data.error || 'Recebimento recusado pelo banco.') }
  }
  return {
    ok: true,
    result: {
      paymentId: data.payment_id != null ? String(data.payment_id) : null,
      transactionId: data.transaction_id ?? null,
      installmentId: data.installment_id ?? null,
      childInstallmentId: data.child_installment_id ?? null,
      childInstallmentPath:
        data.child_installment_path != null
          ? String(data.child_installment_path) : null,
      leafInstallmentId:
        data.leaf_installment_id ?? data.child_installment_id ??
        data.installment_id ?? null,
      excessInstallmentId: data.excess_installment_id ?? null,
      excessAmount: Number(data.excess_amount || 0),
      appliedAmount: Number(data.applied_amount || 0),
      balanceAfter: parseBalanceAfter(data),
      statusAfter: parseStatusAfter(data),
      totals: parseParcelaTotals(data),
      replayed: Boolean(data.replayed),
    },
  }
}

/** Mensagem honesta quando a função nova ainda não foi aplicada no banco. */
export const RECEBER_V2_MISSING_MESSAGE =
  'Recebimento protegido ainda não aplicado no banco. Rode o SQL da restauração do modelo residual e tente de novo — nada foi gravado.'
