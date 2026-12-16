import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { resolveDocumentKits } from '@/lib/documents/kits'
import { createTemplate, createTemplateVersion } from '@/lib/documents/template-versions'
import { documentErrorResponse, jsonFail, requireDocumentRoute } from '@/lib/documents/http'

export const runtime = 'nodejs'

/** Lista modelos e versoes da organizacao/ambiente da sessao. */
export async function GET() {
  try {
    const ctx = await requireSessionContext()
    if (!ctx.organizationId) {
      return NextResponse.json({ success: false, error: 'Sessao sem organizacao ativa.' }, { status: 403 })
    }
    if (!(await serverCan(ctx, 'doc_templates.read'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 })
    }

    const admin = createServiceRoleClient()

    const { data: templates, error } = await admin
      .from('document_templates')
      .select('id, name, category, environment, created_at')
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .order('name', { ascending: true })

    if (error) {
      return NextResponse.json({ success: false, error: 'Nao foi possivel listar os modelos.' }, { status: 500 })
    }

    const ids = (templates ?? []).map((template: { id: string }) => template.id)
    let versions: unknown[] = []

    if (ids.length > 0) {
      const { data } = await admin
        .from('document_template_versions')
        .select('id, template_id, version, status, sha256, approved_at, created_at')
        .in('template_id', ids)
        .eq('organization_id', ctx.organizationId)
        .eq('environment', ctx.environment)
        .order('version', { ascending: false })
      versions = data ?? []
    }

    // Kits sao presets no codigo (lib/documents/kits.ts), resolvidos contra
    // os modelos com versao publicada desta organizacao/ambiente.
    const publishedTemplateIds = new Set(
      (versions as Array<{ template_id: string; status: string }>)
        .filter((version) => version.status === 'published')
        .map((version) => version.template_id)
    )
    const kits = resolveDocumentKits(
      (templates ?? [])
        .filter((template: { id: string }) => publishedTemplateIds.has(template.id))
        .map((template: { id: string; name: string; category?: string | null }) => ({
          id: template.id,
          name: template.name,
          category: template.category ?? null,
        }))
    )

    return NextResponse.json({ success: true, templates: templates ?? [], versions, kits })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[documents/templates]', error instanceof Error ? error.message : 'erro')
    return NextResponse.json({ success: false, error: 'Falha ao listar os modelos.' }, { status: 500 })
  }
}


/**
 * Cria um modelo novo. Com editorContent (+ bindings), já salva a primeira
 * versão rascunho regenerando o DOCX do conteúdo do editor.
 * POST { name, category?, editorContent?, bindings? }
 */
export async function POST(request: Request) {
  try {
    const gate = await requireDocumentRoute(request, {
      permission: 'doc_templates.create',
      rateKey: 'template-create',
      rateMax: 20,
    })
    if ('response' in gate) return gate.response

    const body = await request.json().catch(() => ({}))
    const template = await createTemplate(gate.ctx, {
      name: typeof body.name === 'string' ? body.name : '',
      category: typeof body.category === 'string' ? body.category : null,
    })

    if (body.editorContent == null) {
      return NextResponse.json({ success: true, template }, { status: 201 })
    }
    const result = await createTemplateVersion(gate.ctx, {
      templateId: template.id,
      editorContent: body.editorContent,
      bindings: body.bindings ?? body.tags,
    })
    return NextResponse.json({ success: true, template, ...result }, { status: 201 })
  } catch (error) {
    const response = documentErrorResponse(error)
    if (response) return response
    console.error('[documents/templates]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao criar o modelo.', 500)
  }
}
