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

import { GET } from '@/app/api/documents/generated/route'

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: false },
  organizationId: 'org-demo',
}

function chain(result: unknown) {
  const query: any = { then: (ok: any, no: any) => Promise.resolve(result).then(ok, no) }
  for (const method of ['select', 'eq', 'in', 'order', 'limit']) {
    query[method] = vi.fn(() => query)
  }
  return query
}

const request = (query = '') =>
  new Request(`http://localhost/api/documents/generated${query}`)

describe('GET /api/documents/generated', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue(ctx)
    mocks.serverCan.mockResolvedValue(true)
  })

  it('nega sem documents.read e nao consulta o banco', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const response = await GET(request())
    expect(response.status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('rejeita clientId invalido', async () => {
    const response = await GET(request('?clientId=abc'))
    expect(response.status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('lista escopado por organizacao e ambiente e rotula o modelo', async () => {
    const documents = chain({
      data: [{
        id: 'doc-1',
        template_version_id: 'version-1',
        client_id: 10,
        sha256: 'a'.repeat(64),
        size: 123,
        missing_tags: [],
        status: 'generated',
        created_at: '2026-12-15T12:00:00Z',
      }],
      error: null,
    })
    const versions = chain({ data: [{ id: 'version-1', template_id: 'template-1', version: 3 }], error: null })
    const templates = chain({ data: [{ id: 'template-1', name: 'Contrato' }], error: null })

    mocks.from.mockImplementation((table: string) => {
      if (table === 'generated_documents') return documents
      if (table === 'document_template_versions') return versions
      return templates
    })

    const response = await GET(request())
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.documents[0].template_label).toBe('Contrato · v3')
    expect(documents.eq).toHaveBeenCalledWith('organization_id', 'org-demo')
    expect(documents.eq).toHaveBeenCalledWith('environment', 'test')
    expect(versions.eq).toHaveBeenCalledWith('organization_id', 'org-demo')
    expect(versions.eq).toHaveBeenCalledWith('environment', 'test')
  })
})
