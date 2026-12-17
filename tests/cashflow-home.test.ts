import { describe, expect, it } from 'vitest'
import {
  forecastInstallmentBalance, forecastInstallmentBalances, parseCashflowHome,
} from '@/lib/cashflow-home'

describe('parseCashflowHome', () => {
  it('normaliza o jsonb da RPC', () => {
    const home = parseCashflowHome({
      success: true,
      saldo_total: '1234.56',
      entradas_mes: 1000,
      saidas_mes: 400,
      maior_saida_mes: 250,
      receitas_previstas_30d: 900,
      saidas_previstas_30d: 100,
      serie_30d: [{ date: '2026-12-16', entradas: 10, saidas: '5' }],
    })
    expect(home).toEqual({
      saldoTotal: 1234.56,
      entradasMes: 1000,
      saidasMes: 400,
      maiorSaidaMes: 250,
      receitasPrevistas30d: 900,
      saidasPrevistas30d: 100,
      serie30d: [{ date: '2026-12-16', entradas: 10, saidas: 5 }],
    })
  })

  it('recusa resposta de erro ou vazia (degradação honesta)', () => {
    expect(parseCashflowHome(null)).toBeNull()
    expect(parseCashflowHome({ success: false, error: 'escopo divergente' })).toBeNull()
  })
})

describe('forecastInstallmentBalance (regra única de previstas)', () => {
  it('inclui Parcial e Estornado com saldo restante', () => {
    expect(forecastInstallmentBalance({ status: 'Parcial', amount: 100, amountPaid: 30 })).toBe(70)
    expect(forecastInstallmentBalance({ status: 'Estornado', amount: 100, amountPaid: 0 })).toBe(100)
  })

  it('exclui Quitado/Cancelada e contrato Cancelado', () => {
    expect(forecastInstallmentBalance({ status: 'Quitado', amount: 100, amountPaid: 100 })).toBe(0)
    expect(forecastInstallmentBalance({ status: 'Aberto', amount: 100, amountPaid: 0 }, 'Cancelado')).toBe(0)
  })

  it('saldo nunca negativo', () => {
    expect(forecastInstallmentBalance({ status: 'Parcial', amount: 100, amountPaid: 130 })).toBe(0)
  })
})

import { parseAccountBalances, parseCategoryTotals } from '@/lib/cashflow-home'

describe('item 1.3 agregados', () => {
  it('parseia saldos por conta', () => {
    expect(parseAccountBalances({ success: true, accounts: [{ account_id: 1, previous_balance: 100, period_income: 50, period_expense: 20, final_balance: 130 }] }))
      .toEqual([{ accountId: 1, previousBalance: 100, periodIncome: 50, periodExpense: 20, finalBalance: 130 }])
    expect(parseAccountBalances({ success: false })).toBeNull()
  })
  it('parseia totais por categoria', () => {
    expect(parseCategoryTotals({ success: true, categories: [{ category_id: 2, total: '75.5' }] })).toEqual({ 2: 75.5 })
    expect(parseCategoryTotals(null)).toBeNull()
  })
})

import { cumulativeBalanceSeries, runningBalancesDesc, toCsv } from '@/lib/cashflow-home'

describe('Fluxo de Caixa Synapse helpers', () => {
  it('saldo acumulado fecha no saldo atual', () => {
    const s = cumulativeBalanceSeries([
      { date: '2026-12-15', entradas: 100, saidas: 40 },
      { date: '2026-12-16', entradas: 0, saidas: 10 },
    ], 1000)
    expect(s.map((p) => p.saldo)).toEqual([1010, 1000])
  })
  it('saldo após lançamento andando para trás', () => {
    const r = runningBalancesDesc([
      { type: 'expense', amount: 30 },
      { type: 'income', amount: 100 },
    ], 1000)
    expect(r.map((x) => x.saldoApos)).toEqual([1000, 1030])
  })
  it('csv escapa aspas', () => {
    expect(toCsv(['a'], [['x"y']])).toContain('"x""y"')
  })
})

describe('forecastInstallmentBalances (árvore residual)', () => {
  it('só a folha ativa prevê; mãe parcial pré-saneamento não duplica', () => {
    const rows = [
      { id: 281, contract_id: 144, status: 'Parcial', amount: 3000, amountPaid: 1000, installment_path: '1' },
      { id: 286, contract_id: 144, status: 'Aberto', amount: 2500, amountPaid: 0, parent_installment_id: 281, installment_path: '1.1' },
      { id: 287, contract_id: 144, status: 'Aberto', amount: 2000, amountPaid: 0, parent_installment_id: 281, installment_path: '1.2' },
      { id: 282, contract_id: 144, status: 'Quitado', amount: 178.31, amountPaid: 178.31, installment_path: '2' },
    ]
    const balances = forecastInstallmentBalances(rows as any)
    expect(balances.get(281)).toBe(0)
    expect(balances.get(286)).toBe(0)
    expect(balances.get(287)).toBe(2000)
    expect(balances.get(282)).toBe(0)
  })
})
