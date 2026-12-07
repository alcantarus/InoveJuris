import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSessionContext: vi.fn(),
  serverCan: vi.fn(),
  rpc: vi.fn(),
  getSupabaseServer: vi.fn(),
}))

vi.mock('@/lib/server-auth', () => ({
  requireSessionContext: mocks.requireSessionContext,
  serverCan: mocks.serverCan,
  authErrorResponse: () => null,
  AdminAuthError: class AdminAuthError extends Error {
    status: number
    constructor(message: string, status = 403) {
      super(message)
      this.status = status
    }
  },
}))

vi.mock('@/lib/supabase-server', () => ({
  getSupabaseServer: mocks.getSupabaseServer,
}))

vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => ({ rpc: mocks.rpc }),
  ServiceRoleConfigError: class ServiceRoleConfigError extends Error {},
}))

import { POST as membersPost } from '@/app/api/organization/members/route'
import { POST as integrityPost } from '@/app/api/db/integrity/route'

const post = (url: string, body: unknown) =>
  new Request(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('POST /api/organization/members', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue({ sessionId: 'sessao', userId: 1, organizationId: 'org-1', user: {}, environment: 'test' })
    mocks.getSupabaseServer.mockResolvedValue({ rpc: mocks.rpc })
  })

  it('responde 403 sem members.manage ao convidar', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const res = await membersPost(post('/api/organization/members', { action: 'invite', email: 'x@y.com', role: 'lawyer' }))
    expect(res.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('lista os membros com permissão', async () => {
    mocks.serverCan.mockResolvedValue(true)
    mocks.rpc.mockResolvedValue({ data: { success: true, organization_id: 'org-1', members: [{ user_id: 1 }] }, error: null })
    const res = await membersPost(post('/api/organization/members', { action: 'list' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true, organization_id: 'org-1' })
    expect(mocks.rpc).toHaveBeenCalledWith('app_org_members', expect.objectContaining({ p_session_id: 'sessao' }))
  })

  it('valida e-mail/cargo antes de chamar a RPC', async () => {
    mocks.serverCan.mockResolvedValue(true)
    const res = await membersPost(post('/api/organization/members', { action: 'invite', email: '', role: 'lawyer' }))
    expect(res.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

describe('POST /api/db/integrity', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue({ sessionId: 'sessao', userId: 1, organizationId: 'org-1', user: {}, environment: 'test' })
    mocks.getSupabaseServer.mockResolvedValue({ rpc: mocks.rpc })
  })

  it('responde 403 sem settings.read', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const res = await integrityPost(post('/api/db/integrity', { stage: 'tables' }))
    expect(res.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('devolve o relatório da etapa', async () => {
    mocks.serverCan.mockResolvedValue(true)
    mocks.rpc.mockResolvedValue({ data: { success: true, stage: 'tables', data: { tables_total: 63, tables_without_rls: 0 } }, error: null })
    const res = await integrityPost(post('/api/db/integrity', { stage: 'tables' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true, stage: 'tables' })
    expect(mocks.rpc).toHaveBeenCalledWith('app_integrity_report', { p_stage: 'tables' })
  })
})
