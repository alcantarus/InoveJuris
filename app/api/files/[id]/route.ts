import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { UUID_RE } from '@/lib/multiarea'
import { driveConfigFromEnv, downloadFromDrive, getAccessToken, trashOnDrive } from '@/lib/files/drive'

export const runtime = 'nodejs'

interface FileRow {
  id: string
  organization_id: string
  environment: string
  module: string
  name: string
  mime: string
  size: number
  drive_file_id: string
  status: string
}

const MODULE_PERMISSION: Record<string, string> = {
  clientes: 'clients',
  documentos: 'documents',
  marketing: 'documents',
}

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

function permissionFor(module: string, action: 'read' | 'delete'): string | null {
  const prefix = MODULE_PERMISSION[module]
  return prefix ? `${prefix}.${action}` : null
}

/**
 * Carrega o arquivo e valida três coisas: existe, é da organização ativa da
 * sessão e o usuário pode ver/excluir no módulo de origem. Nunca confia no id
 * sozinho (drive_file_id é ponteiro, não autorização).
 */
async function carregarAutorizado(
  id: string,
  action: 'read' | 'delete'
): Promise<{ ctx: Awaited<ReturnType<typeof requireSessionContext>>; row: FileRow } | NextResponse> {
  const ctx = await requireSessionContext()
  if (!UUID_RE.test(id)) return fail('Arquivo inválido.')

  const admin = createServiceRoleClient()
  const { data, error } = await admin
    .from('files')
    .select('id, organization_id, environment, module, name, mime, size, drive_file_id, status')
    .eq('id', id)
    .maybeSingle()
  if (error) return fail('Não foi possível consultar o arquivo.', 500)
  if (!data) return fail('Arquivo não encontrado.', 404)

  const row = data as FileRow
  // O contexto operacional é a organização da sessão: não há vazamento entre
  // organizações nem por id adivinhado.
  if (row.organization_id !== ctx.organizationId) return fail('Arquivo não encontrado.', 404)
  if (row.status !== 'active') return fail('Arquivo não está disponível.', 410)

  const perm = permissionFor(row.module, action)
  if (!perm || !(await serverCan(ctx, perm))) return fail('Acesso negado.', 403)

  return { ctx, row }
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const result = await carregarAutorizado(id, 'read')
    if (result instanceof NextResponse) return result
    const { row } = result

    const config = driveConfigFromEnv()
    if (!config) return fail('Armazenamento no Drive não configurado.', 503)
    const token = await getAccessToken(config)
    const range = request.headers.get('range') || undefined
    const driveRes = await downloadFromDrive(row.drive_file_id, token, range)

    const headers = new Headers()
    headers.set('Content-Type', row.mime || 'application/octet-stream')
    headers.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`)
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('Cache-Control', 'private, no-store')
    const len = driveRes.headers.get('content-length')
    if (len) headers.set('Content-Length', len)
    const contentRange = driveRes.headers.get('content-range')
    if (contentRange) headers.set('Content-Range', contentRange)
    const acceptRanges = driveRes.headers.get('accept-ranges')
    if (acceptRanges) headers.set('Accept-Ranges', acceptRanges)

    return new Response(driveRes.body, { status: range && contentRange ? 206 : 200, headers })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[files/get]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao baixar o arquivo.', 500)
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const result = await carregarAutorizado(id, 'delete')
    if (result instanceof NextResponse) return result
    const { ctx, row } = result

    const config = driveConfigFromEnv()
    if (!config) return fail('Armazenamento no Drive não configurado.', 503)
    const token = await getAccessToken(config)

    // Primeiro a lixeira do Drive (reversível por 30 dias), depois o índice.
    await trashOnDrive(row.drive_file_id, token)

    const admin = createServiceRoleClient()
    const { error } = await admin
      .from('files')
      .update({ status: 'deleted', deleted_at: new Date().toISOString() })
      .eq('id', row.id)
      .eq('organization_id', ctx.organizationId)
      .eq('status', 'active')
    if (error) return fail('Arquivo enviado à lixeira, mas o índice não foi atualizado.', 500)

    return NextResponse.json({ success: true })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[files/delete]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao excluir o arquivo.', 500)
  }
}
