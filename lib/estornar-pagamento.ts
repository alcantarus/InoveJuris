// Fase 2 item 2.2 — estorno de pagamento específico, sem duplicidade.
// O dinheiro volta obrigatoriamente para a conta do recebimento original
// (decisão de Al): a tela não oferece conta de destino livre. A chave de
// idempotência nasce ao abrir o modal e acompanha a operação; repetir o
// envio devolve o mesmo resultado do banco, sem estornar de novo.

export interface EstornarPagamentoInput {
  paymentId: number | string
  reason: string
  collapse: boolean
  userId?: string | number | null
  idempotencyKey: string
  environment: string
  organizationId: string
}

export function buildEstornarPagamentoArgs(input: EstornarPagamentoInput) {
  // payments.id é uuid no banco real: vai como texto, nunca Number()
  // (Number(uuid) vira NaN e o RPC recebia null/valor inválido).
  const paymentId = String(input.paymentId ?? '').trim()
  if (!paymentId) {
    throw new Error('Pagamento inválido para o estorno. Nada foi gravado.')
  }
  const userIdNumber =
    input.userId != null && input.userId !== '' ? Number(input.userId) : NaN
  return {
    p_payment_id: paymentId,
    p_reason: input.reason.trim(),
    p_collapse: Boolean(input.collapse),
    p_user_id: Number.isFinite(userIdNumber) ? userIdNumber : null,
    p_idempotency_key: input.idempotencyKey,
    p_environment: input.environment,
    p_organization_id: input.organizationId,
  }
}

export interface EstornarPagamentoResult {
  reversalPaymentId: string | null
  transactionId: number | null
  installmentId: number | null
  accountId: number | null
  amount: number
  excessAmount: number
  collapsedCount: number
  newReceived: number | null
  newReceivable: number | null
  newStatus: string | null
  replayed: boolean
}

export function parseEstornarPagamentoResult(
  data: any
): { ok: true; result: EstornarPagamentoResult } | { ok: false; error: string } {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Resposta inesperada do banco ao estornar. Nada foi confirmado.' }
  }
  if (data.success === false) {
    return { ok: false, error: String(data.error || 'Estorno recusado pelo banco.') }
  }
  return {
    ok: true,
    result: {
      reversalPaymentId:
        data.reversal_payment_id != null ? String(data.reversal_payment_id) : null,
      transactionId: data.transaction_id ?? null,
      installmentId: data.installment_id ?? null,
      accountId: data.account_id ?? null,
      amount: Number(data.amount || 0),
      excessAmount: Number(data.excess_amount || 0),
      collapsedCount: Number(data.collapsed_count || 0),
      newReceived: data.new_received != null ? Number(data.new_received) : null,
      newReceivable: data.new_receivable != null ? Number(data.new_receivable) : null,
      newStatus: data.new_status ?? null,
      replayed: Boolean(data.replayed),
    },
  }
}

/**
 * Pagamentos que ainda podem ser estornados: só recebimentos (type
 * 'payment' ou legado sem type) que nenhuma reversão já desfez.
 */
export function selectablePaymentsForReversal(payments: any[]): any[] {
  // ids de payments são uuid: comparação por texto (Number(uuid) vira NaN).
  const reversedIds = new Set(
    (payments || [])
      .filter((p) => String(p?.type || '').toLowerCase() === 'reversal' && p?.reverses_payment_id != null)
      .map((p) => String(p.reverses_payment_id))
  )
  return (payments || []).filter((p) => {
    const type = String(p?.type || 'payment').toLowerCase()
    return type === 'payment' && Number(p?.amount || 0) > 0 && !reversedIds.has(String(p.id))
  })
}

/** Mensagem honesta quando a função nova ainda não foi aplicada no banco. */
export const ESTORNAR_V2_MISSING_MESSAGE =
  'Estorno protegido ainda não aplicado no banco (Fase 2 Lote 2B). Rode o SQL do lote e tente de novo — nada foi gravado.'
