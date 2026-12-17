// Estorno de pagamento no modelo residual restaurado (árvore
// 1 → 1.1 → 1.1.1, decisão de Al em 17/12/2026): colapso nível a
// nível. Estornar o pagamento da 1.1 reabsorve a 1.1.1 e a 1.1 volta
// a dever o valor cheio dela; descendente com pagamento barra o
// estorno (estorne o nível de baixo primeiro). O dinheiro volta
// obrigatoriamente para a conta do recebimento original: a tela não
// oferece conta de destino livre. A chave de idempotência nasce ao
// abrir o modal e acompanha a operação; repetir o envio devolve o
// mesmo resultado do banco, sem estornar de novo. p_collapse vai
// sempre true: estornar é desfazer o desdobramento daquele nível.

import {
  parseBalanceAfter, parseParcelaTotals, parseStatusAfter,
  type ParcelaTotals,
} from './receber-parcela'

export type { ParcelaTotals }

export interface EstornarPagamentoInput {
  paymentId: number | string
  reason: string
  /** Aceito por compatibilidade e ignorado: colapso é sempre nível a nível. */
  collapse?: boolean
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
    // Modelo residual: estorno sempre colapsa o nível (reabsorve a
    // folha sem pagamento). Nó sem descendente ignora o colapso.
    p_collapse: true,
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
  /** Quantas residuais foram reabsorvidas no colapso deste nível. */
  collapsedCount: number
  /** Ids das parcelas reabsorvidas no colapso. */
  reabsorbedInstallmentIds: number[]
  newReceived: number | null
  newReceivable: number | null
  newStatus: string | null
  /** Saldo do nó após o estorno (volta a dever o valor cheio dele). */
  balanceAfter: number | null
  statusAfter: string | null
  totals: ParcelaTotals | null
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
      reabsorbedInstallmentIds: Array.isArray(data.reabsorbed_installment_ids)
        ? data.reabsorbed_installment_ids.map((v: any) => Number(v))
        : [],
      newReceived: data.new_received != null ? Number(data.new_received) : null,
      newReceivable: data.new_receivable != null ? Number(data.new_receivable) : null,
      newStatus: parseStatusAfter(data),
      balanceAfter: parseBalanceAfter(data),
      statusAfter: parseStatusAfter(data),
      totals: parseParcelaTotals(data),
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
  'Estorno protegido ainda não aplicado no banco. Rode o SQL da restauração do modelo residual e tente de novo — nada foi gravado.'
