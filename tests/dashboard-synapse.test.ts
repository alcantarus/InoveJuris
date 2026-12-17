import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8')
const charts = readFileSync(new URL('../components/dashboard/DashboardCharts.tsx', import.meta.url), 'utf8')

describe('Dashboard Synapse aprovado', () => {
  it('mantém a composição do mockup: hero, KPIs, abas e blocos', () => {
    for (const trecho of [
      'Resumo de hoje', 'Processos ativos', 'Prazos esta semana', 'Publicações novas',
      'Visão geral', 'Financeiro', 'Agenda da semana', 'Recebimentos',
      'Próximos prazos', 'Processos por área', 'Publicações recentes',
      'Nenhum prazo pendente', 'Semana livre',
    ]) expect(page).toContain(trecho)
  })

  it('sem cara de IA: nada de roxo, emoji ou inglês decorativo', () => {
    for (const proibido of ['violet', 'purple', '👋', '🚀', '📉', 'System Analysis', 'Live Feed', 'font-serif']) {
      expect(page).not.toContain(proibido)
      expect(charts).not.toContain(proibido)
    }
    expect(page).toContain('from-blue-600 to-cyan-500')
    expect(page).toContain('rounded-[18px]')
  })

  it('responsivo: tabela vira cartões, navegação inferior e toque de 44px', () => {
    expect(page).toContain('hidden overflow-x-auto md:block')
    expect(page).toContain('space-y-3 md:hidden')
    expect(page).toContain('Navegação principal')
    expect(page).toContain('min-h-[48px]')
    expect(page).toContain('min-h-[44px]')
    expect(charts).toContain('initialDimension')
  })

  it('dados reais sem número inventado e permissões respeitadas', () => {
    expect(page).not.toContain('+12%')
    expect(page).not.toContain('Meta: R$ 5.000')
    expect(page).not.toContain('* 500')
    for (const slug of ['processes.read', 'prazos.read', 'receivables.read', 'publicacoes.read', 'cashflow.read', 'audit.read']) {
      expect(page).toContain(`can('${slug}')`)
    }
    expect(page).toContain("from('publications')")
  })
})
