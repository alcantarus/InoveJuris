import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSessionContext: vi.fn(),
  rpc: vi.fn(),
}))

vi.mock('@/lib/server-auth', () => ({
  requireSessionContext: mocks.requireSessionContext,
  authErrorResponse: (error: unknown) => {
    const e = error as { auth?: boolean; status?: number; message?: string }
    return e?.auth
      ? new Response(JSON.stringify({ error: e.message }), { status: e.status ?? 401 })
      : null
  },
}))

vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => ({ rpc: mocks.rpc }),
  ServiceRoleConfigError: class ServiceRoleConfigError extends Error {},
}))

import { POST } from '@/app/api/invites/route'

const post = (body: unknown) =>
  new Request('http://localhost/api/invites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('POST /api/invites (aceite do convite)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('responde 401 sem sessão válida', async () => {
    mocks.requireSessionContext.mockRejectedValue({
      auth: true,
      status: 401,
      message: 'Sessão inválida.',
    })
    const res = await POST(post({ token: 'abc' }))
    expect(res.status).toBe(401)
  })

  it('responde 400 sem token', async () => {
    mocks.requireSessionContext.mockResolvedValue({ sessionId: 'sessao' })
    const res = await POST(post({}))
    expect(res.status).toBe(400)
  })

  it('responde 403 quando o convite não pode ser aceito', async () => {
    mocks.requireSessionContext.mockResolvedValue({ sessionId: 'sessao' })
    mocks.rpc.mockResolvedValue({
      data: { success: false, error: 'Este convite pertence a outro e-mail.' },
      error: null,
    })
    const res = await POST(post({ token: 'abc' }))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: 'Este convite pertence a outro e-mail.' })
  })

  it('responde 500 quando a RPC falha', async () => {
    mocks.requireSessionContext.mockResolvedValue({ sessionId: 'sessao' })
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const res = await POST(post({ token: 'abc' }))
    expect(res.status).toBe(500)
  })

  it('aceita o convite e devolve a organização', async () => {
    mocks.requireSessionContext.mockResolvedValue({ sessionId: 'sessao' })
    mocks.rpc.mockResolvedValue({
      data: {
        success: true,
        organization_id: 'org-1',
        organization_name: 'Alcântara Advocacia',
        role_key: 'lawyer',
        profile_name: 'Advogado',
      },
      error: null,
    })
    const res = await POST(post({ token: 'abc' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      success: true,
      organization_name: 'Alcântara Advocacia',
      profile_name: 'Advogado',
    })
    expect(mocks.rpc).toHaveBeenCalledWith(
      'app_accept_member_invite',
      expect.objectContaining({ p_token: 'abc', p_session_id: 'sessao' })
    )
  })
})
