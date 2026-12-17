import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const chartFiles = [
  '../app/relatorios/page.tsx',
  '../app/fluxo-caixa/page.tsx',
  '../app/fluxo-caixa/movimentacoes/page.tsx',
  '../components/dashboard/DashboardCharts.tsx',
  '../components/dashboard/DashboardReceivablesCards.tsx',
  '../components/reports/ProductivityChart.tsx',
]

describe('containers de gráficos', () => {
  it('todo ResponsiveContainer nasce com dimensão inicial e mínimos zerados', () => {
    for (const file of chartFiles) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8')
      const openings = source.match(/<ResponsiveContainer\b[^>]*>/g) ?? []

      expect(openings.length, file).toBeGreaterThan(0)
      for (const opening of openings) {
        expect(opening, file).toContain('minWidth={0}')
        expect(opening, file).toContain('minHeight={0}')
        expect(opening, file).toContain('initialDimension=')
      }
    }
  })

  it('Relatórios e Produtividade reservam altura e largura mínima do pai', () => {
    const reports = readFileSync(new URL('../app/relatorios/page.tsx', import.meta.url), 'utf8')
    const productivity = readFileSync(new URL('../components/reports/ProductivityChart.tsx', import.meta.url), 'utf8')

    expect(reports).toContain('h-11 min-h-11 w-11 min-w-0 shrink-0')
    expect(reports).toContain('initialDimension={{ width: 44, height: 44 }}')
    expect(productivity).toContain('h-[220px] min-h-[220px] w-full min-w-0')
    expect(productivity).toContain('initialDimension={{ width: 320, height: 220 }}')
  })
})
