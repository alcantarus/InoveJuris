import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { driveFileId } from '@/lib/documents/acervo'
import { logAccessAudit } from '@/lib/access-audit'

export const runtime = 'nodejs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/** Vincula o arquivo salvo no Acervo ao documento gerado. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const origin = request.headers.get('origin')
    if (origin && origin !== new URL(request.url).origin) return fail('Origem invalida.', 403)

    const ctx = await requireSessionContext()
    if (!ctx.organizationId) return fail('Sessao sem organizacao ativa.', 403)
    if (!(await serverCan(ctx, 'doc_generation.create'))) return fail('Acesso negado.', 403)

    const { id } = await params
    if (!UUID_RE.test(id)) return fail('Documento invalido.')

    const body = await request.json().catch(() => ({}))
    const storagePath = typeof body.storagePath === 'string' ? body.storagePath.trim() : ''
    const fileId = driveFileId(storagePath)
    if (!fileId) return fail('Arquivo do Acervo invalido.')

    const admin = createServiceRoleClient()

    const { data: document } = await admin
      .from('generated_documents')
      .select('id, client_id, status')
      .eq('id', id)
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    if (!document) return fail('Documento nao encontrado.', 404)

    const { data: file } = await admin
      .from('files')
      .select('id, organization_id, environment, status, client_id')
      .eq('id', fileId)
      .maybeSingle()
    if (
      !file ||
      file.organization_id !== ctx.organizationId ||
      file.environment !== ctx.environment ||
      file.status !== 'active'
    ) {
      return fail('Arquivo nao encontrado no Acervo.', 404)
    }
    if (document.client_id && file.client_id && Number(file.client_id) !== Number(document.client_id)) {
      return fail('O arquivo pertence a outro cliente.', 409)
    }

    const { error } = await admin
      .from('generated_documents')
      .update({ storage_path: storagePath, status: 'attached' })
      .eq('id', id)
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
    if (error) return fail('Nao foi possivel vincular o arquivo ao documento.', 500)

    await logAccessAudit({
      action: 'DOCUMENT_ATTACH',
      resource: 'generated_documents',
      resourceId: id,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId: ctx.organizationId,
      ok: true,
      meta: { file_id: fileId },
    })

    return NextResponse.json({ success: true, storagePath })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[documents/attach]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao vincular o arquivo.', 500)
  }
}
