import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { normalizeChildSex } from '@/lib/birthdays'

const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8')
const widget = readFileSync(new URL('../components/dashboard/BirthdayWidget.tsx', import.meta.url), 'utf8')
const birthdays = readFileSync(new URL('../lib/birthdays.ts', import.meta.url), 'utf8')
const generator = readFileSync(new URL('../components/BirthdayCardGenerator.tsx', import.meta.url), 'utf8')

describe('widget de aniversário na Dashboard Synapse', () => {
  it('fica na aba Agenda da semana e não some sem aniversariante', () => {
    expect(page).toContain("'Agenda da semana'")
    expect(page).toContain('<MemoBirthdayWidget />')
    expect(widget).not.toContain('if (birthdays.length === 0) return null')
    expect(widget).toContain('Nenhum aniversariante hoje')
    expect(widget).toContain('Tentar de novo')
  })

  it('busca escopada por environment + organization depois da sessão', () => {
    expect(birthdays).toContain('await awaitSessionReady()')
    expect(birthdays).toContain('getSessionOrganizationId()')
    expect(birthdays).toContain(".eq('environment', environment).eq('organization_id', organizationId)")
    expect(birthdays).toContain('rn_sex')
  })

  it('sexo da criança só Feminino ou Masculino', () => {
    expect(normalizeChildSex('Feminino')).toBe('Feminino')
    expect(normalizeChildSex('Masculino')).toBe('Masculino')
    expect(normalizeChildSex('não informado')).toBeUndefined()
    expect(normalizeChildSex(null)).toBeUndefined()
  })

  it('botão é Gerar Card e reusa BirthdayCardGenerator do Marketing', () => {
    expect(widget).toContain('Gerar Card')
    expect(widget).not.toContain('Gerar Cartão')
    expect(widget).toContain('<BirthdayCardGenerator')
    expect(widget).toContain('childSex={selectedClient.type ===')
    expect(generator).toContain("from('birthday_templates')")
    expect(generator).toContain("from('birthday_messages')")
    expect(generator).toContain("childSex === 'Feminino'")
    expect(generator).toContain('bg-pink-500/25')
    expect(generator).toContain('bg-blue-600/25')
  })

  it('BirthdayCardGenerator na cara Synapse, sem violeta nem glow', () => {
    expect(generator).toContain('rounded-[18px] border border-[#e3e8f2]')
    expect(generator).toContain('text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400')
    expect(generator).toContain('from-blue-600 to-cyan-500')
    expect(generator).toContain('items-end justify-center sm:items-center sm:p-6')
    expect(generator).toContain('rounded-t-[24px]')
    expect(generator).toContain('pb-[env(safe-area-inset-bottom)]')
    expect(generator).toContain('sm:max-w-6xl sm:rounded-[18px]')
    expect(generator).toContain('from-pink-500 to-rose-400')
    expect(generator).not.toMatch(/violet|purple|#4f46e5|#8b5cf6|Glow Effect/)
  })
})

describe('Gerar Card em Contratos (salário-maternidade)', () => {
  const wizard = readFileSync(new URL('../components/contratos/ContratoWizard.tsx', import.meta.url), 'utf8')
  const drawer = readFileSync(new URL('../components/contratos/ContratoDrawer.tsx', import.meta.url), 'utf8')

  it('assistente/edição tem Sexo da criança só Feminino ou Masculino e persiste rn_sex', () => {
    expect(wizard).toContain('Sexo da criança')
    expect(wizard).toContain('<option value="Feminino">Feminino</option>')
    expect(wizard).toContain('<option value="Masculino">Masculino</option>')
    expect(wizard).toContain('rn_sex: maternity ? rnSex : null')
    expect(wizard).toContain('normalizeChildSex(editing.rn_sex)')
  })

  it('botão Gerar Card abre BirthdayCardGenerator existente, sem modal próprio', () => {
    for (const src of [wizard, drawer]) {
      expect(src).toContain('Gerar Card')
      expect(src).not.toContain('GerarCard')
      expect(src).toContain('<BirthdayCardGenerator')
      expect(src).toContain('childSex=')
    }
    expect(drawer).toContain('Sexo da criança')
    expect(drawer).toContain("clientId={`maternity_${c.id}`}")
  })
})

describe('Gerar Card no celular (iOS)', () => {
  it('prévia compacta não empurra os modelos e rolagem é fluida', () => {
    expect(generator).toContain('order-first flex h-[34dvh]')
    expect(generator).toContain('touch-pan-y')
    expect(generator).toContain('[-webkit-overflow-scrolling:touch]')
    expect(generator).toContain('grid grid-cols-3 gap-2.5 sm:grid-cols-4')
    expect(generator).toContain('Escolha o Tema ({templates.length} modelos)')
    expect(generator).toContain('lg:max-h-[250px] lg:overflow-y-auto')
    expect(generator).not.toContain('w-[min(500px,calc(100vw-3rem))] flex-col')
  })
})
