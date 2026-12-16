import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { driveFileId } from '@/lib/documents/acervo'
import { CATALOG_BY_SOURCE } from '@/lib/documents/catalog'
import { logAccessAudit } from '@/lib/access-audit'
import { createTemplateVersion } from '@/lib/documents/template-versions'
import { documentErrorResponse } from '@/lib/documents/http'
import {
  bindingToRow,
  isMissingColumnError,
  normalizeBindingInputs,
} from '@/lib/documents/bindings'

export const runtime = 'nodejs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

interface BindingInput {
  tag?: unknown
  sourceKey?: unknown
  required?: unknown
  formatter?: unknown
  kind?: unknown
  fixedText?: unknown
  manualLabel?: unknown
}

/**
 * Cria uma versao (rascunho):
 * - { editorContent, bindings } -> regenera o DOCX do conteudo do editor,
 *   guarda no Acervo e cria a versao (lib/documents/template-versions).
 * - { storagePath: 'drive://<files.id>', tags } -> arquivo ja no Acervo.
 * Upload de arquivo Word: POST .../versions/upload (multipart).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const origin = request.headers.get('origin')
    if (origin && origin !== new URL(request.url).origin) return fail('Origem invalida.', 403)

    const ctx = await requireSessionContext()
    if (!ctx.organizationId) return fail('Sessao sem organizacao ativa.', 403)
    if (!(await serverCan(ctx, 'doc_templates.create'))) return fail('Acesso negado.', 403)

    const { id } = await params
    if (!UUID_RE.test(id)) return fail('Modelo invalido.')

    const body = await request.json().catch(() => ({}))

    if (body.editorContent != null) {
      const result = await createTemplateVersion(ctx, {
        templateId: id,
        editorContent: body.editorContent,
        bindings: body.bindings ?? body.tags,
      })
      return NextResponse.json({ success: true, ...result }, { status: 201 })
    }

    const storagePath = typeof body.storagePath === 'string' ? body.storagePath.trim() : ''
    const fileId = driveFileId(storagePath)
    if (!fileId) return fail('O modelo precisa estar no Acervo (drive://id).')

    const tags: BindingInput[] = Array.isArray(body.tags) ? body.tags : []
    if (tags.length > 200) return fail('Variaveis demais no modelo.')

    // Valida tudo antes de gravar qualquer coisa (catalog/fixed/manual).
    const normalized = normalizeBindingInputs(tags)
    if (!normalized) {
      const unknown = tags.find(
        (item) => item?.sourceKey != null && !CATALOG_BY_SOURCE.has(String(item.sourceKey))
      )
      return fail(
        unknown
          ? `Variavel desconhecida no catalogo: ${String(unknown.sourceKey)}`
          : 'Tag de variavel invalida.'
      )
    }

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

    const { data: file } = await admin
      .from('files')
      .select('id, organization_id, environment, status, sha256')
      .eq('id', fileId)
      .maybeSingle()
    if (
      !file ||
      file.organization_id !== organizationId ||
      file.environment !== ctx.environment ||
      file.status !== 'active'
    ) {
      return fail('Arquivo nao encontrado no Acervo.', 404)
    }

    const { data: last } = await admin
      .from('document_template_versions')
      .select('version')
      .eq('template_id', id)
      .eq('environment', ctx.environment)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle()
    const version = Number(last?.version ?? 0) + 1

    const { data: created, error } = await admin
      .from('document_template_versions')
      .insert({
        template_id: id,
        version,
        storage_path: storagePath,
        sha256: file.sha256,
        status: 'draft',
        organization_id: organizationId,
        environment: ctx.environment,
        created_by: ctx.userId,
      })
      .select('id, version, status')
      .single()

    if (error || !created) return fail('Nao foi possivel salvar a versao.', 500)

    let bindingKindsSaved = true
    if (normalized.length > 0) {
      const scope = { versionId: created.id, organizationId, environment: ctx.environment }
      let { error: bindingError } = await admin
        .from('template_variable_bindings')
        .insert(normalized.map((binding) => bindingToRow(binding, scope, true)))
      if (bindingError && isMissingColumnError(bindingError)) {
        // Pre-SQL do editor: grava sem binding_kind/fixed_text/manual_label.
        bindingKindsSaved = false
        const retry = await admin
          .from('template_variable_bindings')
          .insert(normalized.map((binding) => bindingToRow(binding, scope, false)))
        bindingError = retry.error
      }
      if (bindingError) {
        // Nao deixa versao vazia para tras.
        await admin.from('document_template_versions').delete().eq('id', created.id)
        return fail('Nao foi possivel salvar as variaveis da versao.', 500)
      }
    }

    await logAccessAudit({
      action: 'DOCUMENT_TEMPLATE_VERSION_CREATE',
      resource: 'document_template_versions',
      resourceId: created.id,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId,
      ok: true,
      meta: { template_id: id, version },
    })

    return NextResponse.json({ success: true, version: created, bindingKindsSaved }, { status: 201 })
  } catch (error) {
    const documentResponse = documentErrorResponse(error)
    if (documentResponse) return documentResponse
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[documents/templates/versions]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao salvar a versao.', 500)
  }
}
