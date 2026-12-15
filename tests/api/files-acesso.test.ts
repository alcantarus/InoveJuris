import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSessionContext: vi.fn(),
  serverCan: vi.fn(),
  from: vi.fn(),
  download: vi.fn(),
  trash: vi.fn(),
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
  createServiceRoleClient: () => ({ from: mocks.from }),
  ServiceRoleConfigError: class ServiceRoleConfigError extends Error {},
}))

vi.mock('@/lib/files/drive', () => ({
  driveConfigFromEnv: () => ({ clientEmail: 'x@y.z', privateKey: 'k', rootFolderId: 'r' }),
  getAccessToken: async () => 'token',
  downloadFromDrive: mocks.download,
  trashOnDrive: mocks.trash,
}))

import { DELETE, GET } from '@/app/api/files/[id]/route'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = { sessionId: 's', environment: 'test', userId: 2, user: { id: 2 }, organizationId: 'org-1' }
const params = { params: Promise.resolve({ id: ID }) }

function linha(over: Record<string, unknown> = {}) {
  return {
    id: ID,
    organization_id: 'org-1',
    environment: 'test',
    module: 'clientes',
    name: 'procuracao.pdf',
    mime: 'application/pdf',
    size: 10,
    drive_file_id: 'drive-1',
    status: 'active',
    ...over,
  }
}

function cadeia(resultado: any) {
  const q: any = { then: (ok: any, no: any) => Promise.resolve(resultado).then(ok, no) }
  for (const m of ['select', 'eq', 'update']) q[m] = vi.fn(() => q)
  q.maybeSingle = vi.fn(async () => resultado)
  return q
}

describe('/api/files/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSessionContext.mockResolvedValue(ctx)
    mocks.serverCan.mockResolvedValue(true)
    mocks.from.mockReturnValue(cadeia({ data: linha(), error: null }))
  })

  it('não entrega arquivo de outra organização (404, sem revelar existência)', async () => {
    mocks.from.mockReturnValue(cadeia({ data: linha({ organization_id: 'org-2' }), error: null }))
    const res = await GET(new Request('http://localhost/api/files/' + ID), params)
    expect(res.status).toBe(404)
    expect(mocks.download).not.toHaveBeenCalled()
  })

  it('exige permissão do módulo de origem (403)', async () => {
    mocks.serverCan.mockResolvedValue(false)
    const res = await GET(new Request('http://localhost/api/files/' + ID), params)
    expect(res.status).toBe(403)
    expect(mocks.download).not.toHaveBeenCalled()
  })

  it('transmite o arquivo quando autorizado', async () => {
    mocks.download.mockResolvedValue(new Response('conteudo', { status: 200 }))
    const res = await GET(new Request('http://localhost/api/files/' + ID), params)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await res.text()).toBe('conteudo')
  })

  it('exclusão envia à lixeira e baixa o índice', async () => {
    mocks.trash.mockResolvedValue(undefined)
    const res = await DELETE(new Request('http://localhost/api/files/' + ID, { method: 'DELETE' }), params)
    expect(res.status).toBe(200)
    expect(mocks.trash).toHaveBeenCalledWith('drive-1', 'token')
  })
})
