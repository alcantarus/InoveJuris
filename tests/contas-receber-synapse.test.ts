import { describe, expect, it } from 'vitest'
import {
  collectionQueue, commissionPreview, isOverdue, matchesFilter,
  summarizeReceivables, whatsappReminderUrl, type ReceivableRow,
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
})
