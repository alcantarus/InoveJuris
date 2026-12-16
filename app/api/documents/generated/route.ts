import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { acervoMetaFromSnapshot } from '@/lib/documents/service'
import { isMissingColumnError } from '@/lib/documents/bindings'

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
  // Colunas do lote/Acervo (SQL opcional) e snapshot com o meta __acervo.
  file_name?: string | null
  batch_id?: string | null
  acervo_status?: string | null
  data_snapshot?: unknown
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
    const query = (columns: string) => {
      const base = admin
        .from('generated_documents')
        .select(columns)
        .eq('organization_id', ctx.organizationId)
        .eq('environment', ctx.environment)
        .order('created_at', { ascending: false })
        .limit(100)
      return clientId ? base.eq('client_id', clientId) : base
    }

    // file_name/batch_id/acervo_status sao SQL opcional: pre-SQL, o estado
    // vem do meta __acervo dentro de data_snapshot (mesma fonte do retry).
    let result = await query(
      'id, template_version_id, client_id, sha256, size, missing_tags, status, created_at, file_name, batch_id, acervo_status, data_snapshot'
    )
    if (result.error && isMissingColumnError(result.error)) {
      result = await query(
        'id, template_version_id, client_id, sha256, size, missing_tags, status, created_at, data_snapshot'
      )
      if (result.error && isMissingColumnError(result.error)) {
        result = await query(
          'id, template_version_id, client_id, sha256, size, missing_tags, status, created_at'
        )
      }
    }
    const { data, error } = result
    if (error) return fail('Nao foi possivel listar os documentos gerados.', 500)

    const rows = (data ?? []) as unknown as GeneratedRow[]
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

    const clientIds = [...new Set(rows.map((row) => row.client_id).filter(Boolean))] as number[]
    const clientNames = new Map<number, string>()
    if (clientIds.length > 0) {
      const { data: clients } = await admin
        .from('clients')
        .select('id, name')
        .in('id', clientIds)
        .eq('organization_id', ctx.organizationId)
        .eq('environment', ctx.environment)
      for (const client of clients ?? []) clientNames.set(Number(client.id), String(client.name))
    }

    return NextResponse.json({
      success: true,
      documents: rows.map((row) => {
        const meta = acervoMetaFromSnapshot(row.data_snapshot)
        const { data_snapshot: _snapshot, ...rest } = row
        return {
          ...rest,
          template_label: labels.get(row.template_version_id) ?? null,
          file_name: row.file_name ?? (meta ? `${meta.fileName}.${meta.format === 'pdf' ? 'pdf' : 'docx'}` : null),
          client_name: row.client_id ? (clientNames.get(row.client_id) ?? null) : null,
          batch_id: row.batch_id ?? meta?.batchId ?? null,
          acervo_status:
            row.acervo_status ??
            meta?.acervoStatus ??
            (row.status === 'attached' ? 'saved' : row.status === 'acervo_pending' ? 'pending' : null),
          // Abrir/baixar sempre pela rota interna com permissao; nunca Drive.
          download_path: `/api/documents/generated/${row.id}/download?format=docx`,
        }
      }),
    })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[documents/generated]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao listar os documentos gerados.', 500)
  }
}
