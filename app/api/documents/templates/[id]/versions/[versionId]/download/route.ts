import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { loadTemplateFromAcervo } from '@/lib/documents/acervo'
import { DOCX_MIME } from '@/lib/documents/render'
import { UUID_RE } from '@/lib/documents/template-versions'
import { documentErrorResponse, jsonFail, requireDocumentRoute } from '@/lib/documents/http'
import { logAccessAudit } from '@/lib/access-audit'

export const runtime = 'nodejs'

/**
 * Baixa o DOCX de uma versão do modelo (permissão checada, escopo da
 * sessão). É como o editor relê uma versão existente sem reenviar o Word.
 * Nunca link direto do Drive.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  try {
    const gate = await requireDocumentRoute(request, {
      permission: 'doc_templates.read',
      rateKey: 'template-version-download',
      rateMax: 30,
    })
    if ('response' in gate) return gate.response
    const ctx = gate.ctx

    const { id, versionId } = await params
    if (!UUID_RE.test(id) || !UUID_RE.test(versionId)) return jsonFail('Modelo ou versão inválida.')

    const admin = createServiceRoleClient()
    const { data: version } = await admin
      .from('document_template_versions')
      .select('id, version, storage_path, sha256')
      .eq('id', versionId)
      .eq('template_id', id)
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    if (!version) return jsonFail('Versão não encontrada.', 404)

    const { data: template } = await admin
      .from('document_templates')
      .select('id, name')
      .eq('id', id)
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()

    const loaded = await loadTemplateFromAcervo({
      storagePath: String(version.storage_path || ''),
      organizationId: ctx.organizationId as string,
      environment: ctx.environment,
      expectedSha256: version.sha256,
    })

    await logAccessAudit({
      action: 'DOCUMENT_TEMPLATE_VERSION_DOWNLOAD',
      resource: 'document_template_versions',
      resourceId: versionId,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId: ctx.organizationId as string,
      ok: true,
      meta: { template_id: id, version: version.version },
    })

    const fileName = `${String(template?.name ?? 'modelo')} - v${version.version}.docx`
    return new NextResponse(new Uint8Array(loaded.buffer), {
      status: 200,
      headers: {
        'Content-Type': DOCX_MIME,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    const response = documentErrorResponse(error)
    if (response) return response
    console.error('[documents/templates/download]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao baixar o modelo.', 500)
  }
}
