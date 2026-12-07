import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { AdminAuthError } from '@/lib/server-auth'
import { authorizeStoragePath } from '@/lib/storage-policy'
import {
  isStorageBucket,
  normalizeStoragePath,
  getStorageServiceClient,
  withOrganizationPrefix,
  StorageConfigError,
} from '@/lib/storage-server'
import { logAccessAudit } from '@/lib/access-audit'

export const runtime = 'nodejs'

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

// Tipos que o navegador pode interpretar como conteúdo ativo. São rebaixados
// para octet-stream porque o Content-Type vem do cliente e não é confiável.
const ACTIVE_CONTENT_TYPE_RE =
  /^(text\/html|application\/xhtml\+xml|image\/svg\+xml|application\/xml|text\/xml|application\/javascript|text\/javascript|application\/x-javascript|application\/x-shockwave-flash)$/i

function safeContentType(file: File): string {
  const declared = typeof file.type === 'string' ? file.type.trim() : ''
  if (!declared || ACTIVE_CONTENT_TYPE_RE.test(declared)) return 'application/octet-stream'
  return declared
}

function safeExtension(name: string): string {
  const parts = name.split('.')
  if (parts.length < 2) return ''
  const ext = parts.pop() || ''
  return /^[a-zA-Z0-9]{1,8}$/.test(ext) ? `.${ext}` : ''
}

function safeStorageSegment(name: string): string {
  const ext = safeExtension(name)
  const base = ext ? name.slice(0, -ext.length) : name
  const safeBase = base
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120)
  return `${safeBase || 'file'}${ext.toLowerCase()}`
}

function safeStoragePath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((seg) => safeStorageSegment(seg))
    .join('/')
}

function errorResponse(error: unknown) {
  if (error instanceof AdminAuthError) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }
  if (error instanceof StorageConfigError) {
    return NextResponse.json({ error: error.message }, { status: 503 })
  }
  console.error('[storage/upload]', error)
  return NextResponse.json({ error: 'Falha interna no upload.' }, { status: 500 })
}

export async function POST(request: Request) {
  try {
    const form = await request.formData()
    const bucketRaw = form.get('bucket')

    if (!isStorageBucket(bucketRaw)) {
      throw new AdminAuthError('Bucket inválido.', 400)
    }
    const bucket = bucketRaw

    const file = form.get('file')
    if (!(file instanceof File)) {
      throw new AdminAuthError('Arquivo não enviado.', 400)
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new AdminAuthError('Arquivo excede o limite de 10 MB.', 400)
    }

    let path = normalizeStoragePath(form.get('path'), bucket)

    if (bucket === 'client_documents') {
      const clientIdRaw = form.get('clientId')
      if (typeof clientIdRaw !== 'string' || !clientIdRaw.trim()) {
        throw new AdminAuthError('Cliente não informado.', 400)
      }
      const clientId = clientIdRaw.trim()
      const fileName = path || `${randomUUID()}${safeExtension(file.name)}`
      path = fileName.startsWith(`${clientId}/`) ? fileName : `${clientId}/${fileName}`
    } else if (!path) {
      path = `${Date.now()}_${randomUUID()}${safeExtension(file.name)}`
    }

    path = safeStoragePath(path)
    const ctx = await authorizeStoragePath(bucket, path, 'write')
    path = withOrganizationPrefix(path, ctx.organizationId)

    const client = getStorageServiceClient()
    const { error } = await client.storage.from(bucket).upload(path, file, {
      contentType: safeContentType(file),
      upsert: false,
    })

    if (error) throw new Error(error.message)

    await logAccessAudit({
      action: 'UPLOAD',
      resource: `storage:${bucket}`,
      resourceId: path,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId: ctx.organizationId || null,
      ok: true,
      meta: { bucket, size: file.size, contentType: file.type || null },
    })

    return NextResponse.json({ bucket, path })
  } catch (error) {
    return errorResponse(error)
  }
}
