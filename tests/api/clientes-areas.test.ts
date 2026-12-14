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

import { POST } from '@/app/api/clientes/areas/route'

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: true },
  organizationId: 'org-demo',
}

const post = (body: unknown) =>
  new Request('http://localhost/api/clientes/areas', {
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

describe('POST /api/clientes/areas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue(ctx)
    mocks.serverCan.mockResolvedValue(true)
  })

  it('exige clients.read para ler secoes', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const res = await POST(post({ action: 'sections', client_id: 10 }))
    expect(res.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('le secoes pela RPC com sessao e ambiente do contexto', async () => {
    mocks.rpc.mockResolvedValue({ data: { success: true, sections: [] }, error: null })
    const res = await POST(post({ action: 'sections', client_id: 10, organization_id: 'outra', environment: 'production' }))
    expect(res.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith('app_client_area_sections', {
      p_session_id: 'sessao-1',
      p_environment: 'test',
      p_client_id: 10,
    })
  })

  it('mapeia P0002 da leitura para 404', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'P0002', message: 'Cliente nao encontrado' } })
    const res = await POST(post({ action: 'sections', client_id: 999 }))
    expect(res.status).toBe(404)
  })

  it('valida client_id antes da RPC', async () => {
    const res = await POST(post({ action: 'sections', client_id: 'x' }))
    expect(res.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('exige clients.update para salvar valores', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const res = await POST(post({ action: 'save_values', client_id: 10, law_area_id: 3, fields: [{ field_definition_id: '99000000-0000-4000-8000-000000000201', values: ['x'] }] }))
    expect(res.status).toBe(403)
  })

  it('salva valores pela RPC existente', async () => {
    mocks.rpc.mockResolvedValue({ data: { success: true, saved_value_count: 1 }, error: null })
    const res = await POST(post({
      action: 'save_values', client_id: 10, law_area_id: 3,
      fields: [{ field_definition_id: '99000000-0000-4000-8000-000000000201', values: ['x'] }],
    }))
    expect(res.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith('app_replace_client_area_fields', {
      p_session_id: 'sessao-1',
      p_client_id: 10,
      p_law_area_id: 3,
      p_field_payload: [{ field_definition_id: '99000000-0000-4000-8000-000000000201', values: ['x'] }],
    })
  })

  it('traduz negacao de valor (success=false) para 403', async () => {
    mocks.rpc.mockResolvedValue({ data: { success: false, error: 'Campo não autorizado para edição.' }, error: null })
    const res = await POST(post({
      action: 'save_values', client_id: 10, law_area_id: 3,
      fields: [{ field_definition_id: '99000000-0000-4000-8000-000000000201', values: ['x'] }],
    }))
    expect(res.status).toBe(403)
  })

  it('rejeita payload de campos invalido', async () => {
    const res = await POST(post({ action: 'save_values', client_id: 10, law_area_id: 3, fields: [{ field_definition_id: 'x', values: [] }] }))
    expect(res.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('exige permissao de gestao para listar definicoes', async () => {
    mocks.serverCan.mockResolvedValue(false)
    mocks.requireSessionContext.mockResolvedValue({ ...ctx, user: { id: 3, is_superadmin: false } })
    const res = await POST(post({ action: 'definitions', law_area_id: 3 }))
    expect(res.status).toBe(403)
  })

  it('lista definicoes com projecao explicita e filtros de escopo', async () => {
    mocks.rpc.mockResolvedValue({ data: { sections: [{ law_area_id: 3, can_manage_fields: true }] }, error: null })
    const q = cadeia({ data: [{ id: 'd1', label: 'Campo' }], error: null })
    mocks.from.mockReturnValue(q)
    const res = await POST(post({ action: 'definitions', client_id: 10, law_area_id: 3 }))
    expect(res.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith('app_client_area_sections', {
      p_session_id: 'sessao-1', p_environment: 'test', p_client_id: 10,
    })
    const projecao = q.select.mock.calls[0][0]
    expect(projecao).not.toContain('*')
    expect(q.eq).toHaveBeenCalledWith('organization_id', 'org-demo')
    expect(q.eq).toHaveBeenCalledWith('environment', 'test')
    expect(q.eq).toHaveBeenCalledWith('law_area_id', 3)
  })

  it('nega definicoes de area fora do acesso mesmo com permissao geral de gestao', async () => {
    mocks.requireSessionContext.mockResolvedValue({ ...ctx, user: { id: 23, is_superadmin: false } })
    mocks.rpc.mockResolvedValue({ data: { sections: [{ law_area_id: 4, can_manage_fields: true }] }, error: null })
    const res = await POST(post({ action: 'definitions', client_id: 10, law_area_id: 3 }))
    expect(res.status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('nega definicoes sem permissao de gestao da area', async () => {
    mocks.rpc.mockResolvedValue({ data: { sections: [{ law_area_id: 3, can_manage_fields: false }] }, error: null })
    const res = await POST(post({ action: 'definitions', client_id: 10, law_area_id: 3 }))
    expect(res.status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('mapeia 42501 da exclusao para 403', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Acesso negado.' } })
    const res = await POST(post({ action: 'definition_delete', definition_id: '99000000-0000-4000-8000-000000000201' }))
    expect(res.status).toBe(403)
  })

  it('exige motivo na retirada', async () => {
    const res = await POST(post({ action: 'definition_retire', definition_id: '99000000-0000-4000-8000-000000000201', reason: 'x' }))
    expect(res.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
