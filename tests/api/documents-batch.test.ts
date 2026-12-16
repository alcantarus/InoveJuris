import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSessionContext: vi.fn(),
  serverCan: vi.fn(),
  checkReadiness: vi.fn(),
  generateBatch: vi.fn(),
  retryAcervoSave: vi.fn(),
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

vi.mock('@/lib/rate-limit', () => ({
  getClientIp: () => '127.0.0.1',
  rateLimit: () => ({ ok: true, resetAt: Date.now() + 60_000 }),
}))

vi.mock('@/lib/documents/batch', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/documents/batch')>()
  return {
    ...original,
    checkReadiness: mocks.checkReadiness,
    generateBatch: mocks.generateBatch,
    retryAcervoSave: mocks.retryAcervoSave,
  }
})

import { POST as readiness } from '@/app/api/documents/readiness/route'
import { POST as generateBatchRoute } from '@/app/api/documents/generate-batch/route'
import { POST as retryAcervo } from '@/app/api/documents/generated/[id]/retry-acervo/route'

const TEMPLATE_ID = 'd3f06d52-ea4f-4874-89ca-6d2e5c210c52'
const DOCUMENT_ID = 'f7a209f7-f32d-4ef6-b38e-ebad64921d06'

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: false },
  organizationId: 'org-demo',
}

const call = (handler: any, path: string, body: unknown, headers: Record<string, string> = {}) =>
  handler(
    new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  )

describe('rotas de lote de documentos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue(ctx)
    mocks.serverCan.mockResolvedValue(true)
  })

  it('readiness nega sem doc_generation.create e origem invalida', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const denied = await call(readiness, '/api/documents/readiness', {
      items: [{ templateId: TEMPLATE_ID, clientId: 10 }],
    })
    expect(denied.status).toBe(403)
    expect(mocks.checkReadiness).not.toHaveBeenCalled()

    mocks.serverCan.mockResolvedValue(true)
    const badOrigin = await call(
      readiness,
      '/api/documents/readiness',
      { items: [{ templateId: TEMPLATE_ID, clientId: 10 }] },
      { origin: 'http://outro-site.example' }
    )
    expect(badOrigin.status).toBe(403)
  })

  it('readiness devolve o contrato fixo', async () => {
    mocks.checkReadiness.mockResolvedValue({
      items: [
        {
          index: 0,
          ready: true,
          pendencies: [],
          missingTags: [],
          fileNameSuggestion: 'Procuracao - Maria Silva',
        },
      ],
    })
    const response = await call(readiness, '/api/documents/readiness', {
      items: [{ templateId: TEMPLATE_ID, clientId: 10 }],
    })
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.items[0].fileNameSuggestion).toBe('Procuracao - Maria Silva')
    expect(mocks.serverCan).toHaveBeenCalledWith(ctx, 'doc_generation.create')
  })

  it('generate-batch rejeita lote acima do limite antes do servico', async () => {
    const response = await call(generateBatchRoute, '/api/documents/generate-batch', {
      items: Array.from({ length: 101 }, () => ({ templateId: TEMPLATE_ID, clientId: 10 })),
      format: 'docx',
      saveToAcervo: true,
    })
    expect(response.status).toBe(400)
    expect(mocks.generateBatch).not.toHaveBeenCalled()
  })

  it('generate-batch devolve batchId e resultados', async () => {
    mocks.generateBatch.mockResolvedValue({
      batchId: 'lote-1',
      results: [
        {
          index: 0,
          status: 'generated',
          generatedDocumentId: DOCUMENT_ID,
          fileName: 'Procuracao - Maria Silva.docx',
          files: [],
          missingTags: [],
          acervoStatus: 'saved',
        },
      ],
    })
    const response = await call(generateBatchRoute, '/api/documents/generate-batch', {
      items: [{ templateId: TEMPLATE_ID, clientId: 10 }],
      format: 'both',
      saveToAcervo: true,
    })
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.batchId).toBe('lote-1')
    expect(mocks.generateBatch).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ format: 'both', saveToAcervo: true }),
      { canEditClients: true }
    )
  })

  it('retry-acervo valida id e devolve o item', async () => {
    const invalid = await retryAcervo(
      new Request('http://localhost/api/documents/generated/x/retry-acervo', { method: 'POST' }),
      { params: Promise.resolve({ id: 'x' }) }
    )
    expect(invalid.status).toBe(400)
    expect(mocks.retryAcervoSave).not.toHaveBeenCalled()

    mocks.retryAcervoSave.mockResolvedValue({
      index: 0,
      status: 'generated',
      generatedDocumentId: DOCUMENT_ID,
      files: [],
      missingTags: [],
      acervoStatus: 'saved',
    })
    const response = await retryAcervo(
      new Request(`http://localhost/api/documents/generated/${DOCUMENT_ID}/retry-acervo`, {
        method: 'POST',
      }),
      { params: Promise.resolve({ id: DOCUMENT_ID }) }
    )
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.acervoStatus).toBe('saved')
  })
})
