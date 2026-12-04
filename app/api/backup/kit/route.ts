import { NextResponse } from 'next/server'
import {
  authErrorResponse,
  requireAdminContext,
  serverCan,
} from '@/lib/server-auth'
import {
  createServiceRoleClient,
  ServiceRoleConfigError,
} from '@/lib/supabase-service'
import { logAccessAudit } from '@/lib/access-audit'
import { getClientIp, rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

type KitStatus = 'pending' | 'running' | 'done' | 'error'

type KitRequest = {
  status?: KitStatus
  source_file?: string | null
  requested_at?: string
  requested_by?: string
  started_at?: string
  finished_at?: string
  agent?: string
  message?: string
  kit_name?: string | null
  kit_link?: string | null
  size_bytes?: number | null
  error?: string | null
}

function parseValue(value: unknown): KitRequest {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return {}
    }
  }
  return typeof value === 'object' ? (value as KitRequest) : {}
}

async function readKitRequest(
  supabase: ReturnType<typeof createServiceRoleClient>,
  environment: string,
  organizationId: string | null
) {
  let query = supabase
    .from('system_settings')
    .select('value, updated_at')
    .eq('key', 'backup_kit_request')
    .eq('environment', environment)
  query = organizationId
    ? query.eq('organization_id', organizationId)
    : query.is('organization_id', null)

  const { data, error } = await query
    .order('updated_at', { ascending: false })
    .limit(1)
  if (error) throw new Error(error.message)
  return data?.[0] || null
}

/**
 * Kit portatil de restauracao.
 *
 * O navegador nao tem acesso aos arquivos locais do agente. Entao o pedido e
 * enfileirado em `backup_kit_request`; o agente monta um unico .zip com dump,
 * globais, storage, manifesto, checksums e RESTAURAR.ps1, envia ao Drive e
 * devolve o link. A UI acompanha o status.
 */
export async function POST(request: Request) {
  try {
    const rl = rateLimit(`backup-kit:${getClientIp(request)}`, 20, 10 * 60 * 1000)
    if (!rl.ok) return NextResponse.json({ error: 'Muitas tentativas. Aguarde alguns minutos.' }, { status: 429 })
    const admin = await requireAdminContext('settings')
    if (
      !(await serverCan(admin, 'backup.create')) &&
      !(await serverCan(admin, 'settings.update'))
    ) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    const supabase = createServiceRoleClient()
    await logAccessAudit({
      action: 'BACKUP_KIT_REQUEST',
      resource: 'backup_kit',
      actorId: admin.userId,
      environment: admin.environment,
      organizationId: admin.organizationId || null,
      ok: true,
      meta: { endpoint: 'kit' },
    })
    const atual = await readKitRequest(
      supabase,
      admin.environment,
      admin.organizationId
    )
    const atualValue = parseValue(atual?.value)
    if (atualValue.status === 'pending' || atualValue.status === 'running') {
      return NextResponse.json(
        { request: atualValue, already_queued: true },
        { headers: { 'Cache-Control': 'no-store' } }
      )
    }

    const body = await request.json().catch(() => ({}))
    const sourceFile =
      typeof body?.file_name === 'string'
        ? body.file_name.trim().slice(0, 300)
        : typeof body?.source_file === 'string'
          ? body.source_file.trim().slice(0, 300)
          : ''

    const now = new Date().toISOString()
    const value: KitRequest = {
      status: 'pending',
      source_file: sourceFile || null,
      requested_at: now,
      requested_by:
        (typeof admin.user?.email === 'string' && admin.user.email) || undefined,
      message: 'Aguardando o agente local gerar o kit.',
    }

    const { error } = await supabase.from('system_settings').upsert(
      {
        key: 'backup_kit_request',
        value,
        environment: admin.environment,
        organization_id: admin.organizationId,
        updated_at: now,
      },
      { onConflict: 'key,environment,organization_id' }
    )
    if (error) throw new Error(error.message)

    return NextResponse.json(
      { request: value, already_queued: false },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json(
        { error: 'Servidor sem configuracao de service role.' },
        { status: 503 }
      )
    }
    return NextResponse.json(
      { error: error?.message || 'Falha ao solicitar o kit portatil.' },
      { status: 500 }
    )
  }
}

export async function GET() {
  try {
    const admin = await requireAdminContext('settings')
    if (
      !(await serverCan(admin, 'backup.create')) &&
      !(await serverCan(admin, 'settings.update'))
    ) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    const supabase = createServiceRoleClient()
    const row = await readKitRequest(
      supabase,
      admin.environment,
      admin.organizationId
    )

    return NextResponse.json(
      {
        request: row ? parseValue(row.value) : null,
        updated_at: row?.updated_at || null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json(
        { error: 'Servidor sem configuracao de service role.' },
        { status: 503 }
      )
    }
    return NextResponse.json(
      { error: error?.message || 'Falha ao ler o pedido de kit.' },
      { status: 500 }
    )
  }
}
