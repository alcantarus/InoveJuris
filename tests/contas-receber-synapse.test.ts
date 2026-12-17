import { describe, expect, it } from 'vitest'
import {
  buildContractStatement, collectionQueue, commissionPreview, countPaidInstallments,
  isDesdobrada, isOverdue, isVisibleReceivable, matchesFilter, receivableBalance,
  receivableKindLabel, receivableLabel, receivablesCsv, reversalMode,
  summarizeReceivables, visibleReceivables, whatsappReminderUrl,
  type ReceivableRow,
} from '@/lib/contas-receber-synapse'

const today = '2026-12-16'
const row = (p: Partial<ReceivableRow>): ReceivableRow => ({
  id: 1, amount: 1000, amountPaid: 0, status: 'Aberto', dueDate: today, ...p,
})

describe('contas-receber-synapse', () => {
  it('atrasada exclui prorrogada, quitada e contrato cancelado', () => {
    expect(isOverdue(row({ dueDate: '2026-12-01' }), today)).toBe(true)
    expect(isOverdue(row({ dueDate: '2026-12-01', status: 'Prorrogada' }), today)).toBe(false)
    expect(isOverdue(row({ dueDate: '2026-12-01', status: 'Quitado' }), today)).toBe(false)
    expect(isOverdue(row({ dueDate: '2026-12-01', contracts: { status: 'Cancelado' } }), today)).toBe(false)
  })

  it('filtros do mockup', () => {
    expect(matchesFilter(row({}), 'hoje', today)).toBe(true)
    expect(matchesFilter(row({ dueDate: '2026-12-20' }), 'semana', today)).toBe(true)
    expect(matchesFilter(row({ status: 'Parcial' }), 'parciais', today)).toBe(true)
    expect(matchesFilter(row({ status: 'Aberto', installment_path: '1.1.1', parent_installment_id: 9 }), 'parciais', today)).toBe(true)
    expect(matchesFilter(row({ status: 'Quitado' }), 'quitadas', today)).toBe(true)
    expect(matchesFilter(row({ status: 'Reabsorvida' }), 'todas', today)).toBe(false)
  })

  it('resumo hero e previstas por semana sem inventar número', () => {
    const s = summarizeReceivables([
      row({ id: 1, amount: 500 }),
      row({ id: 2, amount: 300, dueDate: '2026-12-10' }),
      row({ id: 3, amount: 200, dueDate: '2026-12-23' }),
      row({ id: 4, amount: 100, status: 'Quitado', dueDate: '2026-12-23' }),
    ], today)
    expect(s.hoje).toBe(500)
    expect(s.atrasadas).toBe(300)
    expect(s.maiorAtrasoDias).toBe(6)
    expect(s.previstas30d).toBe(200)
    expect(s.previstasSemanas[0]).toBe(200)
  })

  it('fila do dia: mais antiga primeiro', () => {
    const q = collectionQueue([
      row({ id: 1 }), row({ id: 2, dueDate: '2026-12-01' }), row({ id: 3, dueDate: '2026-12-20' }),
    ], today)
    expect(q.map((r) => r.id)).toEqual([2, 1])
  })

  it('comissão prévia nunca sobre o excedente', () => {
    const r = row({ amount: 1000, amountPaid: 250, contracts: { commissionPercent: 10, indicators: { name: 'Indicador' } } })
    expect(commissionPreview(r, 900)?.value).toBe(75)
    expect(commissionPreview(row({}), 100)).toBeNull()
  })

  it('whatsapp só com telefone válido e mensagem pronta', () => {
    const url = whatsappReminderUrl('(11) 98765-4321', 'Maria Silva', 'R$ 500,00', '16/12/2026')
    expect(url).toContain('https://wa.me/5511987654321?text=')
    expect(decodeURIComponent(url || '')).toContain('Maria')
    expect(whatsappReminderUrl('123', 'Maria', 'R$ 1', 'hoje')).toBeNull()
  })

  it('contrato 144 saneado: árvore visível, saldo/fila só na folha 1.1.1', () => {
    const p1 = row({
      id: 281, contract_id: 144, installmentNumber: 1, amount: 3000,
      amountPaid: 500, status: 'Quitado', kind: 'honorarios', dueDate: today,
      installment_path: '1',
    })
    const p11 = row({
      id: 286, contract_id: 144, installmentNumber: 3, amount: 2500,
      amountPaid: 500, status: 'Quitado', kind: 'honorarios', dueDate: today,
      parent_installment_id: 281, installment_path: '1.1',
    })
    const folha = row({
      id: 287, contract_id: 144, installmentNumber: 4, amount: 2000,
      status: 'Aberto', kind: 'honorarios', dueDate: today,
      parent_installment_id: 286, installment_path: '1.1.1',
    })
    const gpsQuitada = row({
      id: 282, contract_id: 144, installmentNumber: 2, amount: 178.31,
      amountPaid: 178.31, status: 'Quitado', kind: 'gps_reembolso',
      dueDate: '2026-12-10', installment_path: '2',
    })
    const rows = [p1, p11, folha, gpsQuitada]
    expect(visibleReceivables(rows).map((r) => r.id)).toEqual([281, 286, 287, 282])
    expect(receivableLabel(folha)).toBe('Parcela 1.1.1')
    expect(isDesdobrada(rows as any, p1 as any)).toBe(true)
    expect(receivableBalance(rows, p1)).toBe(0)
    expect(receivableBalance(rows, p11)).toBe(0)
    expect(receivableBalance(rows, folha)).toBe(2000)
    expect(matchesFilter(folha, 'hoje', today, rows)).toBe(true)
    expect(matchesFilter(p1, 'hoje', today, rows)).toBe(false)
    expect(matchesFilter(p11, 'quitadas', today, rows)).toBe(true)
    expect(matchesFilter(folha, 'parciais', today, rows)).toBe(true)
    expect(matchesFilter(row({ id: 10, status: 'Cancelado' }), 'todas', today)).toBe(false)
    const s = summarizeReceivables(rows, today)
    expect(s.hoje).toBe(2000)
    expect(s.filaHojeQtd).toBe(1)
    expect(collectionQueue(rows, today).map((r) => r.id)).toEqual([287])
    expect(receivableKindLabel(p1)).toBe('Honorários')
    expect(receivableKindLabel(gpsQuitada)).toBe('Reembolso GPS')
    expect(receivableKindLabel(row({ expense_id: 7, kind: 'gps_reembolso' }))).toBe('Reembolso de despesa')
    expect(receivableKindLabel(row({ is_excess: true, parent_installment_id: 281 }))).toBe('Excedente')
    // Comissão só honorários e só na folha ativa.
    const comIndicador = { commissionPercent: 10, indicators: { name: 'Indicador' } }
    expect(commissionPreview({ ...folha, contracts: comIndicador }, 2000, rows)?.value).toBe(200)
    expect(commissionPreview({ ...p1, contracts: comIndicador }, 500, rows)).toBeNull()
    expect(commissionPreview({ ...gpsQuitada, contracts: comIndicador }, 178.31, rows)).toBeNull()
    // Estorno nível a nível.
    expect(reversalMode(rows as any, p11 as any)).toBe('desfazer')
    expect(reversalMode(rows as any, p1 as any)).toBe('bloqueado')
    expect(reversalMode(rows as any, gpsQuitada as any)).toBe('estornar')
    // CSV: árvore inteira, saldo só na folha, mãe Desdobrada.
    const csv = receivablesCsv(rows, (v) => String(v))
    expect(csv.split('\n')).toHaveLength(5)
    expect(csv).toContain('Desdobrada (saldo na 1.1.1)')
    expect(csv).toContain('"1.1.1"')
    expect(csv).toContain('Reembolso GPS')
  })

  it('extrato escopado da árvore: Parcelas Pagas = 3 no 144 saneado', () => {
    const scope = { environment: 'test', organizationId: 'org-1' }
    const inst = (p: Partial<ReceivableRow>): ReceivableRow => row({
      contract_id: 144, environment: 'test', organization_id: 'org-1', ...p,
    })
    const installments = [
      inst({ id: 281, installmentNumber: 1, amount: 3000, amountPaid: 500, status: 'Quitado', kind: 'honorarios', installment_path: '1' }),
      inst({ id: 286, installmentNumber: 3, amount: 2500, amountPaid: 500, status: 'Quitado', kind: 'honorarios', parent_installment_id: 281, installment_path: '1.1' }),
      inst({ id: 287, installmentNumber: 4, amount: 2000, amountPaid: 0, status: 'Aberto', kind: 'honorarios', parent_installment_id: 286, installment_path: '1.1.1' }),
      inst({ id: 282, installmentNumber: 2, amount: 178.31, amountPaid: 178.31, status: 'Quitado', kind: 'gps_reembolso', installment_path: '2' }),
      // Reabsorvida e outra base/organização fora.
      inst({ id: 290, installmentNumber: 5, amount: 999, amountPaid: 999, status: 'Reabsorvida', parent_installment_id: 287 }),
      inst({ id: 291, installmentNumber: 6, amount: 999, amountPaid: 999, status: 'Quitado', environment: 'production' }),
      inst({ id: 292, installmentNumber: 7, amount: 888, amountPaid: 888, status: 'Quitado', organization_id: 'org-2' }),
    ]
    const pay = (p: any) => ({
      type: 'payment', payment_date: '2026-12-15', payment_method: 'PIX',
      environment: 'test', organization_id: 'org-1', ...p,
    })
    const payments = [
      pay({ id: 'p1', installment_id: 281, amount: 500 }),
      pay({ id: 'p11', installment_id: 286, amount: 500 }),
      pay({ id: 'pgps', installment_id: 282, amount: 178.31 }),
      pay({ id: 'p-reabsorvida', installment_id: 290, amount: 999 }),
      pay({ id: 'p-prod', installment_id: 281, amount: 777, environment: 'production' }),
      pay({ id: 'p-org2', installment_id: 281, amount: 666, organization_id: 'org-2' }),
    ]
    const st = buildContractStatement(installments, payments, scope)
    expect(st.entries.map((e) => e.id).sort()).toEqual(['p1', 'p11', 'pgps'])
    expect(st.totalReceived).toBeCloseTo(1178.31, 2)
    // Parcela 1 + 1.1 + GPS = 3 quitadas reais; folha aberta fora.
    expect(st.paidInstallmentsCount).toBe(3)
    expect(countPaidInstallments(installments.filter(
      (i) => i.environment === 'test' && i.organization_id === 'org-1'))).toBe(3)
    expect(st.entries.find((e) => e.id === 'pgps')?.kindLabel).toBe('Reembolso GPS')
    // KPIs do extrato Synapse: saldo só da folha 1.1.1, progresso sobre o total.
    expect(st.grossReceived).toBeCloseTo(1178.31, 2)
    expect(st.totalReversed).toBe(0)
    expect(st.openBalance).toBeCloseTo(2000, 2)
    expect(st.contractTotal).toBeCloseTo(3178.31, 2)
    expect(st.progressPercent).toBeCloseTo(37.07, 1)
  })

  it('extrato: quitada sem histórico gera o pago do nó, nunca o amount da mãe', () => {
    const scope = { environment: 'test', organizationId: 'org-1' }
    const installments = [
      row({ id: 281, contract_id: 144, installmentNumber: 1, amount: 3000, amountPaid: 500, status: 'Quitado', kind: 'honorarios', installment_path: '1', environment: 'test', organization_id: 'org-1' }),
      row({ id: 286, contract_id: 144, installmentNumber: 3, amount: 2500, amountPaid: 0, status: 'Aberto', kind: 'honorarios', parent_installment_id: 281, installment_path: '1.1', environment: 'test', organization_id: 'org-1' }),
    ]
    const st = buildContractStatement(installments, [], scope)
    expect(st.entries).toHaveLength(1)
    expect(st.entries[0].amount).toBe(500)
    expect(st.paidInstallmentsCount).toBe(1)
  })
})
