import { describe, expect, it } from 'vitest'
import {
  mergeParceiros, filterParceiros, tabCounts, computeKpis, ageAlert,
  validateGuardianQuick, canEndClientRole, sharedCustodyCheck, findByDocument, findDuplicates,
  parseBRLInput, commissionRowState, portalTokenStatus, portalLink, tempLinkExpiry,
} from '@/components/parceiros/parceiros-logic'

const clients = [
  { id: 1, name: 'Maria Mãe', document: '529.982.247-25', phone: '11999990000', type: 'Pessoa Física', status: 'Ativo' },
  { id: 2, name: 'Lucas Menor', document: null, type: 'Pessoa Física', status: 'Ativo', isMinor: true, birthDate: '2015-01-01' },
  { id: 3, name: 'Empresa X', document: '11.222.333/0001-81', type: 'Pessoa Jurídica', status: 'Ativo' },
]
const indicators = [
  { id: 9, name: 'Maria Mãe', cpf: '52998224725', pixKey: 'maria@pix' },
  { id: 10, name: 'João Indicador', cpf: '390.533.447-05' },
]
const guardians = [{ client_id: 2, guardian_id: 1, relationship_label: 'mãe', guardianship_type: 'guarda compartilhada' }]

describe('mergeParceiros pré-SQL', () => {
  const list = mergeParceiros({ clients, indicators, roles: [], guardians, rolesAvailable: false })
  it('pessoa uma vez com selos acumulados', () => {
    const maria = list.filter((p) => p.name === 'Maria Mãe')
    expect(maria).toHaveLength(1)
    expect(maria[0].roles).toEqual(['cliente', 'responsavel', 'indicador'])
    expect(maria[0].indicatorId).toBe(9)
  })
  it('indicador sem cadastro de pessoa entra só como indicador', () => {
    expect(list.find((p) => p.name === 'João Indicador')?.roles).toEqual(['indicador'])
  })
  it('contadores e KPI não poluem com só-indicador', () => {
    expect(tabCounts(list)).toMatchObject({ todos: 4, cliente: 3, indicador: 2, responsavel: 1 })
    expect(computeKpis(list).clientesAtivos).toBe(3)
    expect(computeKpis(list).menoresComResponsavel).toBe(1)
  })
  it('busca por CPF sem pontuação e filtro por papel', () => {
    expect(filterParceiros(list, 'todos', '529982')).toHaveLength(1)
    expect(filterParceiros(list, 'responsavel', '')).toHaveLength(1)
    expect(findByDocument(list, '529.982.247-25')?.name).toBe('Maria Mãe')
  })
})
describe('mergeParceiros com client_roles', () => {
  it('só-responsável não conta como cliente', () => {
    const list = mergeParceiros({
      clients, indicators: [], guardians, rolesAvailable: true,
      roles: [
        { client_id: 1, role: 'responsavel', valid_from: '2026-01-01' },
        { client_id: 2, role: 'cliente', valid_from: '2026-01-01' },
        { client_id: 3, role: 'fornecedor', valid_from: '2026-01-01' },
        { client_id: 3, role: 'cliente', valid_from: '2020-01-01', valid_until: '2021-01-01' },
      ],
    })
    expect(list.find((p) => p.clientId === 1)?.roles).toEqual(['responsavel'])
    expect(computeKpis(list).clientesAtivos).toBe(1)
    expect(list.find((p) => p.clientId === 3)?.roleHistory).toHaveLength(2)
  })
})
describe('regras', () => {
  it('responsável só PF maior com CPF válido', () => {
    expect(validateGuardianQuick({ name: 'Maria', document: '529.982.247-25', birthDate: '1990-01-01' })).toEqual([])
    expect(validateGuardianQuick({ name: 'Empresa', document: '11.222.333/0001-81', type: 'Pessoa Jurídica' }).length).toBeGreaterThan(0)
    expect(validateGuardianQuick({ name: 'Jovem', document: '529.982.247-25', birthDate: '2015-01-01' }).join()).toMatch(/maior/)
  })
  it('encerrar cliente bloqueado com contrato/processo ativo', () => {
    expect(canEndClientRole({ activeContracts: 1, activeProcesses: 0 }).allowed).toBe(false)
    expect(canEndClientRole({ activeContracts: 0, activeProcesses: 0 }).allowed).toBe(true)
  })
  it('guarda compartilhada exige dois ou dispensa', () => {
    const one = [{ minorId: 1, guardianshipType: 'guarda compartilhada' }]
    expect(sharedCustodyCheck(one).ok).toBe(false)
    expect(sharedCustodyCheck(one, 'pai falecido').ok).toBe(true)
    expect(sharedCustodyCheck([...one, { minorId: 2 }]).ok).toBe(true)
  })
  it('duplicados por documento p/ mesclagem assistida', () => {
    const list = mergeParceiros({ clients: [...clients, { id: 4, name: 'Maria Clone', document: '52998224725' }], indicators: [], roles: [], guardians: [], rolesAvailable: false })
    expect(findDuplicates(list)).toHaveLength(1)
  })
  it('alerta 16/18 em até 90 dias', () => {
    const today = new Date('2026-12-16T12:00:00')
    expect(ageAlert('2009-01-10', today)?.milestone).toBe(18)
    expect(ageAlert('2011-02-01', today)?.milestone).toBe(16)
    expect(ageAlert('2000-01-01', today)).toBeNull()
  })
})

