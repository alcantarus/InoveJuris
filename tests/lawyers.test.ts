import { describe, expect, it } from 'vitest'
import { buildLawyerPayload, lawyerDisplayName, lawyerInScope, parseLawyerSaveInput } from '@/lib/lawyers'

const base = {
  name: '  Moderno Costa  ',
  oab_number: '12.542',
  uf_oab: 'ba',
  specialty: ' Cível ',
  color_code: '#4F46E5',
  is_partner: false,
}

describe('buildLawyerPayload', () => {
  it('cadastro manual grava o nome editado (sem espaços sobrando)', () => {
    const payload = buildLawyerPayload({ ...base, is_manual: true })
    expect(payload.name).toBe('Moderno Costa')
    expect(payload.user_id).toBeNull()
    expect(payload.oab_number).toBe('12542')
    expect(payload.uf_oab).toBe('BA')
  })

  it('vinculado grava o nome no registro escopado, nunca em users.name', () => {
    // Vazamento 16/12/2026: editar em homologação mudava produção porque o
    // nome ia para users.name (global). O payload só conhece lawyers.name.
    const payload = buildLawyerPayload({ ...base, is_manual: false, user_id: 'u1' })
    expect(payload.name).toBe('Moderno Costa')
    expect(payload.user_id).toBe('u1')
  })

  it('adoção de legado inclui organization_id; sem ela, não inventa', () => {
    expect(buildLawyerPayload({ ...base, is_manual: true }, { organizationId: 'org1' }).organization_id).toBe('org1')
    expect(buildLawyerPayload({ ...base, is_manual: true })).not.toHaveProperty('organization_id')
  })
})

describe('parseLawyerSaveInput (salvamento via servidor)', () => {
  const valid = {
    id: 7,
    user_id: 2,
    name: '  Anderson Alcântara Silva ',
    is_manual: false,
    oab_number: '84.503',
    uf_oab: 'ba',
    specialty: ' Previdenciário ',
    color_code: '#4F46E5',
    is_partner: true,
  }

  it('aceita vinculado válido e normaliza os campos', () => {
    const parsed = parseLawyerSaveInput(valid, { requireId: true })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.input).toMatchObject({
        id: 7, userId: 2, name: 'Anderson Alcântara Silva',
        oabNumber: '84503', ufOab: 'BA', isPartner: true,
      })
    }
  })

  it('ignora campos fora do advogado (organização, ambiente, privilégio)', () => {
    const parsed = parseLawyerSaveInput(
      { ...valid, organization_id: 'outra-org', environment: 'production', is_superadmin: true, password: 'x' },
      { requireId: true }
    )
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.input).not.toHaveProperty('organization_id')
      expect(parsed.input).not.toHaveProperty('is_superadmin')
    }
  })

  it('recusa edição sem id, vinculado sem usuário, OAB/UF/cor inválidos', () => {
    expect(parseLawyerSaveInput({ ...valid, id: undefined }, { requireId: true }).ok).toBe(false)
    expect(parseLawyerSaveInput({ ...valid, user_id: null }, { requireId: true }).ok).toBe(false)
    expect(parseLawyerSaveInput({ ...valid, oab_number: 'abc' }, { requireId: true }).ok).toBe(false)
    expect(parseLawyerSaveInput({ ...valid, uf_oab: 'B' }, { requireId: true }).ok).toBe(false)
    expect(parseLawyerSaveInput({ ...valid, color_code: 'azul' }, { requireId: true }).ok).toBe(false)
    expect(parseLawyerSaveInput({ ...valid, name: '   ' }, { requireId: true }).ok).toBe(false)
  })

  it('manual não exige usuário e zera o vínculo', () => {
    const parsed = parseLawyerSaveInput(
      { ...valid, is_manual: true, user_id: 2 },
      { requireId: false }
    )
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.input.userId).toBeNull()
  })
})

describe('lawyerInScope', () => {
  const scope = { environment: 'test', organizationId: 'org-test' }
  it('mesmo ambiente e organização: dentro', () => {
    expect(lawyerInScope({ environment: 'test', organization_id: 'org-test' }, scope)).toBe(true)
  })
  it('órfão sem organização: fora para não-superadmin, dentro só para superadmin (M13, sem adoção)', () => {
    expect(lawyerInScope({ environment: 'test', organization_id: null }, scope)).toBe(false)
    expect(lawyerInScope({ environment: 'test', organization_id: null }, { ...scope, isSuperadmin: true })).toBe(true)
    expect(lawyerInScope({ environment: 'production', organization_id: null }, { ...scope, isSuperadmin: true })).toBe(false)
  })
  it('outra organização ou outro ambiente: fora', () => {
    expect(lawyerInScope({ environment: 'test', organization_id: 'org-prod' }, scope)).toBe(false)
    expect(lawyerInScope({ environment: 'production', organization_id: 'org-test' }, scope)).toBe(false)
  })
})

describe('lawyerDisplayName (nome por ambiente, sem vazar)', () => {
  it('prefere o nome do registro escopado ao nome global de login', () => {
    expect(lawyerDisplayName({ name: 'Nome em homologação', users: { name: 'Nome global' } }))
      .toBe('Nome em homologação')
    expect(lawyerDisplayName({ name: 'Nome em produção', users: { name: 'Nome global' } }))
      .toBe('Nome em produção')
  })
  it('registro antigo sem nome próprio usa users.name só como reserva', () => {
    expect(lawyerDisplayName({ name: null, users: { name: 'Nome global' } })).toBe('Nome global')
    expect(lawyerDisplayName({ name: null, users: null })).toBe('Advogado sem nome')
  })
})
