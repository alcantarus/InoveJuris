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
})
