import { describe, expect, it } from 'vitest'
import { buildGpsPaymentPayload } from '../lib/gps-payment'

describe('buildGpsPaymentPayload (Fase 2 item 0.1)', () => {
  it('grava gps_paid_value sem tocar no previsto gps_value', () => {
    const result = buildGpsPaymentPayload({ paymentValue: 150.5, paymentDate: '2026-12-16' })
    expect(result).toEqual({
      ok: true,
      payload: { gpsPaid: true, gps_payment_date: '2026-12-16', gps_paid_value: 150.5 },
    })
    if (result.ok) expect(result.payload).not.toHaveProperty('gps_value')
  })

  it('recusa valor zero, negativo e inválido', () => {
    for (const paymentValue of [0, -10, Number.NaN]) {
      const result = buildGpsPaymentPayload({ paymentValue, paymentDate: '2026-12-16' })
      expect(result.ok).toBe(false)
    }
  })

  it('recusa data vazia ou inválida', () => {
    for (const paymentDate of ['', '16/12/2026', '2026-13-40']) {
      const result = buildGpsPaymentPayload({ paymentValue: 100, paymentDate })
      expect(result.ok).toBe(false)
    }
  })
})
