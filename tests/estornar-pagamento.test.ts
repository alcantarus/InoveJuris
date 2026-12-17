import { describe, expect, it } from 'vitest'
import {
  buildEstornarPagamentoArgs,
  parseEstornarPagamentoResult,
  selectablePaymentsForReversal,
} from '@/lib/estornar-pagamento'

const PAY_UUID = 'b5fe54c8-ab91-4284-b05f-10da225f22fe'
const REVERSAL_UUID = 'beb963d6-410f-4e62-9fa1-ba3cbcf0bd2c'

describe('estornar pagamento v2 (Fase 2 item 2.2)', () => {
  it('monta argumentos sem conta de destino: volta para a conta original', () => {
    const args = buildEstornarPagamentoArgs({
      paymentId: PAY_UUID, reason: '  Pagamento devolvido  ', collapse: false,
      userId: '5', idempotencyKey: 'chave-1',
      environment: 'test', organizationId: 'org-1',
    })
    expect(args.p_payment_id).toBe(PAY_UUID)
    expect(args.p_reason).toBe('Pagamento devolvido')
    expect(args.p_user_id).toBe(5)
    expect(args.p_idempotency_key).toBe('chave-1')
    expect(args.p_environment).toBe('test')
    expect(args.p_organization_id).toBe('org-1')
    expect(args).not.toHaveProperty('p_account_id')
  })

  it('userId de sessão em UUID vira null e paymentId vazio é recusado', () => {
    const args = buildEstornarPagamentoArgs({
      paymentId: PAY_UUID, reason: 'Devolvido', collapse: true,
      userId: 'e4b6da76-b464-47fb-b8fa-a66589fc2539',
      idempotencyKey: 'chave-2', environment: 'test', organizationId: 'org-1',
    })
    expect(args.p_user_id).toBeNull()
    expect(JSON.stringify(args)).not.toContain('NaN')
    expect(() => buildEstornarPagamentoArgs({
      paymentId: '', reason: 'x', collapse: false,
      idempotencyKey: 'chave-3', environment: 'test', organizationId: 'org-1',
    })).toThrow('Pagamento inválido')
  })

  it('só oferece pagamento ainda não estornado (ids uuid)', () => {
    const rows = [
      { id: 'pay-1', type: 'payment', amount: 1000 },
      { id: 'pay-2', type: 'payment', amount: 500 },
      { id: 'rev-3', type: 'reversal', amount: 500, reverses_payment_id: 'pay-2' },
      { id: 'pay-4', type: null, amount: 200 },
    ]
    expect(selectablePaymentsForReversal(rows).map((p) => p.id)).toEqual(['pay-1', 'pay-4'])
  })

  it('interpreta resultado com conta original, excedente e replay', () => {
    const parsed = parseEstornarPagamentoResult({
      success: true, reversal_payment_id: REVERSAL_UUID, transaction_id: 8,
      installment_id: 7, account_id: 3, amount: 1200, excess_amount: 200,
      collapsed_count: 0, new_received: 0, new_receivable: 1000,
      new_status: 'Estornado', replayed: true,
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.result.reversalPaymentId).toBe(REVERSAL_UUID)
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