describe('indicador: comissão e portal', () => {
  it('parseBRLInput aceita formato brasileiro e rejeita inválido', () => {
    expect(parseBRLInput('1.234,56')).toBeCloseTo(1234.56)
    expect(parseBRLInput('500')).toBe(500)
    expect(parseBRLInput('')).toBe(0)
    expect(parseBRLInput('abc')).toBe(0)
    expect(parseBRLInput('-10')).toBe(0)
  })
  it('linha de comissão: saldo, quitado e cancelado zerado', () => {
    const aberto = commissionRowState(
      { id: 1, status: 'Ativo', commissionValue: 1000, commissionPaid: false },
      { contract_id: 1, total_commission: 1000, total_paid: 400, remaining_balance: 600 },
    )
    expect(aberto).toMatchObject({ hasBalance: true, totalPaid: 400, balance: 600, commissionPaid: false })
    const cancelado = commissionRowState(
      { id: 2, status: 'Cancelado', commissionValue: 1000 },
      { contract_id: 2, total_commission: 1000, total_paid: 0, remaining_balance: 1000 },
    )
    expect(cancelado).toMatchObject({ isCancelado: true, hasBalance: false, totalCommission: 0, balance: 0 })
  })
  it('status do token do portal', () => {
    const now = new Date('2026-12-16T12:00:00')
    expect(portalTokenStatus({ id: '1', token: 'a', type: 'fixed', is_active: true }, now).label).toBe('Ativo')
    expect(portalTokenStatus({ id: '2', token: 'b', type: 'fixed', is_active: false }, now).label).toBe('Revogado')
    expect(portalTokenStatus({ id: '3', token: 'c', type: 'temporary', is_active: true, expires_at: '2026-12-15T12:00:00' }, now).label).toBe('Expirado')
    expect(portalTokenStatus({ id: '4', token: 'd', type: 'temporary', is_active: true, expires_at: '2026-12-17T12:00:00' }, now).label).toBe('Ativo')
  })
  it('link do portal e validade do temporário', () => {
    expect(portalLink('https://www.inovejuris.com.br/', 'abc')).toBe('https://www.inovejuris.com.br/portal/indicador/abc')
    const now = new Date('2026-12-16T12:00:00')
    expect(new Date(tempLinkExpiry(24, now)).getTime() - now.getTime()).toBe(24 * 3600 * 1000)
    expect(new Date(tempLinkExpiry(168, now)).getTime() - now.getTime()).toBe(168 * 3600 * 1000)
  })
})

