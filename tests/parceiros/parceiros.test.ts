import { describe, expect, it } from 'vitest'
import { activeRoles, canEndRole, filterByRoles } from '@/lib/parceiros/roles'
import { duplicateDocumentGroups, findDuplicate, isValidCpf, normalizeDocument, validateDocument } from '@/lib/parceiros/document'
import { deriveCapacity, validateGuardianPerson } from '@/lib/parceiros/capacity'
import { diffGuardianLinks, evaluateSharedCustody } from '@/lib/parceiros/custody'
import { computePartnerAlerts, planGuardianSwap } from '@/lib/parceiros/alerts'
import { mergeIndicatorViews, planIndicatorMigration } from '@/lib/parceiros/indicators'
import { payableBalance, validatePartnerPayable, validateSupplierProfile } from '@/lib/parceiros/supplier'
import { retentionExpired } from '@/lib/parceiros/privacy'

const REF = new Date(2026, 11, 16) // 16/12/2026 local

describe('papéis e filtros', () => {
  it('papel encerrado não conta como vigente', () => {
    expect(activeRoles([
      { client_id: 1, role: 'cliente', valid_until: '2026-01-01' },
      { client_id: 1, role: 'responsavel' },
    ], '2026-12-16')).toEqual(['responsavel'])
  })

  it('só-responsável fora do picker de cliente; pré-SQL ninguém some', () => {
    const people = [
      { id: 1, roles: ['cliente'] as const, rolesKnown: true },
      { id: 2, roles: ['responsavel'] as const, rolesKnown: true },
      { id: 3, roles: ['cliente'] as const, rolesKnown: false },
    ]
    expect(filterByRoles(people as any, ['cliente']).map(p => p.id)).toEqual([1, 3])
  })

  it('D6 bloqueia encerrar cliente com contrato ativo e último papel', () => {
    expect(canEndRole({ role: 'cliente', activeRoles: ['cliente', 'responsavel'], activeContracts: 1 }).ok).toBe(false)
    expect(canEndRole({ role: 'cliente', activeRoles: ['cliente'] }).ok).toBe(false)
    expect(canEndRole({ role: 'cliente', activeRoles: ['cliente', 'responsavel'] }).ok).toBe(true)
    expect(canEndRole({ role: 'responsavel', activeRoles: ['cliente', 'responsavel'], activeGuardianLinks: 2 }).ok).toBe(false)
  })
})

describe('documento e dedupe', () => {
  it('normaliza e valida CPF', () => {
    expect(normalizeDocument('529.982.247-25')).toBe('52998224725')
    expect(isValidCpf('529.982.247-25')).toBe(true)
    expect(isValidCpf('111.111.111-11')).toBe(false)
    expect(validateDocument({ document: null }).ok).toBe(true)
    expect(validateDocument({ document: 'X123', documentType: 'estrangeiro' }).normalized).toBeNull()
  })

  it('dedupe por documento formatado diferente reaproveita', () => {
    const result = findDuplicate(
      { name: 'Maria', document: '52998224725' },
      [{ id: 7, name: 'Maria Silva', document: '529.982.247-25' }],
    )
    expect(result).toEqual({ kind: 'exact_document', person: expect.objectContaining({ id: 7 }) })
  })

  it('sem documento: aviso por nome+nascimento, sem bloquear', () => {
    const result = findDuplicate(
      { name: 'Lucas', birthDate: '2020-01-01' },
      [{ id: 8, name: 'lucas', birthDate: '2020-01-01' }],
    )
    expect(result.kind).toBe('possible')
  })

  it('grupos duplicados para mesclagem assistida', () => {
    const groups = duplicateDocumentGroups([
      { id: 1, name: 'A', document: '529.982.247-25' },
      { id: 2, name: 'A2', document: '52998224725' },
      { id: 3, name: 'B', document: null },
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].people.map(p => p.id)).toEqual([1, 2])
  })
})

describe('capacidade derivada', () => {
  it('impúbere, púbere, maior, emancipado, curatelado', () => {
    expect(deriveCapacity({ birthDate: '2015-06-01' }, REF).band).toBe('impubere')
    expect(deriveCapacity({ birthDate: '2009-06-01' }, REF).band).toBe('pubere')
    expect(deriveCapacity({ birthDate: '2000-06-01' }, REF).representation).toBe('nenhuma')
    expect(deriveCapacity({ birthDate: '2009-06-01', capacityStatus: 'emancipado', emancipationDate: '2026-01-01' }, REF).requiresGuardian).toBe(false)
    expect(deriveCapacity({ birthDate: '1990-01-01', capacityStatus: 'curatelado' }, REF).band).toBe('curatelado')
  })

  it('menor sem nascimento e divergência do checkbox geram aviso', () => {
    const semData = deriveCapacity({ isMinor: true }, REF)
    expect(semData.band).toBe('desconhecida')
    expect(semData.warnings.length).toBeGreaterThan(0)
    expect(deriveCapacity({ birthDate: '2015-06-01', isMinor: false }, REF).warnings.length).toBeGreaterThan(0)
  })

  it('D2: responsável só PF maior/emancipada', () => {
    expect(validateGuardianPerson({ type: 'Pessoa Jurídica', birthDate: '1990-01-01' }, REF).ok).toBe(false)
    expect(validateGuardianPerson({ type: 'Pessoa Física', birthDate: '2015-01-01' }, REF).ok).toBe(false)
    expect(validateGuardianPerson({ type: 'Pessoa Física', birthDate: '1990-01-01' }, REF).ok).toBe(true)
    expect(validateGuardianPerson({ type: 'Pessoa Física', birthDate: '2009-06-01', capacityStatus: 'emancipado', emancipationDate: '2026-01-01' }, REF).ok).toBe(true)
  })
})

