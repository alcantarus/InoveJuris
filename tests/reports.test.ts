import { describe, expect, it } from 'vitest'
import { parseReportPage } from '@/lib/reports'

describe('relatórios agregados (Fase 2 item 3.2)', () => {
  it('total e linhas da mesma fonte, com totais numéricos', () => {
    const page = parseReportPage({
      success: true, total_count: 1500,
      totals: { total_amount: '12345.67', total_pendente: 900 },
      rows: [{ id: 1 }, { id: 2 }],
    })
    expect(page?.totalCount).toBe(1500)
    expect(page?.rows).toHaveLength(2)
    expect(page?.totals.total_amount).toBeCloseTo(12345.67)
    expect(page?.totals.total_pendente).toBe(900)
  })

  it('recusa ou resposta inesperada vira null, nunca total inventado', () => {
    expect(parseReportPage(null)).toBeNull()
    expect(parseReportPage({ success: false, error: 'sem permissão' })).toBeNull()
  })
})
