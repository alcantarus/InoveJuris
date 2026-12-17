import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '..')
const sidebar = readFileSync(path.join(root, 'components', 'Sidebar.tsx'), 'utf8')
const about = sidebar.slice(sidebar.indexOf('{/* About Modal */}'))

describe('modal Sobre Synapse', () => {
  it('usa gradiente azul para ciano sem glow nem arco-íris', () => {
    expect(about).toContain('bg-gradient-to-r from-blue-600 to-cyan-500')
    expect(about).not.toContain('blur-3xl')
    expect(sidebar).not.toContain('from-sky-500 to-indigo-400')
    expect(sidebar).not.toContain('from-emerald-500 to-teal-400')
  })

  it('cartões e tokens seguem o padrão Synapse', () => {
    expect(about).toContain('rounded-[18px] border border-[#e3e8f2]')
    expect(about).toContain('bg-[#f3f7fb]')
    expect(about).toContain('text-[#16263f]')
    expect(about).toContain('tracking-[0.14em]')
    expect(about).not.toContain('font-mono')
  })

  it('celular é folha de baixo e desktop fica centralizado', () => {
    expect(about).toContain('items-end justify-center sm:items-center')
    expect(about).toContain('rounded-t-3xl')
    expect(about).toContain('pb-[env(safe-area-inset-bottom)]')
    expect(about).toContain('sm:rounded-[24px]')
    expect(about).toContain('h-11 w-11')
  })

  it('logomarca aparece uma vez, só em Licenciado para', () => {
    expect(about.match(/office_logo/g)).toHaveLength(1)
    expect(about.slice(0, about.indexOf('{/* Content */}'))).not.toContain('office_logo')
    expect(about).toContain('text-3xl font-extrabold leading-none tracking-tight text-white sm:text-4xl')
  })

  it('dados e links do suporte permanecem os mesmos', () => {
    expect(sidebar).toContain("const supportPhone = '(77) 9 9991-0345'")
    expect(sidebar).toContain("const supportPhoneHref = 'https://wa.me/5577999910345'")
    expect(about).toContain('Escritório licenciado')
    expect(about).toContain('Anderson Alcântara Silva')
    expect(about).toContain('© 2026 Inove Tecnologia')
  })
})
