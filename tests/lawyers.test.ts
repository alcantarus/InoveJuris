import { describe, expect, it } from 'vitest'
import { buildLawyerPayload } from '@/lib/lawyers'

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

  it('vinculado não grava nome em lawyers (nome mora em users.name)', () => {
    const payload = buildLawyerPayload({ ...base, is_manual: false, user_id: 'u1' })
    expect(payload.name).toBeNull()
    expect(payload.user_id).toBe('u1')
  })

  it('adoção de legado inclui organization_id; sem ela, não inventa', () => {
    expect(buildLawyerPayload({ ...base, is_manual: true }, { organizationId: 'org1' }).organization_id).toBe('org1')
    expect(buildLawyerPayload({ ...base, is_manual: true })).not.toHaveProperty('organization_id')
  })
})