describe('guarda compartilhada e histórico', () => {
  const mae = { related_client_id: 2, relationship_type: 'mae', guardianship_type: 'guarda compartilhada', is_primary: true }
  const pai = { related_client_id: 3, relationship_type: 'pai', guardianship_type: 'guarda compartilhada', is_primary: false }

  it('D5: compartilhada com um responsável bloqueia; dispensa libera', () => {
    expect(evaluateSharedCustody({ links: [mae] }).blocked).toBe(true)
    expect(evaluateSharedCustody({ links: [mae, pai] }).blocked).toBe(false)
    expect(evaluateSharedCustody({
      links: [mae],
      waiver: { client_id: 1, reason: 'Pai em local incerto, decisão judicial anexada.' },
    }).blocked).toBe(false)
    expect(evaluateSharedCustody({ links: [{ ...mae, guardianship_type: 'guarda unilateral' }] }).blocked).toBe(false)
  })

  it('diff encerra vínculo removido sem deletar', () => {
    const diff = diffGuardianLinks([mae, pai], [pai], { endDate: '2026-12-16', endReason: 'troca_guarda' })
    expect(diff.toClose).toHaveLength(1)
    expect(diff.toClose[0]).toMatchObject({ related_client_id: 2, valid_until: '2026-12-16', end_reason: 'troca_guarda', is_primary: false })
    expect(diff.toInsert).toHaveLength(0)
    expect(diff.toUpdate).toHaveLength(1)
  })
})

describe('alertas 16/18 e troca guiada', () => {
  it('alerta antes dos 16 e dos 18, menor sem responsável', () => {
    const alerts = computePartnerAlerts([
      { id: 1, birthDate: '2011-01-10', activeGuardianCount: 1 },
      { id: 2, birthDate: '2009-01-05', activeGuardianCount: 1 },
      { id: 3, birthDate: '2018-05-01', isMinor: true, activeGuardianCount: 0 },
    ], REF)
    expect(alerts.map(a => a.type)).toContain('aniversario_16')
    expect(alerts.map(a => a.type)).toContain('aniversario_18')
    expect(alerts.map(a => a.type)).toContain('menor_sem_responsavel')
  })

  it('troca encadeia vigência sem buraco', () => {
    const plan = planGuardianSwap({ endReason: 'falecimento', newValidFrom: '2026-12-20', proofDocumentId: 9 })
    expect(plan.ok).toBe(true)
    expect(plan.closeValidUntil).toBe('2026-12-19')
  })
})

describe('migração de indicadores', () => {
  const org = 'org-1'
  it('unifica inequívoco, cria sem documento, conflito nunca mescla', () => {
    const plan = planIndicatorMigration(
      [
        { id: 1, name: 'Ana', cpf: '529.982.247-25', organization_id: org, environment: 'production' },
        { id: 2, name: 'Beto', cpf: null, organization_id: org, environment: 'production' },
        { id: 3, name: 'Cida', cpf: '390.533.447-05', organization_id: org, environment: 'production' },
        { id: 4, name: 'Duda', cpf: '145.382.067-17', organization_id: org, environment: 'production', client_id: 44 },
      ],
      [
        { id: 10, name: 'Ana', document: '52998224725', organization_id: org, environment: 'production' },
        { id: 11, name: 'Cida', document: '39053344705', organization_id: org, environment: 'production' },
        { id: 12, name: 'Cida 2', document: '390.533.447-05', organization_id: org, environment: 'production' },
        { id: 13, name: 'Outra org', document: '52998224725', organization_id: 'org-2', environment: 'production' },
      ],
    )
    expect(plan[0]).toMatchObject({ kind: 'link_existing_person', client_id: 10 })
    expect(plan[1]).toMatchObject({ kind: 'create_person' })
    expect(plan[2]).toMatchObject({ kind: 'conflict', candidate_client_ids: [11, 12] })
    expect(plan[3]).toMatchObject({ kind: 'already_linked', client_id: 44 })
  })

  it('lista unificada não duplica ligado', () => {
    const views = mergeIndicatorViews(
      [{ id: 1, name: 'Ana', cpf: '52998224725', client_id: 10 }],
      [{ id: 10, name: 'Ana' }, { id: 11, name: 'Novo' }],
    )
    expect(views).toHaveLength(2)
    expect(views[0]).toMatchObject({ indicator_id: 1, client_id: 10, linked: true })
  })
})

describe('fornecedor e retenção', () => {
  it('valida perfil e conta a pagar', () => {
    expect(validateSupplierProfile({}).ok).toBe(false)
    expect(validateSupplierProfile({ pixKey: 'a@b.com', pixKeyType: 'E-mail', services: ['Perícia'] }).ok).toBe(true)
    expect(validatePartnerPayable({ client_id: 1, description: 'Perícia', amount: 100, due_date: '2027-01-10' }).ok).toBe(true)
    expect(payableBalance({ amount: 100, amount_paid: 30, status: 'aberto' })).toBe(70)
    expect(payableBalance({ amount: 100, status: 'cancelado' })).toBe(0)
  })

  it('sem prazo definido, retenção nunca expurga (D4)', () => {
    expect(retentionExpired(null, '2020-01-01', REF)).toBe(false)
    expect(retentionExpired(30, '2020-01-01', REF)).toBe(true)
  })
})
