import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { logAccessAudit } from '@/lib/access-audit'

export const runtime = 'nodejs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/** Envia um rascunho para revisao. A publicacao continua na rota publish. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const origin = request.headers.get('origin')
    if (origin && origin !== new URL(request.url).origin) return fail('Origem invalida.', 403)

    const ctx = await requireSessionContext()
    if (!ctx.organizationId) return fail('Sessao sem organizacao ativa.', 403)
    if (!(await serverCan(ctx, 'doc_templates.update'))) return fail('Acesso negado.', 403)

    const { id } = await params
    if (!UUID_RE.test(id)) return fail('Modelo invalido.')

    const body = await request.json().catch(() => ({}))
    const versionId = typeof body.versionId === 'string' ? body.versionId.trim() : ''
    if (!UUID_RE.test(versionId)) return fail('Versao invalida.')

    const admin = createServiceRoleClient()
    const { data, error } = await admin
      .from('document_template_versions')
      .update({ status: 'review' })
      .eq('id', versionId)
      .eq('template_id', id)
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .eq('status', 'draft')
      .select('id, version, status')
      .maybeSingle()

    if (error || !data) return fail('Nao foi possivel enviar a versao para revisao.', 409)

    await logAccessAudit({
      action: 'DOCUMENT_TEMPLATE_REVIEW',
      resource: 'document_template_versions',
      resourceId: versionId,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId: ctx.organizationId,
      ok: true,
      meta: { template_id: id, version: data.version },
    })

    return NextResponse.json({ success: true, version: data })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[documents/templates/review]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao enviar para revisao.', 500)
  }
}
