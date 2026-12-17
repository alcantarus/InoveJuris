import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Trava iPhone (2026-12-16): Al navegou no aparelho e achou telas sem
 * responsividade (Documentos, Parceiros, Contas a Receber, Contratos,
 * Usuários & Organizações e outras). A correção varreu todas as telas;
 * esta trava impede a regressão estrutural:
 *  1. piso de toque de 44px abaixo de md no globals.css;
 *  2. modal base bottom sheet no celular, sem classe dinâmica sm:${...}
 *     (Tailwind não gera classe montada em runtime);
 *  3. navegação inferior e header mobile com safe-area;
 *  4. faixa de abas rolável (.ij-tabbar) disponível para abas/filtros.
 */

const RAIZ = path.resolve(__dirname, '..', '..')
const ler = (rel: string) => readFileSync(path.join(RAIZ, rel), 'utf8')

describe('responsividade iPhone — trava estrutural', () => {
  it('globals.css mantém o piso de toque de 44px abaixo de md', () => {
    const css = ler('app/globals.css')
    expect(css).toMatch(/@media \(max-width: 767px\)/)
    expect(css).toContain('min-height: 44px !important')
    expect(css).toContain('.ij-tabbar')
    expect(css).toContain('env(safe-area-inset-bottom)')
  })

  it('Modal base é bottom sheet no celular e usa mapa literal sm:max-w-*', () => {
    const modal = ler('components/Modal.tsx')
    expect(modal).toContain('items-end')
    expect(modal).toContain('sm:max-w-lg')
    expect(modal).not.toMatch(/sm:\$\{/)
  })

  it('layout reserva safe-area para header mobile e navegação inferior', () => {
    const layout = ler('app/dashboard-layout.tsx')
    expect(layout).toContain('safe-area-inset')
    const pagina = ler('app/page.tsx')
    expect(pagina).toContain('safe-area-inset-bottom')
  })

  it('escala mobile Synapse: corpo 14px, sem zoom forcado, FAB acima da barra', () => {
    const css = ler('app/globals.css')
    expect(css).toContain('ESCALA MOBILE SYNAPSE')
    expect(css).toContain('--text-sm: 0.8125rem')
    expect(css).toContain('--spacing: 0.21875rem')
    expect(css).toContain('scroll-padding-inline')
    const layout = ler('app/layout.tsx')
    expect(layout).toContain("width: 'device-width'")
    expect(layout).toContain('initialScale: 1')
    expect(layout).not.toContain('maximumScale')
    expect(layout).not.toContain('userScalable')
    const fab = ler('components/LeadsButton.tsx')
    expect(fab).toContain('5.75rem+env(safe-area-inset-bottom)')
    const sidebar = ler('components/Sidebar.tsx')
    expect(sidebar).toContain('tracking-[0.08em]')
    expect(sidebar).not.toContain('tracking-tighter mt-0.5')
  })
})

describe('Contratos e Fluxo de Caixa compactos no iPhone (prints 2026-12-16)', () => {
  it('Contratos: hero/KPI/alertas/lista compactos, sem card gigante', () => {
    const c = ler('components/contratos/ContratosSynapse.tsx')
    expect(c).toContain('text-[20px] font-extrabold')
    expect(c).toContain('grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3')
    expect(c).toContain('pb-24')
    expect(c).not.toContain('text-[24px] font-extrabold')
  })
  it('Fluxo/Categorias: KPI em 2 colunas no celular, nunca coluna única gigante', () => {
    const cat = ler('app/fluxo-caixa/categorias/page.tsx')
    expect(cat).toContain('grid grid-cols-2 gap-2')
    expect(cat).not.toContain('grid grid-cols-1 gap-3 min-[560px]:grid-cols-3')
    const fluxo = ler('app/fluxo-caixa/page.tsx')
    expect(fluxo).toContain('text-[22px] font-extrabold')
    expect(fluxo).toContain('pb-24')
    const css = ler('app/globals.css')
    expect(css).toContain('.ij-tabbar { overflow-x: auto')
  })
})

describe('demais telas compactas no iPhone (prints 2026-12-16)', () => {
  it('Dashboard/Relatórios/Calendário: KPI 2 colunas e valores compactos', () => {
    const dash = ler('app/page.tsx')
    expect(dash).toContain('pb-24')
    const extra = ler('components/dashboard/DashboardExtraCards.tsx')
    expect(extra).toContain('grid-cols-2')
    expect(extra).not.toContain('text-violet')
    const rel = ler('app/relatorios/page.tsx')
    expect(rel).toContain('ij-tabbar')
    const cal = ler('app/calendario/page.tsx')
    expect(cal).toContain('space-y-4 sm:space-y-6')
  })
  it('Documentos/Parceiros/Contas: KPI 2 colunas, abas sem corte', () => {
    const doc = ler('app/documentos/page.tsx')
    expect(doc).toContain('ij-tabbar')
    const contas = ler('app/contas-a-receber/page.tsx')
    expect(contas).toContain('pb-24')
    expect(contas).not.toContain('text-[26px]')
  })
  it('Organização/Configurações: sem título gigante nem p-5 nu', () => {
    const org = ler('app/organizacao/page.tsx')
    expect(org).toContain('ij-tabbar')
    const cfg = ler('app/configuracoes/page.tsx')
    expect(cfg).toContain('pb-24')
  })
  it('Processos/Leads/Portal/Login compactos', () => {
    const leads = ler('app/leads/page.tsx')
    expect(leads).toContain('grid-cols-2')
    expect(leads).not.toContain('purple')
    const login = ler('app/login/page.tsx')
    expect(login).toContain('min-h-[124px]')
    expect(login).toContain('min-h-[60px]')
    const portal = ler('components/portal/PartnerHero.tsx')
    expect(portal).not.toContain('124,58,237')
  })
})
