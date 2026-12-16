// Item 0.1 da Fase 2: registrar pagamento de GPS grava o valor PAGO em
// gps_paid_value, sem sobrescrever gps_value (valor previsto).

export interface GpsPaymentInput {
  paymentValue: number
  paymentDate: string
}

export type GpsPaymentValidation =
  | { ok: true; payload: { gpsPaid: true; gps_payment_date: string; gps_paid_value: number } }
  | { ok: false; error: string }

export function buildGpsPaymentPayload(input: GpsPaymentInput): GpsPaymentValidation {
  const value = Number(input.paymentValue)
  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false, error: 'Informe um valor de pagamento maior que zero.' }
  }
  const date = (input.paymentDate ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00`))) {
    return { ok: false, error: 'Informe a data do pagamento.' }
  }
  return {
    ok: true,
    payload: { gpsPaid: true, gps_payment_date: date, gps_paid_value: value },
  }
}
