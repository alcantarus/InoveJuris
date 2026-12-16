import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSessionContext: vi.fn(),
  serverCan: vi.fn(),
  generateDocument: vi.fn(),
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

vi.mock('@/lib/documents/service', () => ({ generateDocument: mocks.generateDocument }))

import { POST } from '@/app/api/documents/generate/route'
import { DocumentTemplateError } from '@/lib/documents/types'

const VERSION_ID = 'f7a209f7-f32d-4ef6-b38e-ebad64921d06'

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: false },
  organizationId: 'org-demo',
}

const call = (body: unknown) =>
  POST(
    new Request('http://localhost/api/documents/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )

describe('POST /api/documents/generate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue(ctx)
    mocks.serverCan.mockResolvedValue(true)
  })

  it('nega sem doc_generation.create', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const response = await call({ templateVersionId: VERSION_ID, clientId: 10 })
    expect(response.status).toBe(403)
    expect(mocks.generateDocument).not.toHaveBeenCalled()
  })

  it('rejeita cliente invalido antes do servico', async () => {
    const response = await call({ templateVersionId: VERSION_ID, clientId: 'x' })
    expect(response.status).toBe(400)
    expect(mocks.generateDocument).not.toHaveBeenCalled()
  })

  it('devolve o DOCX com nome e tags ausentes', async () => {
    mocks.generateDocument.mockResolvedValue({
      documentId: 'doc-1',
      buffer: Buffer.from('docx-fake'),
      missingTags: ['clients.name'],
      fileName: 'Contrato_Maria_15-12-2026.docx',
      templateName: 'Contrato',
      templateVersion: 3,
      templateSha256: 'a'.repeat(64),
      data: {},
    })

    const response = await call({ templateVersionId: VERSION_ID, clientId: 10 })

    expect(response.status).toBe(200)
    expect(response.headers.get('X-Missing-Tags')).toBe('clients.name')
    expect(response.headers.get('Content-Type')).toContain('wordprocessingml.document')
    expect(mocks.generateDocument).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ templateVersionId: VERSION_ID, clientId: 10, mode: 'final' }),
      { canEditClients: true }
    )
  })

  it('mapeia falha de integridade para 409', async () => {
    mocks.generateDocument.mockRejectedValue(
      new DocumentTemplateError('Hash divergente.', [
        { level: 'error', code: 'INTEGRITY_MISMATCH', message: 'Hash divergente.' },
      ])
    )

    const response = await call({ templateVersionId: VERSION_ID, clientId: 10 })
    expect(response.status).toBe(409)
  })
})
