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
