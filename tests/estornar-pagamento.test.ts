import { describe, expect, it } from 'vitest'
import {
  buildEstornarPagamentoArgs,
  parseEstornarPagamentoResult,
  selectablePaymentsForReversal,
} from '@/lib/estornar-pagamento'

describe('estornar pagamento v2 (Fase 2 item 2.2)', () => {
  it('monta argumentos sem conta de destino: volta para a conta original', () => {
    const args = buildEstornarPagamentoArgs({
      paymentId: '42', reason: '  Pagamento devolvido  ', collapse: false,
      userId: '5', idempotencyKey: 'chave-1',
      environment: 'test', organizationId: 'org-1',
    })
    expect(args.p_payment_id).toBe(42)
    expect(args.p_reason).toBe('Pagamento devolvido')
    expect(args.p_idempotency_key).toBe('chave-1')
    expect(args.p_environment).toBe('test')
    expect(args.p_organization_id).toBe('org-1')
    expect(args).not.toHaveProperty('p_account_id')
  })

  it('só oferece pagamento ainda não estornado', () => {
    const rows = [
      { id: 1, type: 'payment', amount: 1000 },
      { id: 2, type: 'payment', amount: 500 },
      { id: 3, type: 'reversal', amount: 500, reverses_payment_id: 2 },
      { id: 4, type: null, amount: 200 },
    ]
    expect(selectablePaymentsForReversal(rows).map((p) => p.id)).toEqual([1, 4])
  })

  it('interpreta resultado com conta original, excedente e replay', () => {
    const parsed = parseEstornarPagamentoResult({
      success: true, reversal_payment_id: 9, transaction_id: 8,
      installment_id: 7, account_id: 3, amount: 1200, excess_amount: 200,
      collapsed_count: 0, new_received: 0, new_receivable: 1000,
      new_status: 'Estornado', replayed: true,
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.result.accountId).toBe(3)
      expect(parsed.result.excessAmount).toBe(200)
      expect(parsed.result.replayed).toBe(true)
    }
  })

  it('recusa do banco vira erro legível, nunca sucesso fingido', () => {
    expect(parseEstornarPagamentoResult({ success: false, error: 'Pagamento já estornado.' }))
      .toEqual({ ok: false, error: 'Pagamento já estornado.' })
    expect(parseEstornarPagamentoResult(null).ok).toBe(false)
  })
})
