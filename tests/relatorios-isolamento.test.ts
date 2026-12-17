import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const page = readFileSync(join(process.cwd(), 'app/relatorios/page.tsx'), 'utf8')
const childbirth = page.slice(page.indexOf('const fetchChildbirthData'), page.indexOf('const fetchDeadlineData'))
const commissions = page.slice(page.indexOf('const fetchCommissionData'), page.indexOf('const [paymentDate'))

describe('relatórios isolados e religados', () => {
  it('Partos não chama comissões; Comissões chama a RPC certa', () => {
    expect(childbirth).not.toContain('app_report_comissoes')
    expect(commissions).toContain("rpc('app_report_comissoes'")
  })
  it('trocar de relatório/escopo limpa todas as listas', () => {
    expect(page).toContain('setBirthdayData([])')
    expect(page).toContain('[activeReport, activeOrganizationId, demoMode]')
    expect(page).toContain('reportRowKey(activeReport, item, index)')
    expect(page).not.toContain('key={item.id}')
  })
  it('escopo explícito e sessão pronta em todos', () => {
    expect(page).toContain('awaitSessionReady()')
    expect((page.match(/reportScope\(\)/g) || []).length).toBeGreaterThanOrEqual(7)
    expect(page).toContain(".eq('environment', environment).eq('organization_id', organizationId)")
  })
  it('sem reserva silenciosa sem escopo', () => {
    expect(page).not.toContain("from('payments')")
    expect(page).toContain('reportErrors[activeReport]')
  })
  it('Synapse sem arco-íris nem violeta', () => {
    expect(page).not.toMatch(/purple|violet|indigo/)
    expect(page).toContain('rounded-[18px]')
    expect(page).toContain('from-blue-600 to-cyan-500')
  })
})
