import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSessionContext: vi.fn(),
  requireSuperadminContext: vi.fn(),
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
    requireSuperadminContext: mocks.requireSuperadminContext,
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

import { POST } from '@/app/api/multiarea/catalogo/route'
import { AdminAuthError } from '@/lib/server-auth'

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: true },
  organizationId: 'org-1',
}

const post = (body: unknown) =>
  new Request('http://localhost/api/multiarea/catalogo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

function cadeiaLista(resultado: any) {
  const q: any = {}
  q.select = vi.fn(() => q)
  q.order = vi.fn(() => q)
  q.limit = vi.fn(async () => resultado)
  return q
}

describe('POST /api/multiarea/catalogo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue(ctx)
    mocks.requireSuperadminContext.mockResolvedValue(ctx)
    mocks.serverCan.mockResolvedValue(true)
  })

  it('lista com permissao usando projecao explicita', async () => {
    const q = cadeiaLista({ data: [{ id: 'c1', code: 'penal', name: 'Penal', description: null, state: 'active', display_order: 90 }], error: null })
    mocks.from.mockReturnValue(q)
    const res = await POST(post({ action: 'list' }))
    expect(res.status).toBe(200)
    expect((await res.json()).items).toHaveLength(1)
    const projecao = q.select.mock.calls[0][0]
    expect(projecao).not.toContain('*')
    expect(projecao).toContain('code')
  })

  it('responde 403 na leitura sem settings.read nem users.read', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const res = await POST(post({ action: 'list' }))
    expect(res.status).toBe(403)
  })

  it('responde 403 quando superadmin nao esta na lista autorizada', async () => {
    mocks.requireSuperadminContext.mockResolvedValue({ ...ctx, user: { id: 3, is_superadmin: true } })
    const res = await POST(post({ action: 'create', code: 'novo_item', name: 'Novo', display_order: 1 }))
    expect(res.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('responde 403 quando a sessao nao e de superadmin', async () => {
    mocks.requireSuperadminContext.mockRejectedValue(new AdminAuthError('Acesso restrito a superadministradores.', 403))
    const res = await POST(post({ action: 'create', code: 'novo_item', name: 'Novo', display_order: 1 }))
    expect(res.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('responde 401 sem sessao valida', async () => {
    mocks.requireSessionContext.mockRejectedValue(new AdminAuthError('Sessão inválida.', 401))
    const res = await POST(post({ action: 'list' }))
    expect(res.status).toBe(401)
  })

  it('valida codigo antes de chamar a RPC', async () => {
    const res = await POST(post({ action: 'create', code: 'Código Inválido', name: 'Novo' }))
    expect(res.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('cria usando sessao e ambiente do contexto, ignorando o corpo', async () => {
    mocks.rpc.mockResolvedValue({ data: { success: true, id: 'c1', code: 'novo_item' }, error: null })
    const res = await POST(post({ action: 'create', code: 'novo_item', name: 'Novo', display_order: 5, environment: 'production', organization_id: 'outra' }))
    expect(res.status).toBe(201)
    expect(mocks.rpc).toHaveBeenCalledWith('app_multiarea_catalog_create', {
      p_session_id: 'sessao-1',
      p_environment: 'test',
      p_code: 'novo_item',
      p_name: 'Novo',
      p_description: null,
      p_display_order: 5,
    })
  })

  it('mapeia codigo duplicado da RPC para 409', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '23505', message: 'duplicate key' } })
    const res = await POST(post({ action: 'create', code: 'novo_item', name: 'Novo' }))
    expect(res.status).toBe(409)
  })

  it('exige motivo na desativacao', async () => {
    const res = await POST(post({ action: 'deactivate', catalog_id: '99000000-0000-4000-9000-000000000001', reason: 'x' }))
    expect(res.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('desativa pela RPC com motivo valido', async () => {
    mocks.rpc.mockResolvedValue({ data: { success: true }, error: null })
    const res = await POST(post({ action: 'deactivate', catalog_id: '99000000-0000-4000-9000-000000000001', reason: 'Área descontinuada' }))
    expect(res.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith('app_multiarea_catalog_deactivate', expect.objectContaining({
      p_catalog_id: '99000000-0000-4000-9000-000000000001',
      p_reason: 'Área descontinuada',
      p_environment: 'test',
    }))
  })
})
