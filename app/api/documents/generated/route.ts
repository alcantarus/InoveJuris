import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'

export const runtime = 'nodejs'

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

interface GeneratedRow {
  id: string
  template_version_id: string
  client_id: number | null
  sha256: string
  size: number
  missing_tags: string[]
  status: string
  created_at: string
}

/** Historico de documentos gerados, escopado por organizacao/ambiente. */
export async function GET(request: Request) {
  try {
    const ctx = await requireSessionContext()
    if (!ctx.organizationId) return fail('Sessao sem organizacao ativa.', 403)
    if (!(await serverCan(ctx, 'documents.read'))) return fail('Acesso negado.', 403)

    const url = new URL(request.url)
    const clientRaw = url.searchParams.get('clientId')
    const clientId = clientRaw ? Number(clientRaw) : null
    if (clientRaw && (!Number.isInteger(clientId) || (clientId as number) <= 0)) {
      return fail('Cliente invalido.')
    }

    const admin = createServiceRoleClient()
    const base = admin
      .from('generated_documents')
      .select('id, template_version_id, client_id, sha256, size, missing_tags, status, created_at')
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .order('created_at', { ascending: false })
      .limit(100)

    const { data, error } = clientId ? await base.eq('client_id', clientId) : await base
    if (error) return fail('Nao foi possivel listar os documentos gerados.', 500)

    const rows = (data ?? []) as GeneratedRow[]
    const versionIds = [...new Set(rows.map((row) => row.template_version_id))]
    const labels = new Map<string, string>()

    if (versionIds.length > 0) {
      const { data: versions } = await admin
        .from('document_template_versions')
        .select('id, template_id, version')
        .in('id', versionIds)
        .eq('organization_id', ctx.organizationId)
        .eq('environment', ctx.environment)

      const templateIds = [...new Set((versions ?? []).map((version: { template_id: string }) => version.template_id))]
      const { data: templates } = templateIds.length
        ? await admin.from('document_templates').select('id, name').in('id', templateIds)
        : { data: [] as Array<{ id: string; name: string }> }

      const templateName = new Map((templates ?? []).map((template: { id: string; name: string }) => [template.id, template.name]))
      for (const version of versions ?? []) {
        labels.set(version.id, `${templateName.get(version.template_id) ?? 'Modelo'} · v${version.version}`)
      }
    }

    return NextResponse.json({
      success: true,
      documents: rows.map((row) => ({
        ...row,
        template_label: labels.get(row.template_version_id) ?? null,
      })),
    })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[documents/generated]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao listar os documentos gerados.', 500)
  }
}
