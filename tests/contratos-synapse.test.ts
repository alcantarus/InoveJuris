import { describe, expect, it } from 'vitest'
import {
  buildHonorSchedule, cancelBlockReason, commissionGenerated, commissionTotal,
  matchesFilter, matchesSearch, paginate, receivableGps, situacao,
  sortContracts, summarizeContracts, type ContractRow,
} from '@/lib/contratos-synapse'

const today = '2026-12-16'
const base = (p: Partial<ContractRow>): ContractRow => ({
  id: 1, status: 'Aberto', contractValue: 12000, contractSigned: true,
  proxySigned: true, clients: { name: 'Maria Silva' }, installments: [], ...p,
})
const honor = (amount: number, amountPaid: number, dueDate: string, n = 1) => ({
  id: n, installmentNumber: n, amount, amountPaid, dueDate,
  status: amountPaid >= amount ? 'Quitado' : 'Aberto', kind: 'honorarios',
})
const gps = (amount: number, amountPaid = 0, dueDate = '2027-01-20') => ({
  id: 99, installmentNumber: 90, amount, amountPaid, dueDate,
  status: amountPaid >= amount ? 'Quitado' : 'Aberto', kind: 'gps_reembolso',
  gps_competence: '01/2027',
})

describe('contratos-synapse', () => {
  it('situação: atraso, quitado, cancelado e aguardando benefício não atrasa', () => {
    expect(situacao(base({ installments: [honor(1000, 0, '2026-12-01')] }), today)).toBe('atrasado')
    expect(situacao(base({ status: 'Quitado', installments: [honor(1000, 1000, '2026-12-01')] }), today)).toBe('quitado')
    expect(situacao(base({ status: 'Cancelado' }), today)).toBe('cancelado')
    expect(situacao(base({
      installments: [{ ...gps(183.85, 0, '2026-12-01'), awaiting_benefit: true }],
    }), today)).toBe('ativo')
  })

  it('pró-bono coexiste com GPS sem honorários', () => {
    const c = base({ isProBono: true, contractValue: 0, installments: [gps(183.85)] })
    expect(matchesFilter(c, 'probono', today)).toBe(true)
    expect(matchesFilter(c, 'gps', today)).toBe(true)
    expect(receivableGps(c)).toBe(183.85)
    expect(buildHonorSchedule({ total: 0, count: 12, firstDue: '2027-01-16', proBono: true })).toEqual([])
  })

  it('comissão: base digitada abaixo do contrato, gerada rateada, GPS fora', () => {
    const c = base({
      indicator_id: 7, base_comissao: 9000, commissionPercent: 10,
      installments: [honor(6000, 6000, '2026-11-16', 1), honor(6000, 0, '2027-01-16', 2), gps(183.85, 183.85)],
    })
    expect(commissionTotal(c)).toBe(900)
    expect(commissionGenerated(c)).toBe(450)
    expect(commissionTotal({ ...c, commission_override_value: 700 })).toBe(700)
    expect(commissionGenerated({ ...c, installments: [gps(183.85, 183.85)] })).toBe(0)
  })

  it('cancelar barrado com pagamento ou GPS aberta; livre sem nada', () => {
    expect(cancelBlockReason(base({ installments: [gps(183.85)] }))).toContain('GPS adiantada')
    expect(cancelBlockReason(base({ installments: [honor(1000, 100, '2027-01-16')] }))).toContain('pagamentos')
    expect(cancelBlockReason(base({ installments: [honor(1000, 0, '2027-01-16')] }))).toBeNull()
  })

  it('resumo hero/alertas separa honorários e GPS', () => {
    const s = summarizeContracts([
      base({ id: 1, installments: [honor(1000, 0, '2026-12-01'), gps(200)], gps_guides: [{ status: 'a_pagar', amount: 183.85, due_date: '2026-12-10' }] }),
      base({ id: 2, contractSigned: false, installments: [honor(500, 500, '2026-11-20', 1), honor(500, 0, '2027-01-20', 2)] }),
      base({ id: 3, status: 'Cancelado', installments: [honor(999, 0, '2026-12-01')] }),
    ], today)
    expect(s.ativos).toBe(2)
    expect(s.atrasados).toBe(1)
    expect(s.atrasadoValor).toBe(1000)
    expect(s.gpsAberto).toBe(200)
    expect(s.guiasVencidas).toBe(1)
    expect(s.semAssinatura).toBe(1)
    expect(s.recebidoHonor).toBe(500)
  })

  it('busca por nome sem acento, NB e processo; ordenação e paginação', () => {
    const c = base({ inssNB: '123.456.789-0', processNumber: '0001234-56.2026.8.26.0100' })
    expect(matchesSearch(c, 'maria')).toBe(true)
    expect(matchesSearch(c, '456789')).toBe(true)
    expect(matchesSearch(c, '0001234')).toBe(true)
    expect(matchesSearch(c, 'joao')).toBe(false)
    const rows = [base({ id: 2, clients: { name: 'Zeca' } }), base({ id: 1, clients: { name: 'Ana' } })]
    expect(sortContracts(rows, 'cliente').map((r) => r.id)).toEqual([1, 2])
    expect(paginate([1, 2, 3, 4, 5], 9, 2)).toEqual({ page: 3, totalPages: 3, items: [5] })
  })

  it('cronograma fecha o total com resto na última', () => {
    const s = buildHonorSchedule({ total: 1000, count: 3, firstDue: '2027-01-16', proBono: false })
    expect(s.map((i) => i.amount)).toEqual([333.33, 333.33, 333.34])
    expect(s[2].dueDate).toBe('2027-03-16')
  })
})
