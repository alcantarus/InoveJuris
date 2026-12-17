import { describe, expect, it } from 'vitest'
import {
  buildReceberParcelaArgs,
  newIdempotencyKey,
  parseReceberParcelaResult,
} from '@/lib/receber-parcela'

describe('receber parcela v2 (Fase 2 item 2.1)', () => {
  it('monta argumentos com chave de idempotência e escopo explícito', () => {
    const args = buildReceberParcelaArgs({
      installmentId: '7', amount: 1200, date: '2026-12-16', description: 'PIX',
      accountId: '2', categoryId: '3', paymentMethod: 'PIX', userId: '5',
      idempotencyKey: 'chave-1', environment: 'test', organizationId: 'org-1',
    })
    expect(args.p_installment_id).toBe(7)
    expect(args.p_account_id).toBe(2)
    expect(args.p_category_id).toBe(3)
    expect(args.p_idempotency_key).toBe('chave-1')
    expect(args.p_environment).toBe('test')
    expect(args.p_organization_id).toBe('org-1')
  })

  it('userId de sessão em UUID não cai em p_user_id bigint (22P02)', () => {
    const args = buildReceberParcelaArgs({
      installmentId: 7, amount: 100, date: '2026-12-16',
      accountId: '2', categoryId: '3', paymentMethod: 'PIX',
      userId: 'e4b6da76-b464-47fb-b8fa-a66589fc2539',
      idempotencyKey: '07f58f38-45e8-42b7-8834-2c25f3187bf8',
      environment: 'production', organizationId: 'org-1',
    })
    expect(args.p_user_id).toBeNull()
    expect(args.p_account_id).toBe(2)
    expect(args.p_idempotency_key).toBe('07f58f38-45e8-42b7-8834-2c25f3187bf8')
    expect(JSON.stringify(args)).not.toContain('NaN')
  })

  it('id não numérico de conta/categoria/parcela é recusado com erro legível', () => {
    expect(() => buildReceberParcelaArgs({
      installmentId: 7, amount: 100, date: '2026-12-16',
      accountId: 'uuid-qualquer', categoryId: '3', paymentMethod: 'PIX',
      idempotencyKey: 'chave-3', environment: 'test', organizationId: 'org-1',
    })).toThrow('Conta inválido')
  })

  it('chaves geradas são únicas por operação', () => {
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey())
  })

  it('interpreta excedente e replay do banco', () => {
    const parsed = parseReceberParcelaResult({
      success: true, payment_id: 'c26bf805-8d08-403d-a0da-36011166c9c3', transaction_id: 20,
      child_installment_id: null, excess_installment_id: 30,
      excess_amount: 200, applied_amount: 1000, replayed: true,
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.result.excessInstallmentId).toBe(30)
      expect(parsed.result.excessAmount).toBe(200)
      expect(parsed.result.replayed).toBe(true)
    }
  })

  it('recusa do banco vira erro legível, nunca sucesso fingido', () => {
    const parsed = parseReceberParcelaResult({ success: false, error: 'Parcela cancelada.' })
    expect(parsed).toEqual({ ok: false, error: 'Parcela cancelada.' })
    expect(parseReceberParcelaResult(null).ok).toBe(false)
  })
})
