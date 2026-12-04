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

const EXPIRES_IN_SECONDS = 60 * 60

function errorResponse(error: unknown) {
  if (error instanceof AdminAuthError) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }
  if (error instanceof StorageConfigError) {
    return NextResponse.json({ error: error.message }, { status: 503 })
  }
  console.error('[storage/signed-url]', error)
  return NextResponse.json({ error: 'Falha ao gerar URL assinada.' }, { status: 500 })
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url)
    const bucketRaw = url.searchParams.get('bucket')

    if (!isStorageBucket(bucketRaw)) {
      throw new AdminAuthError('Bucket inválido.', 400)
    }
    const bucket = bucketRaw

    let path = normalizeStoragePath(
      url.searchParams.get('path') ?? url.searchParams.get('url'),
      bucket
    )

    if (!path) {
      throw new AdminAuthError('Caminho inválido.', 400)
    }

    const ctx = await authorizeStoragePath(bucket, path, 'read')
    path = withOrganizationPrefix(path, ctx.organizationId)

    const client = getStorageServiceClient()
    const { data, error } = await client.storage
      .from(bucket)
      .createSignedUrl(path, EXPIRES_IN_SECONDS)

    if (error || !data?.signedUrl) {
      throw new Error(error?.message || 'URL assinada não retornada.')
    }

    await logAccessAudit({
      action: 'ACCESS_DOWNLOAD_URL',
      resource: `storage:${bucket}`,
      resourceId: path,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId: ctx.organizationId || null,
      ok: true,
      meta: { bucket, redirect: url.searchParams.get('redirect') === '1' },
    })

    if (url.searchParams.get('redirect') === '1') {
      // A URL assinada expira; não guardar redirect com localização sensível.
      return NextResponse.redirect(data.signedUrl, {
        status: 302,
        headers: { 'Cache-Control': 'private, no-store' },
      })
    }

    return NextResponse.json({
      bucket,
      path,
      signedUrl: data.signedUrl,
      expiresIn: EXPIRES_IN_SECONDS,
    }, {
      headers: { 'Cache-Control': 'private, max-age=300, must-revalidate' },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
