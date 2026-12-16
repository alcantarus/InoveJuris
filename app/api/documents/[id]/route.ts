import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { loadTemplateFromAcervo } from '@/lib/documents/acervo'
import { DOCX_MIME, renderTemplate } from '@/lib/documents/render'
import { DocumentTemplateError } from '@/lib/documents/types'
import { logAccessAudit } from '@/lib/access-audit'

export const runtime = 'nodejs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/**
 * Reemite um documento registrado: carrega a versao do modelo no Acervo,
 * renderiza de novo a partir do snapshot gravado e devolve o DOCX com o hash
 * original e o recalculado nos headers. O ZIP pode nao ser byte-identico ao
 * original (metadados de data), por isso X-Hash-Match informa a comparacao.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireSessionContext()
    if (!ctx.organizationId) return fail('Sessao sem organizacao ativa.', 403)
    if (!(await serverCan(ctx, 'documents.read'))) return fail('Acesso negado.', 403)

    const { id } = await params
    if (!UUID_RE.test(id)) return fail('Documento invalido.')

    const admin = createServiceRoleClient()

    const { data: row } = await admin
      .from('generated_documents')
      .select('id, template_version_id, sha256, data_snapshot, client_id')
      .eq('id', id)
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    if (!row) return fail('Documento nao encontrado.', 404)

    const { data: version } = await admin
      .from('document_template_versions')
      .select('id, version, storage_path, sha256')
      .eq('id', row.template_version_id)
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    if (!version) return fail('Versao do documento nao encontrada.', 404)

    const loaded = await loadTemplateFromAcervo({
      storagePath: String(version.storage_path || ''),
      organizationId: ctx.organizationId,
      environment: ctx.environment,
      expectedSha256: version.sha256,
    })

    const { buffer } = renderTemplate({
      template: loaded.buffer,
      data: (row.data_snapshot ?? {}) as Record<string, unknown>,
    })
    const sha256 = createHash('sha256').update(buffer).digest('hex')
    const hashMatch = sha256 === row.sha256

    await logAccessAudit({
      action: 'DOCUMENT_REEMIT',
      resource: 'generated_documents',
      resourceId: id,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId: ctx.organizationId,
      ok: true,
      meta: { registered_sha256: row.sha256, reemitted_sha256: sha256, hash_match: hashMatch },
    })

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': DOCX_MIME,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`reemissao_${id.slice(0, 8)}.docx`)}`,
        'Cache-Control': 'private, no-store',
        'X-Registered-Sha256': String(row.sha256),
        'X-Reemitted-Sha256': sha256,
        'X-Hash-Match': String(hashMatch),
      },
    })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof DocumentTemplateError) {
      const code = error.issues[0]?.code ?? ''
      const status = code.includes('NOT_FOUND') || code === 'TEMPLATE_UNAVAILABLE'
        ? 404
        : code === 'ACERVO_NOT_CONFIGURED'
          ? 503
          : code === 'INTEGRITY_MISMATCH'
            ? 409
            : 400
      return NextResponse.json({ success: false, error: error.message, issues: error.issues }, { status })
    }
    console.error('[documents/[id]]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao reemitir o documento.', 500)
  }
}
