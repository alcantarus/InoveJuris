import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { logAccessAudit } from '@/lib/access-audit'

export const runtime = 'nodejs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/**
 * Publica uma versao do modelo e aposenta a anterior.
 * O indice unico (template_id, environment) where status='published' garante
 * no banco que no maximo uma fica ativa.
 */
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
    const organizationId = ctx.organizationId

    const { data: template } = await admin
      .from('document_templates')
      .select('id')
      .eq('id', id)
      .eq('organization_id', organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    if (!template) return fail('Modelo nao encontrado.', 404)

    const { data: version } = await admin
      .from('document_template_versions')
      .select('id, version, status, sha256')
      .eq('id', versionId)
      .eq('template_id', id)
      .eq('organization_id', organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    if (!version) return fail('Versao nao encontrada.', 404)
    if (version.status === 'retired') return fail('Versao retirada nao pode ser publicada.', 409)
    if (version.status === 'published') {
      return NextResponse.json({ success: true, version: { id: version.id, version: version.version } })
    }
    if (!version.sha256) return fail('Versao sem hash de integridade.', 409)

    // Aposenta primeiro: se a publicacao falhar, nao ficam duas ativas
    // (o indice unico tambem impediria), e o operador pode tentar de novo.
    const { error: retireError } = await admin
      .from('document_template_versions')
      .update({ status: 'retired' })
      .eq('template_id', id)
      .eq('organization_id', organizationId)
      .eq('environment', ctx.environment)
      .eq('status', 'published')
    if (retireError) return fail('Nao foi possivel aposentar a versao atual.', 500)

    const { data: published, error } = await admin
      .from('document_template_versions')
      .update({ status: 'published', approved_by: ctx.userId, approved_at: new Date().toISOString() })
      .eq('id', versionId)
      .eq('template_id', id)
      .eq('organization_id', organizationId)
      .eq('environment', ctx.environment)
      .in('status', ['draft', 'review'])
      .select('id, version, storage_path')
      .maybeSingle()

    if (error || !published) return fail('Nao foi possivel publicar a versao.', 409)

    // Compatibilidade com a tela atual, que le file_url.
    await admin
      .from('document_templates')
      .update({ file_url: published.storage_path })
      .eq('id', id)
      .eq('organization_id', organizationId)
      .eq('environment', ctx.environment)

    await logAccessAudit({
      action: 'DOCUMENT_TEMPLATE_PUBLISH',
      resource: 'document_template_versions',
      resourceId: versionId,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId,
      ok: true,
      meta: { template_id: id, version: published.version },
    })

    return NextResponse.json({ success: true, version: published })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[documents/templates/publish]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao publicar a versao.', 500)
  }
}
