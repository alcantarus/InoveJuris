import { NextResponse } from 'next/server'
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

function errorResponse(error: unknown) {
  if (error instanceof AdminAuthError) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }
  if (error instanceof StorageConfigError) {
    return NextResponse.json({ error: error.message }, { status: 503 })
  }
  console.error('[storage/remove]', error)
  return NextResponse.json({ error: 'Falha ao remover o arquivo.' }, { status: 500 })
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}))

    if (!isStorageBucket(body?.bucket)) {
      throw new AdminAuthError('Bucket inválido.', 400)
    }
    const bucket = body.bucket

    let path = normalizeStoragePath(body?.path ?? body?.url, bucket)
    if (!path) {
      throw new AdminAuthError('Caminho inválido.', 400)
    }

    const ctx = await authorizeStoragePath(bucket, path, 'delete')
    path = withOrganizationPrefix(path, ctx.organizationId)

    const client = getStorageServiceClient()
    const { error } = await client.storage.from(bucket).remove([path])

    if (error) throw new Error(error.message)

    await logAccessAudit({
      action: 'DELETE',
      resource: `storage:${bucket}`,
      resourceId: path,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId: ctx.organizationId || null,
      ok: true,
      meta: { bucket },
    })

    return NextResponse.json({ removed: true, bucket, path })
  } catch (error) {
    return errorResponse(error)
  }
}
