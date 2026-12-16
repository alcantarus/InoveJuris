import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'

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

    return NextResponse.json({ success: true, templates: templates ?? [], versions })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[documents/templates]', error instanceof Error ? error.message : 'erro')
    return NextResponse.json({ success: false, error: 'Falha ao listar os modelos.' }, { status: 500 })
  }
}
