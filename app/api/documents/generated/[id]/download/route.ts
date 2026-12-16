import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { loadTemplateFromAcervo } from '@/lib/documents/acervo'
import { DOCX_MIME, renderTemplate } from '@/lib/documents/render'
import { converterFromEnv } from '@/lib/documents/converter'
import { PDF_MIME } from '@/lib/documents/acervo-save'
import { ACERVO_META_KEY, acervoMetaFromSnapshot } from '@/lib/documents/service'
import { DocumentTemplateError } from '@/lib/documents/types'
import { documentErrorResponse, jsonFail } from '@/lib/documents/http'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { logAccessAudit } from '@/lib/access-audit'

export const runtime = 'nodejs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Download do documento gerado (DOCX reemitido do snapshot, ou PDF
 * convertido na hora). E o caminho com permissao checada que substitui
 * qualquer link direto do Drive: quem nao tem documents.read na
 * organizacao/ambiente da sessao nao baixa, mesmo conhecendo o id.
 * GET /api/documents/generated/[id]/download?format=docx|pdf
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireSessionContext()
    if (!ctx.organizationId) return jsonFail('Sessão sem organização ativa.', 403)
    if (!(await serverCan(ctx, 'documents.read'))) return jsonFail('Acesso negado.', 403)

    const limit = rateLimit(`documents:download:${ctx.userId}:${getClientIp(request)}`, 60, 60_000)
    if (!limit.ok) return jsonFail('Muitos downloads em pouco tempo. Aguarde um minuto.', 429)

    const { id } = await params
    if (!UUID_RE.test(id)) return jsonFail('Documento inválido.')
    const format = new URL(request.url).searchParams.get('format') === 'pdf' ? 'pdf' : 'docx'

    const admin = createServiceRoleClient()
    const { data: row } = await admin
      .from('generated_documents')
      .select('id, template_version_id, sha256, data_snapshot, client_id')
      .eq('id', id)
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    if (!row) return jsonFail('Documento não encontrado.', 404)

    const { data: version } = await admin
      .from('document_template_versions')
      .select('id, version, storage_path, sha256')
      .eq('id', row.template_version_id)
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    if (!version) return jsonFail('Versão do documento não encontrada.', 404)

    const loaded = await loadTemplateFromAcervo({
      storagePath: String(version.storage_path || ''),
      organizationId: ctx.organizationId,
      environment: ctx.environment,
      expectedSha256: version.sha256,
    })

    const snapshot = (row.data_snapshot ?? {}) as Record<string, unknown>
    const meta = acervoMetaFromSnapshot(snapshot)
    const { [ACERVO_META_KEY]: _meta, ...renderData } = snapshot
    const { buffer: docx } = renderTemplate({ template: loaded.buffer, data: renderData })

    const baseName = meta?.fileName || `documento-${id.slice(0, 8)}`
    let buffer: Buffer = docx
    let mime = DOCX_MIME
    if (format === 'pdf') {
      buffer = await converterFromEnv().toPdf({ docx, fileName: `${baseName}.docx` })
      mime = PDF_MIME
    }

    await logAccessAudit({
      action: 'DOCUMENT_DOWNLOAD',
      resource: 'generated_documents',
      resourceId: id,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId: ctx.organizationId,
      ok: true,
      meta: { format },
    })

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${baseName}.${format}`)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    const response = documentErrorResponse(error)
    if (response) return response
    if (error instanceof DocumentTemplateError) {
      return NextResponse.json(
        { success: false, error: error.message, issues: error.issues },
        { status: 400 }
      )
    }
    console.error('[documents/download]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao baixar o documento.', 500)
  }
}
