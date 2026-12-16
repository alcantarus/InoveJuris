// Fase 2 item 2.1 — recebimento de parcela sem duplicidade.
// A chave de idempotência nasce ao abrir o modal / montar a fila do lote e
// acompanha a operação: repetir o envio devolve o mesmo resultado do banco,
// sem gravar de novo. Excedente acima do saldo vira parcela automática já
// quitada vinculada ao pagamento (decisão de Al), fora de comissão e de
// previstas — nunca crédito solto.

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
  return {
    p_installment_id: Number(input.installmentId),
    p_amount_paid: Number(input.amount),
    p_date: input.date,
    p_description: input.description || '',
    p_account_id: Number(input.accountId),
    p_category_id: Number(input.categoryId),
    p_payment_method: input.paymentMethod,
    p_user_id: input.userId != null ? Number(input.userId) : null,
    p_interest: 0,
    p_fine: 0,
    p_idempotency_key: input.idempotencyKey,
    p_environment: input.environment,
    p_organization_id: input.organizationId,
  }
}

export interface ReceberParcelaResult {
  paymentId: number | null
  transactionId: number | null
  childInstallmentId: number | null
  excessInstallmentId: number | null
  excessAmount: number
  appliedAmount: number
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
      paymentId: data.payment_id ?? null,
      transactionId: data.transaction_id ?? null,
      childInstallmentId: data.child_installment_id ?? null,
      excessInstallmentId: data.excess_installment_id ?? null,
      excessAmount: Number(data.excess_amount || 0),
      appliedAmount: Number(data.applied_amount || 0),
      replayed: Boolean(data.replayed),
    },
  }
}

/** Mensagem honesta quando a função nova ainda não foi aplicada no banco. */
export const RECEBER_V2_MISSING_MESSAGE =
  'Recebimento protegido ainda não aplicado no banco (Fase 2 Lote 2). Rode o SQL do lote e tente de novo — nada foi gravado.'
