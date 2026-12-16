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