describe('indicador turbinado: filtro, histórico, link fixo e integridade', () => {
  it('filtro só com saldo, histórico agrupado e link fixo ativo', async () => {
    const { filterCommissionContracts, groupPaymentsByContract, activeFixedToken, brlInputValue } =
      await import('@/components/parceiros/parceiros-logic')
    const contracts = [
      { id: 1, status: 'Ativo' }, { id: 2, status: 'Ativo' }, { id: 3, status: 'Cancelado' },
    ]
    const status = [
      { contract_id: 1, remaining_balance: 600 }, { contract_id: 2, remaining_balance: 0 },
      { contract_id: 3, remaining_balance: 500 },
    ]
    expect(filterCommissionContracts(contracts, status, true).map((c) => c.id)).toEqual([1])
    expect(filterCommissionContracts(contracts, status, false)).toHaveLength(3)
    const grouped = groupPaymentsByContract([
      { id: 1, contract_id: 1, amount_paid: 100, created_at: '2026-12-01T10:00:00' },
      { id: 2, contract_id: 1, amount_paid: 300, created_at: '2026-12-10T10:00:00' },
      { id: 3, contract_id: 2, amount_paid: 50, created_at: '2026-12-05T10:00:00' },
    ])
    expect(grouped.get(1)?.map((p) => p.id)).toEqual([2, 1])
    expect(activeFixedToken([
      { id: 'a', token: 'x', type: 'fixed', is_active: false },
      { id: 'b', token: 'y', type: 'temporary', is_active: true },
      { id: 'c', token: 'z', type: 'fixed', is_active: true },
    ])?.id).toBe('c')
    expect(brlInputValue(1234.5)).toBe('1.234,50')
  })

  it('pagamento validado: zero e acima do saldo são recusados antes da RPC', async () => {
    const { validateCommissionPaymentInput } = await import('@/components/parceiros/parceiros-logic')
    expect(validateCommissionPaymentInput('', 600).error).toBeTruthy()
    expect(validateCommissionPaymentInput('0', 600).error).toBeTruthy()
    expect(validateCommissionPaymentInput('700', 600).error).toContain('maior que o saldo')
    expect(validateCommissionPaymentInput('600', 600)).toEqual({ amount: 600, error: null })
    expect(validateCommissionPaymentInput('1.234,56', 2000).amount).toBeCloseTo(1234.56)
  })

  it('duplo envio bloqueado enquanto a ação está em voo', async () => {
    const { SingleFlight } = await import('@/components/parceiros/parceiros-logic')
    const flight = new SingleFlight()
    let calls = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const first = flight.run('pay-1', async () => { calls++; await gate; return 'ok' })
    const second = await flight.run('pay-1', async () => { calls++; return 'duplicado' })
    expect(second).toBeNull()
    release()
    expect(await first).toBe('ok')
    expect(calls).toBe(1)
    // depois de concluir, a mesma ação pode rodar de novo
    expect(await flight.run('pay-1', async () => 'de novo')).toBe('de novo')
  })

  it('falha ao inserir novo link fixo reativa o anterior', async () => {
    const { swapFixedPortalLink } = await import('@/components/parceiros/parceiros-logic')
    const events: string[] = []
    const failed = await swapFixedPortalLink({
      listActiveFixedIds: async () => ({ ids: ['old-1'], error: null }),
      revokeIds: async (ids) => { events.push(`revoke:${ids.join(',')}`); return { error: null } },
      insertFixed: async () => { events.push('insert'); return { token: null, error: 'boom' } },
      reactivateIds: async (ids) => { events.push(`reactivate:${ids.join(',')}`); return { error: null } },
    })
    expect(events).toEqual(['revoke:old-1', 'insert', 'reactivate:old-1'])
    expect(failed.token).toBeNull()
    expect(failed.error).toContain('link anterior foi mantido')

    const ok = await swapFixedPortalLink({
      listActiveFixedIds: async () => ({ ids: ['old-1'], error: null }),
      revokeIds: async () => ({ error: null }),
      insertFixed: async () => ({ token: 'novo', error: null }),
      reactivateIds: async () => { throw new Error('não deveria reativar') },
    })
    expect(ok).toEqual({ token: 'novo', error: null })
  })
})

