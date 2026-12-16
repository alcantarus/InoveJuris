import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { driveFileId } from '@/lib/documents/acervo'
import { CATALOG_BY_SOURCE } from '@/lib/documents/catalog'
import { logAccessAudit } from '@/lib/access-audit'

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
}

/** Cria uma versao (rascunho) a partir de um arquivo ja existente no Acervo. */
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
    const storagePath = typeof body.storagePath === 'string' ? body.storagePath.trim() : ''
    const fileId = driveFileId(storagePath)
    if (!fileId) return fail('O modelo precisa estar no Acervo (drive://id).')

    const tags: BindingInput[] = Array.isArray(body.tags) ? body.tags : []
    if (tags.length > 200) return fail('Variaveis demais no modelo.')

    // Valida tudo antes de gravar qualquer coisa.
    for (const item of tags) {
      const tag = typeof item?.tag === 'string' ? item.tag.trim() : ''
      if (!tag || tag.length > 200) return fail('Tag de variavel invalida.')
      if (item?.sourceKey != null && !CATALOG_BY_SOURCE.has(String(item.sourceKey))) {
        return fail(`Variavel desconhecida no catalogo: ${String(item.sourceKey)}`)
      }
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

    if (tags.length > 0) {
      const bindings = tags.map((item) => {
        const sourceKey = item.sourceKey == null ? null : String(item.sourceKey)
        const catalog = sourceKey ? CATALOG_BY_SOURCE.get(sourceKey) : undefined
        return {
          version_id: created.id,
          tag: String(item.tag).trim(),
          source_key: sourceKey,
          data_type: catalog?.type ?? 'text',
          is_required: item.required === true,
          formatter: typeof item.formatter === 'string' ? item.formatter : null,
          environment: ctx.environment,
          organization_id: organizationId,
        }
      })

      const { error: bindingError } = await admin.from('template_variable_bindings').insert(bindings)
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

    return NextResponse.json({ success: true, version: created }, { status: 201 })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[documents/templates/versions]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao salvar a versao.', 500)
  }
}
