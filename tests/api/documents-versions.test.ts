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

import { POST } from '@/app/api/documents/templates/[id]/versions/route'

const TEMPLATE_ID = 'd3f06d52-ea4f-4874-89ca-6d2e5c210c52'

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: false },
  organizationId: 'org-demo',
}

const call = (id: string, body: unknown) =>
  POST(
    new Request(`http://localhost/api/documents/templates/${id}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  )

describe('POST /api/documents/templates/[id]/versions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue(ctx)
    mocks.serverCan.mockResolvedValue(true)
  })

  it('nega sem doc_templates.create', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const response = await call(TEMPLATE_ID, { storagePath: 'drive://91235717-11fa-4782-89ae-d8118e15d530' })
    expect(response.status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('rejeita id de modelo invalido', async () => {
    const response = await call('invalido', {})
    expect(response.status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('exige arquivo no Acervo antes de consultar o banco', async () => {
    const response = await call(TEMPLATE_ID, { storagePath: 'templates/arquivo.docx' })
    expect(response.status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('rejeita variavel fora do catalogo antes de gravar', async () => {
    const response = await call(TEMPLATE_ID, {
      storagePath: 'drive://91235717-11fa-4782-89ae-d8118e15d530',
      tags: [{ tag: 'x', sourceKey: 'nao.existe' }],
    })
    expect(response.status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
  })
})
