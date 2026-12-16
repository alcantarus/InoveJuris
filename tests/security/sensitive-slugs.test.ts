import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  isSensitiveSlug,
  sensitiveSlugsAboveCeiling,
} from '@/lib/organizacao/sensitive-slugs'

describe('A8 teto de concessão de slugs sensíveis', () => {
  it('classifica vault/members/backup/users/settings/audit-delete/menor como sensíveis', () => {
    for (const slug of [
      'vault.previdenciario.read',
      'vault.previdenciario.update',
      'members.manage',
      'backup.create',
      'users.read',
      'users.update',
      'settings.update',
      'audit.delete',
      'clients.minor.read',
    ]) {
      expect(isSensitiveSlug(slug), slug).toBe(true)
    }
    for (const slug of ['clients.read', 'contracts.update', 'settings.read', 'audit.read']) {
      expect(isSensitiveSlug(slug), slug).toBe(false)
    }
  })

  it('quem não tem o slug sensível não concede; quem tem, concede', () => {
    expect(
      sensitiveSlugsAboveCeiling({
        requested: ['clients.read', 'vault.previdenciario.read', 'backup.create'],
        actorSlugs: ['members.manage'],
        isSuperadmin: false,
      })
    ).toEqual(['backup.create', 'vault.previdenciario.read'])
    expect(
      sensitiveSlugsAboveCeiling({
        requested: ['vault.previdenciario.read'],
        actorSlugs: ['vault.previdenciario.read'],
        isSuperadmin: false,
      })
    ).toEqual([])
  })

  it('superadmin concede sensível, mas cadastro de menor continua fora (D4)', () => {
    expect(
      sensitiveSlugsAboveCeiling({
        requested: ['vault.criminal.update', 'members.manage'],
        actorSlugs: [],
        isSuperadmin: true,
      })
    ).toEqual([])
    expect(
      sensitiveSlugsAboveCeiling({
        requested: ['clients.minor.read'],
        actorSlugs: [],
        isSuperadmin: true,
      })
    ).toEqual(['clients.minor.read'])
  })

  it('rota unified aplica o teto e exige vínculo do ator no history', () => {
    const root = path.resolve(__dirname, '../..')
    const unified = readFileSync(
      path.join(root, 'app/api/organization/unified/route.ts'),
      'utf8'
    )
    // save_profile, set_member_profile, set_access, replace_access,
    // apply_access_many (alvo + perfil)
    expect(unified.match(/ceilingFailure\(/g)?.length).toBeGreaterThanOrEqual(6)
    expect(unified).toContain("eq('user_id', context.userId)")
    expect(unified).toContain('Você não é membro desta organização.')
  })

  it('lista de convites só devolve token para members.manage', () => {
    const root = path.resolve(__dirname, '../..')
    const invites = readFileSync(
      path.join(root, 'app/api/organization/invites/route.ts'),
      'utf8'
    )
    expect(invites).toContain("serverCan(context, 'members.manage')")
    expect(invites).toContain('const { token, link, invite_link, url, ...rest }')
  })
})
