import { describe, expect, it } from 'vitest'
import {
  buildHonorSchedule, canProrrogarInstallment, canReceiveInstallment,
  cancelBlockReason, commissionGenerated, commissionTotal, countableBalance,
  installmentLabel, isDesdobrada, isResidualChildInstallment, matchesFilter,
  matchesSearch, nextInstallment, paginate, receivableGps, receivableHonor,
  receivableTotal, receivedExcedente, receivedGps, receivedHonor, receivedTotal,
  reversalMode, situacao, sortContracts, sortInstallmentTree,
  summarizeContracts, treeLeafFor, visibleInstallments, type ContractRow,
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

  it('contrato 144 saneado: árvore 1 -> 1.1 -> 1.1.1, saldo só na folha', () => {
    // 281 parcela 1 Quitado pago 500 desdobrada; 286 1.1 Quitado pago
    // 500 desdobrada; 287 1.1.1 Aberto 2.000 folha; 282 GPS quitada.
    const p1 = {
      id: 281, contract_id: 144, installmentNumber: 1, amount: 3000, amountPaid: 500,
      dueDate: '2027-01-16', status: 'Quitado', kind: 'honorarios',
      parent_installment_id: null, installment_path: '1',
    }
    const p11 = {
      id: 286, contract_id: 144, installmentNumber: 3, amount: 2500, amountPaid: 500,
      dueDate: '2027-01-16', status: 'Quitado', kind: 'honorarios',
      parent_installment_id: 281, installment_path: '1.1',
    }
    const folha = {
      id: 287, contract_id: 144, installmentNumber: 4, amount: 2000, amountPaid: 0,
      dueDate: '2027-01-16', status: 'Aberto', kind: 'honorarios',
      parent_installment_id: 286, installment_path: '1.1.1',
    }
    const gpsQuitada = {
      id: 282, contract_id: 144, installmentNumber: 2, amount: 178.31, amountPaid: 178.31,
      dueDate: '2026-12-10', status: 'Quitado', kind: 'gps_reembolso',
      parent_installment_id: null, installment_path: '2',
    }
    const c = base({
      id: 144, contractValue: 3000,
      installments: [folha, gpsQuitada, p1, p11],
    })
    const all = visibleInstallments(c)
    expect(sortInstallmentTree(all).map((i) => i.id)).toEqual([281, 286, 287, 282])
    expect(isResidualChildInstallment(p11)).toBe(true)
    expect(isDesdobrada(all, p1)).toBe(true)
    expect(isDesdobrada(all, p11)).toBe(true)
    expect(isDesdobrada(all, folha)).toBe(false)
    expect(treeLeafFor(all, p1).id).toBe(287)
    // Saldo só na folha; mães quitadas desdobradas contam zero.
    expect(countableBalance(all, p1)).toBe(0)
    expect(countableBalance(all, p11)).toBe(0)
    expect(countableBalance(all, folha)).toBe(2000)
    expect(receivedHonor(c)).toBe(1000)
    expect(receivedGps(c)).toBe(178.31)
    expect(receivedTotal(c)).toBe(1178.31)
    expect(receivableHonor(c)).toBe(2000)
    expect(receivableTotal(c)).toBe(2000)
    expect(nextInstallment(c)?.id).toBe(287)
    expect(situacao(c, today)).toBe('ativo')
    expect(installmentLabel(c, folha)).toBe('Parcela 1.1.1 — honorários')
    // Receber/prorrogar só na folha.
    expect(canReceiveInstallment(all, p1)).toBe(false)
    expect(canProrrogarInstallment(all, p11)).toBe(false)
    expect(canReceiveInstallment(all, folha)).toBe(true)
    expect(canProrrogarInstallment(all, folha)).toBe(true)
    // Estorno nível a nível: 1.1 desfaz (folha sem pago); 1 bloqueado
    // até desfazer 1.1; GPS estorna comum.
    expect(reversalMode(all, p11)).toBe('desfazer')
    expect(reversalMode(all, p1)).toBe('bloqueado')
    expect(reversalMode(all, gpsQuitada)).toBe('estornar')
    expect(reversalMode(all, folha)).toBeNull()
  })

  it('contrato 144 pré-saneamento: irmãs 1.1/1.2 não duplicam o saldo', () => {
    const mae = {
      id: 281, contract_id: 144, installmentNumber: 1, amount: 3000, amountPaid: 1000,
      dueDate: '2027-01-16', status: 'Parcial', kind: 'honorarios',
      parent_installment_id: null, installment_path: '1',
    }
    const irmaAntiga = {
      id: 286, contract_id: 144, installmentNumber: 3, amount: 2500, amountPaid: 0,
      dueDate: '2027-01-16', status: 'Aberto', kind: 'honorarios',
      parent_installment_id: 281, installment_path: '1.1',
    }
    const folha = {
      id: 287, contract_id: 144, installmentNumber: 4, amount: 2000, amountPaid: 0,
      dueDate: '2027-01-16', status: 'Aberto', kind: 'honorarios',
      parent_installment_id: 281, installment_path: '1.2',
    }
    const gpsQuitada = {
      id: 282, contract_id: 144, installmentNumber: 2, amount: 178.31, amountPaid: 178.31,
      dueDate: '2026-12-10', status: 'Quitado', kind: 'gps_reembolso',
      parent_installment_id: null, installment_path: '2',
    }
    const c = base({ id: 144, contractValue: 3000, installments: [mae, irmaAntiga, folha, gpsQuitada] })
    const all = visibleInstallments(c)
    // Histórico inteiro visível, saldo uma vez só (na folha mais recente).
    expect(all.map((i) => i.id).sort()).toEqual([281, 282, 286, 287])
    expect(countableBalance(all, mae)).toBe(0)
    expect(countableBalance(all, irmaAntiga)).toBe(0)
    expect(countableBalance(all, folha)).toBe(2000)
    expect(receivableTotal(c)).toBe(2000)
    expect(receivedTotal(c)).toBe(1178.31)
    expect(canReceiveInstallment(all, mae)).toBe(false)
    expect(canReceiveInstallment(all, irmaAntiga)).toBe(false)
    expect(canReceiveInstallment(all, folha)).toBe(true)
    expect(treeLeafFor(all, mae).id).toBe(287)
  })

  it('reabsorvida/cancelada fora; excedente fica e não é nó da árvore', () => {
    const c = base({
      contractValue: 1000,
      installments: [
        { id: 1, installmentNumber: 1, amount: 1000, amountPaid: 1000, dueDate: '2026-12-01', status: 'Quitada', kind: 'honorarios', installment_path: '1' },
        { id: 3, installmentNumber: 3, amount: 500, amountPaid: 0, dueDate: '2027-01-01', status: 'Reabsorvida', kind: 'honorarios', parent_installment_id: 1 },
        { id: 4, installmentNumber: 4, amount: 500, amountPaid: 0, dueDate: '2027-01-01', status: 'Cancelada', kind: 'honorarios' },
        { id: 5, installmentNumber: 5, amount: 500, amountPaid: 0, dueDate: '2027-01-01', status: 'Cancelado', kind: 'honorarios' },
        { id: 6, installmentNumber: 6, amount: 50, amountPaid: 50, dueDate: '2026-12-01', status: 'Quitada', kind: 'excedente', is_excess: true, parent_installment_id: 1, installment_path: '1.2' },
      ],
    })
    expect(visibleInstallments(c).map((i) => i.id)).toEqual([1, 6])
    expect(receivedExcedente(c)).toBe(50)
    expect(receivedTotal(c)).toBe(1050)
    expect(receivableTotal(c)).toBe(0)
    expect(situacao(c, today)).toBe('quitado')
  })
})
