import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSessionContext: vi.fn(),
  serverCan: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}))

vi.mock('@/lib/server-auth', () => {
  class AdminAuthError extends Error {
    status: number
    constructor(message: string, status = 403) {
      super(message)
      this.status = status
    }
  }
  return {
    AdminAuthError,
    requireSessionContext: mocks.requireSessionContext,
    serverCan: mocks.serverCan,
    authErrorResponse: (e: any) =>
      e instanceof AdminAuthError
        ? new Response(JSON.stringify({ success: false, error: e.message }), {
            status: e.status,
            headers: { 'Content-Type': 'application/json' },
          })
        : null,
  }
})

vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => ({ rpc: mocks.rpc, from: mocks.from }),
  ServiceRoleConfigError: class ServiceRoleConfigError extends Error {},
}))

import { POST } from '@/app/api/multiarea/organizacao-areas/route'

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: true },
  organizationId: 'org-demo',
}

const post = (body: unknown) =>
  new Request('http://localhost/api/multiarea/organizacao-areas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

function cadeia(resultado: any) {
  const q: any = { then: (ok: any, no: any) => Promise.resolve(resultado).then(ok, no) }
  for (const m of ['select', 'eq', 'order', 'limit']) q[m] = vi.fn(() => q)
  q.maybeSingle = vi.fn(async () => resultado)
  return q
}

describe('POST /api/multiarea/organizacao-areas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue(ctx)
    mocks.serverCan.mockResolvedValue(true)
  })

  it('lista areas da organizacao e ambiente da sessao', async () => {
    mocks.from.mockImplementation((tabela: string) => {
      if (tabela === 'organizations') return cadeia({ data: { id: 'org-demo', name: 'Demo' }, error: null })
      if (tabela === 'user_organizations') return cadeia({ data: { role_key: 'admin' }, error: null })
      if (tabela === 'law_areas') return cadeia({ data: [{ id: 3, name: 'Trabalho', is_enabled: true }], error: null })
      return cadeia({ data: [{ id: 'c1', code: 'trabalho', name: 'Trabalho', state: 'active', display_order: 60 }], error: null })
    })
    const res = await POST(post({ action: 'list' }))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.environment).toBe('test')
    expect(json.organization).toEqual({ id: 'org-demo', name: 'Demo' })
    expect(json.areas).toHaveLength(1)
    expect(json.can_manage).toBe(true)
  })

  it('responde 403 na leitura sem users.read', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const res = await POST(post({ action: 'list' }))
    expect(res.status).toBe(403)
  })

  it('responde 403 ao habilitar sem members.manage', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const res = await POST(post({ action: 'enable', catalog_id: '99000000-0000-4000-9000-000000000001' }))
    expect(res.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('habilita usando sessao e ambiente do contexto, ignorando o corpo', async () => {
    mocks.rpc.mockResolvedValue({ data: { success: true, law_area_id: 40 }, error: null })
    const res = await POST(post({
      action: 'enable',
      catalog_id: '99000000-0000-4000-9000-000000000001',
      organization_id: 'org-outra',
      environment: 'production',
    }))
    expect(res.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith('app_multiarea_org_area_enable', {
      p_session_id: 'sessao-1',
      p_environment: 'test',
      p_catalog_id: '99000000-0000-4000-9000-000000000001',
    })
  })

  it('valida area antes de desabilitar', async () => {
    const res = await POST(post({ action: 'disable', law_area_id: 'x' }))
    expect(res.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('desabilita pela RPC', async () => {
    mocks.rpc.mockResolvedValue({ data: { success: true, law_area_id: 3 }, error: null })
    const res = await POST(post({ action: 'disable', law_area_id: 3 }))
    expect(res.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith('app_multiarea_org_area_disable', {
      p_session_id: 'sessao-1',
      p_environment: 'test',
      p_law_area_id: 3,
    })
  })

  it('mapeia P0002 da RPC para 404', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'P0002', message: 'Área não encontrada' } })
    const res = await POST(post({ action: 'disable', law_area_id: 999 }))
    expect(res.status).toBe(404)
  })
})
