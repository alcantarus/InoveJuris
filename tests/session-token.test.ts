import { describe, expect, it } from 'vitest'
import { awaitSessionReady, getSessionOrganizationId, markSessionReady, setSessionToken } from '@/lib/session-token'

const jwt = (payload: object) =>
  `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`

describe('organização da sessão', () => {
  it('só aparece depois do bootstrap reemitir o token (regressão do banner do caixa)', async () => {
    expect(getSessionOrganizationId()).toBeNull()
    const waiting = awaitSessionReady()
    setSessionToken(jwt({ organization_id: 'org-123' }))
    markSessionReady()
    await waiting
    expect(getSessionOrganizationId()).toBe('org-123')
  })
})
