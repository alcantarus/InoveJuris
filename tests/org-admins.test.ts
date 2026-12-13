import { describe, expect, it } from 'vitest'
import { ORGANIZATION_ADMIN_USER_IDS, isOrganizationAdmin } from '@/lib/org-admins'

describe('regra de criação/edição de escritórios', () => {
  it('fixa explicitamente as duas contas autorizadas por ID', () => {
    expect([...ORGANIZATION_ADMIN_USER_IDS]).toEqual([1, 2])
  })

  it('permite as contas 1 (Administrador) e 2 (Anderson), superadmin', () => {
    expect(isOrganizationAdmin({ id: 1, is_superadmin: true })).toBe(true)
    expect(isOrganizationAdmin({ id: 2, is_superadmin: true })).toBe(true)
  })

  it('nega gestor comum com members.manage (não superadmin)', () => {
    expect(isOrganizationAdmin({ id: 23, is_superadmin: false })).toBe(false)
    expect(isOrganizationAdmin({ id: 73, is_superadmin: false })).toBe(false)
  })

  it('nega outro superadmin fora da lista explícita', () => {
    expect(isOrganizationAdmin({ id: 73, is_superadmin: true })).toBe(false)
    expect(isOrganizationAdmin({ id: 99, is_superadmin: true })).toBe(false)
  })

  it('nega a conta autorizada se ela perder o selo de superadmin', () => {
    expect(isOrganizationAdmin({ id: 1, is_superadmin: false })).toBe(false)
    expect(isOrganizationAdmin({ id: 2, is_superadmin: undefined })).toBe(false)
  })

  it('falha fechado sem usuário ou com ID inválido', () => {
    expect(isOrganizationAdmin(null)).toBe(false)
    expect(isOrganizationAdmin(undefined)).toBe(false)
    expect(isOrganizationAdmin({})).toBe(false)
    expect(isOrganizationAdmin({ id: 'x', is_superadmin: true })).toBe(false)
  })

  it('aceita o ID como string numérica (payload do cliente)', () => {
    expect(isOrganizationAdmin({ id: '1', is_superadmin: true })).toBe(true)
  })
})
