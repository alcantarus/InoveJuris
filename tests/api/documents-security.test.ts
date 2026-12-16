import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSessionContext: vi.fn(),
  serverCan: vi.fn(),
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
    authErrorResponse: (error: unknown) =>
      error instanceof AdminAuthError
        ? new Response(JSON.stringify({ success: false, error: error.message }), {
            status: error.status,
            headers: { 'Content-Type': 'application/json' },
          })
        : null,
  }
})

vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => ({ from: mocks.from }),
  ServiceRoleConfigError: class ServiceRoleConfigError extends Error {},
}))

vi.mock('@/lib/access-audit', () => ({ logAccessAudit: vi.fn() }))

import { POST } from '@/app/api/documents/templates/[id]/publish/route'

const TEMPLATE_ID = 'd3f06d52-ea4f-4874-89ca-6d2e5c210c52'
const VERSION_ID = 'f7a209f7-f32d-4ef6-b38e-ebad64921d06'

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: false },
  organizationId: 'org-demo',
}

const call = (id: string, body: unknown) =>
  POST(
    new Request(`http://localhost/api/documents/templates/${id}/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  )

describe('POST /api/documents/templates/[id]/publish', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue(ctx)
    mocks.serverCan.mockResolvedValue(true)
  })

  it('nega sem doc_templates.update e nao consulta o banco', async () => {
    mocks.serverCan.mockResolvedValue(false)

    const response = await call(TEMPLATE_ID, { versionId: VERSION_ID })

    expect(response.status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('rejeita modelo e versao com id invalido', async () => {
    expect((await call('invalido', { versionId: VERSION_ID })).status).toBe(400)
    expect((await call(TEMPLATE_ID, { versionId: 'x' })).status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('nao encontra modelo de outra organizacao e escopa por organizacao + ambiente', async () => {
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      maybeSingle: vi.fn(async () => ({ data: null, error: null })),
    }
    mocks.from.mockReturnValue(query)

    const response = await call(TEMPLATE_ID, { versionId: VERSION_ID })

    expect(response.status).toBe(404)
    expect(query.eq).toHaveBeenCalledWith('organization_id', 'org-demo')
    expect(query.eq).toHaveBeenCalledWith('environment', 'test')
    expect(query.eq).not.toHaveBeenCalledWith('environment', 'production')
  })

  it('respeita sessao sem organizacao ativa', async () => {
    mocks.requireSessionContext.mockResolvedValue({ ...ctx, organizationId: null })

    const response = await call(TEMPLATE_ID, { versionId: VERSION_ID })

    expect(response.status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
  })
})
