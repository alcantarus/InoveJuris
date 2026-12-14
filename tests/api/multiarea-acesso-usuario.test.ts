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

import { POST } from '@/app/api/multiarea/acesso-usuario/route'

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: true },
  organizationId: 'org-demo',
}

const post = (body: unknown) =>
  new Request('http://localhost/api/multiarea/acesso-usuario', {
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

describe('POST /api/multiarea/acesso-usuario', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue(ctx)
    mocks.serverCan.mockResolvedValue(true)
  })

  it('responde 403 na leitura sem users.read', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const res = await POST(post({ action: 'get', user_id: 10 }))
    expect(res.status).toBe(403)
  })

  it('responde 404 quando o membro nao pertence a organizacao ativa', async () => {
    mocks.from.mockReturnValue(cadeia({ data: null, error: null }))
    const res = await POST(post({ action: 'get', user_id: 10 }))
    expect(res.status).toBe(404)
  })

  it('recusa organizacao selecionada diferente da sessao antes de consultar o banco', async () => {
    const res = await POST(post({ action: 'get', user_id: 10, organization_id: 'outra-org' }))
    expect(res.status).toBe(409)
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('devolve modo default selected e grants quando nao ha linha de acesso', async () => {
    mocks.from.mockImplementation((tabela: string) => {
      if (tabela === 'user_organizations') return cadeia({ data: { id: 'm1', user_id: 10, role_key: 'lawyer' }, error: null })
      if (tabela === 'organization_member_area_access') return cadeia({ data: null, error: null })
      if (tabela === 'organization_member_area_grants') return cadeia({ data: [{ law_area_id: 3 }], error: null })
      if (tabela === 'law_areas') return cadeia({ data: [{ id: 3, name: 'Trabalho', is_enabled: true, catalog_area_id: 'c1' }], error: null })
      return cadeia({ data: [{ id: 'c1', code: 'trabalho', name: 'Trabalho', state: 'active' }], error: null })
    })
    const res = await POST(post({ action: 'get', user_id: 10 }))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.access_mode).toBe('selected')
    expect(json.granted_area_ids).toEqual([3])
    expect(json.areas[0]).toMatchObject({ id: 3, catalog_code: 'trabalho' })
    expect(json.can_manage).toBe(true)
    expect(JSON.stringify(json)).not.toContain('inssPassword')
  })

  it('nao expoe can_manage para usuario comum', async () => {
    mocks.requireSessionContext.mockResolvedValue({ ...ctx, userId: 10, user: { id: 10, is_superadmin: false } })
    mocks.from.mockImplementation((tabela: string) => {
      if (tabela === 'user_organizations') return cadeia({ data: { id: 'm1', user_id: 10, role_key: 'lawyer' }, error: null })
      if (tabela === 'organization_member_area_access') return cadeia({ data: null, error: null })
      if (tabela === 'organization_member_area_grants') return cadeia({ data: [], error: null })
      if (tabela === 'law_areas') return cadeia({ data: [], error: null })
      return cadeia({ data: [], error: null })
    })
    const res = await POST(post({ action: 'get', user_id: 10 }))
    expect(res.status).toBe(200)
    expect((await res.json()).can_manage).toBe(false)
  })

  it('can_manage depende do ator autenticado, nao do membro editado', async () => {
    mocks.requireSessionContext.mockResolvedValue({ ...ctx, userId: 10, user: { id: 10, is_superadmin: false } })
    mocks.from.mockImplementation((tabela: string) => {
      if (tabela === 'user_organizations') {
        const q: any = { filtros: {} }
        q.select = vi.fn(() => q)
        q.eq = vi.fn((col: string, val: any) => { q.filtros[col] = val; return q })
        q.maybeSingle = vi.fn(async () => ({
          data: q.filtros.user_id === 10 ? { role_key: 'lawyer' } : { id: 'm2', user_id: 20, role_key: 'admin' },
          error: null,
        }))
        return q
      }
      if (tabela === 'organization_member_area_access') return cadeia({ data: null, error: null })
      return cadeia({ data: [], error: null })
    })
    const res = await POST(post({ action: 'get', user_id: 20 }))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.can_manage).toBe(false)
  })

  it('exige members.manage para salvar', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const res = await POST(post({ action: 'save', user_id: 10, access_mode: 'selected', law_area_ids: [3] }))
    expect(res.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('salva modo e grants deduplicados pela RPC atomica', async () => {
    mocks.rpc.mockResolvedValue({ data: { success: true, access_mode: 'selected', granted_count: 2 }, error: null })
    const res = await POST(post({ action: 'save', user_id: 10, access_mode: 'selected', law_area_ids: [3, 3, 4] }))
    expect(res.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith('app_multiarea_member_access_replace', {
      p_session_id: 'sessao-1',
      p_environment: 'test',
      p_user_id: 10,
      p_access_mode: 'selected',
      p_law_area_ids: [3, 4],
    })
  })

  it('all_enabled nao envia lista de areas', async () => {
    mocks.rpc.mockResolvedValue({ data: { success: true, access_mode: 'all_enabled' }, error: null })
    await POST(post({ action: 'save', user_id: 10, access_mode: 'all_enabled', law_area_ids: [3] }))
    expect(mocks.rpc).toHaveBeenCalledWith('app_multiarea_member_access_replace', expect.objectContaining({
      p_access_mode: 'all_enabled',
      p_law_area_ids: [],
    }))
  })

  it('rejeita modo invalido e lista invalida', async () => {
    expect((await POST(post({ action: 'save', user_id: 10, access_mode: 'todos', law_area_ids: [] }))).status).toBe(400)
    expect((await POST(post({ action: 'save', user_id: 10, access_mode: 'selected', law_area_ids: ['x'] }))).status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('mapeia 42501 da RPC para 403', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Acesso negado.' } })
    const res = await POST(post({ action: 'save', user_id: 10, access_mode: 'selected', law_area_ids: [] }))
    expect(res.status).toBe(403)
  })
})
