import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '..')
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), 'utf8')

describe('autocomplete de login e usuário', () => {
  it('login usa username + current-password + one-time-code', () => {
    const login = read('app', 'login', 'page.tsx')
    expect(login).toContain('name="username"')
    expect(login).toContain('autoComplete="username"')
    expect(login).toContain('autoComplete="current-password"')
    expect(login).toContain('name="one-time-code"')
    expect(login).toContain('autoComplete="one-time-code"')
    expect(login).not.toContain('autoComplete="email"')
  })

  it('criação de usuário usa username + new-password', () => {
    const org = read('app', 'organizacao', 'page.tsx')
    expect(org).toContain('id="wizard-email" name="username" type="email" autoComplete="username"')
    expect(org).toContain('id="wizard-password" name="new-password" type="password" autoComplete="new-password"')
    expect(org).toContain('id="wizard-name" name="name" autoComplete="off"')
  })

  it('SMTP usa username e não reaproveita a senha do login', () => {
    const smtp = read('components', 'settings', 'IntegrationsApiTab.tsx')
    expect(smtp).toContain('id="smtp-user" name="username" autoComplete="username"')
    expect(smtp).toContain('id="smtp-pass" name="password"')
    expect(smtp).toContain('autoComplete="new-password"')
  })

  it('convite e MFA não disparam autofill indevido', () => {
    const invites = read('app', 'organizacao', 'ConvitesTab.tsx')
    const mfa = read('components', 'settings', 'MfaCard.tsx')
    expect(invites).toContain('name="email" autoComplete="off"')
    expect(invites).toContain('name="phone" autoComplete="off"')
    expect(mfa).toContain('name="one-time-code" autoComplete="one-time-code"')
  })
})
