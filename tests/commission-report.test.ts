import { describe, expect, it } from 'vitest'
import { commissionReportStatus } from '../lib/commission-report'

describe('commissionReportStatus (Fase 2 item 0.3)', () => {
  it('commissionPaid verdadeiro mostra Quitado', () => {
    expect(commissionReportStatus({ commissionPaid: true, status: 'Aberto' })).toBe('Quitado')
  })

  it('sem pagamento mantém o status do contrato, com Aberto como reserva', () => {
    expect(commissionReportStatus({ commissionPaid: false, status: 'Parcial' })).toBe('Parcial')
    expect(commissionReportStatus({ commissionPaid: null, status: null })).toBe('Aberto')
    expect(commissionReportStatus({})).toBe('Aberto')
  })
})