describe('barra única da ficha do parceiro', () => {
  it('mescla papéis e ficha sem duplicar Dados/Histórico, com contadores', async () => {
    const { buildUnifiedFichaTabs, panelTabForUnified } = await import('@/components/parceiros/parceiros-logic')
    const tabs = buildUnifiedFichaTabs(
      [
        { id: 'dados', label: 'Dados' },
        { id: 'cliente', label: 'Cliente', count: 6 },
        { id: 'indicador', label: 'Indicador', count: 2 },
        { id: 'historico', label: 'Histórico de papéis', count: 1 },
      ],
      { processes: 3, contracts: 3, documents: 4, interactions: 5 },
      { processes: true, contracts: true, documents: true },
    )
    expect(tabs.map((t) => t.id)).toEqual([
      'overview', 'cliente', 'indicador', 'processes', 'contracts', 'documents', 'areas', 'history',
    ])
    expect(tabs[0].label).toBe('Visão Geral')
    expect(tabs.find((t) => t.id === 'cliente')?.count).toBe(6)
    expect(tabs.find((t) => t.id === 'history')?.count).toBe(6)
    expect(panelTabForUnified('overview')).toBe('dados')
    expect(panelTabForUnified('history')).toBe('historico')
    expect(panelTabForUnified('indicador')).toBe('indicador')
    expect(panelTabForUnified('processes')).toBe('none')
    expect(panelTabForUnified('areas')).toBe('none')
  })

  it('respeita permissão por aba e papel ausente não aparece', async () => {
    const { buildUnifiedFichaTabs } = await import('@/components/parceiros/parceiros-logic')
    const tabs = buildUnifiedFichaTabs(
      [{ id: 'dados', label: 'Dados' }, { id: 'fornecedor', label: 'Fornecedor', count: 1 }, { id: 'historico', label: 'Histórico de papéis' }],
      { processes: 0, contracts: 0, documents: 0, interactions: 0 },
      { processes: false, contracts: true, documents: false },
    )
    expect(tabs.map((t) => t.id)).toEqual(['overview', 'fornecedor', 'contracts', 'areas', 'history'])
  })
})

describe('responsável a partir de pessoa já cadastrada', () => {
  const mae = {
    clientId: 1, name: 'Maria Mãe', document: '529.982.247-25', phone: '11999990000',
    type: 'Pessoa Física', birthDate: '1990-01-01', isMinor: false, roles: ['cliente' as const],
    environment: 'test', organizationId: 'org-1',
  }
  const menor = {
    clientId: 2, name: 'Lucas Menor', document: null, phone: null,
    type: 'Pessoa Física', birthDate: '2015-01-01', isMinor: true, roles: ['cliente' as const],
    environment: 'test', organizationId: 'org-1',
  }
  const outraOrg = { ...mae, clientId: 3, organizationId: 'org-2' }
  const producao = { ...mae, clientId: 4, environment: 'production' }

  it('busca por nome/CPF/telefone reaproveita o cadastro existente', async () => {
    const { selectGuardianCandidates } = await import('@/components/parceiros/parceiros-logic')
    const list = [mae, menor, outraOrg, producao]
    const opts = { minorId: 2, environment: 'test', organizationId: 'org-1' }
    expect(selectGuardianCandidates(list, { ...opts, search: 'maria' }).map((c) => c.clientId)).toEqual([1])
    expect(selectGuardianCandidates(list, { ...opts, search: '52998224725' }).map((c) => c.clientId)).toEqual([1])
    expect(selectGuardianCandidates(list, { ...opts, search: '999990000' }).map((c) => c.clientId)).toEqual([1])
  })

  it('outra organização e outro ambiente nunca aparecem', async () => {
    const { selectGuardianCandidates } = await import('@/components/parceiros/parceiros-logic')
    const found = selectGuardianCandidates([outraOrg, producao], {
      minorId: 2, search: 'Maria', environment: 'test', organizationId: 'org-1',
    })
    expect(found).toEqual([])
  })

  it('valida maior/PF/CPF e bloqueia o próprio menor', async () => {
    const { validateGuardianCandidate } = await import('@/components/parceiros/parceiros-logic')
    expect(validateGuardianCandidate(mae, 2)).toEqual([])
    expect(validateGuardianCandidate(menor, 2).join()).toMatch(/próprio menor|maior/)
    expect(validateGuardianCandidate({ ...mae, clientId: 9, birthDate: '2012-01-01', isMinor: true }, 2).join()).toMatch(/maior/)
    expect(validateGuardianCandidate({ ...mae, type: 'Pessoa Jurídica' }, 2).join()).toMatch(/pessoa física/)
    expect(validateGuardianCandidate({ ...mae, document: '111.111.111-11' }, 2).join()).toMatch(/CPF/)
    expect(validateGuardianCandidate(
      { ...mae, birthDate: '2010-01-01', isMinor: true, capacityStatus: 'emancipado', emancipationDate: '2026-01-01' }, 2,
    )).toEqual([])
  })

  it('dedupe por CPF encontra a pessoa existente para oferecer o reuso', () => {
    const list = mergeParceiros({ clients, indicators: [], roles: [], guardians: [], rolesAvailable: true })
    expect(findByDocument(list, '52998224725')?.clientId).toBe(1)
  })
})
