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
import {
  normalizeBackupPreferences,
  toRequestOptions,
  type BackupRequestOptions,
} from '@/lib/backup-preferences'
import { logAccessAudit } from '@/lib/access-audit'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { requireSameOrigin } from '@/lib/same-origin'

export const dynamic = 'force-dynamic'

type RequestStatus = 'pending' | 'running' | 'done' | 'error'

type BackupProgress = {
  stage?: string
  percent?: number
  detail?: string
  updated_at?: string
}

type BackupRequest = {
  status?: RequestStatus
  requested_at?: string
  requested_by?: string
  started_at?: string
  finished_at?: string
  agent?: string
  message?: string
  file_name?: string | null
  drive_link?: string | null
  complete?: boolean
  integrity_verified?: boolean
  integrity_checked_at?: string | null
  warnings?: string[]
  options?: BackupRequestOptions
  progress?: BackupProgress
}

function parseValue(value: unknown): BackupRequest {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return {}
    }
  }
  return typeof value === 'object' ? (value as BackupRequest) : {}
}

async function readRequest(
  supabase: ReturnType<typeof createServiceRoleClient>,
  environment: string,
  organizationId: string | null
) {
  let query = supabase
    .from('system_settings')
    .select('value, updated_at')
    .eq('key', 'backup_request')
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

async function readPreferences(
  supabase: ReturnType<typeof createServiceRoleClient>,
  environment: string,
  organizationId: string | null
) {
  let query = supabase
    .from('system_settings')
    .select('value')
    .eq('key', 'backup_preferences')
    .eq('environment', environment)
  query = organizationId
    ? query.eq('organization_id', organizationId)
    : query.is('organization_id', null)

  const { data, error } = await query
    .order('updated_at', { ascending: false })
    .limit(1)
  if (error) return normalizeBackupPreferences(null)
  return normalizeBackupPreferences(data?.[0]?.value)
}

/**
 * Fila de backup sob demanda.
 *
 * A UI (inclusive celular/tablet) grava `backup_request` com status `pending`.
 * O agente local consulta a cada 30s, executa o pg_dump real e devolve
 * `running` -> `done`/`error`, atualizando `progress` a cada etapa.
 */
export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const rl = rateLimit(`backup-request:${getClientIp(request)}`, 30, 10 * 60 * 1000)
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
      action: 'BACKUP_REQUEST',
      resource: 'backup',
      actorId: admin.userId,
      environment: admin.environment,
      organizationId: admin.organizationId || null,
      ok: true,
      meta: { endpoint: 'request' },
    })

    // Evita empilhar pedidos: se ja existe um pending/running, devolve o atual.
    const atual = await readRequest(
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
    const stored = await readPreferences(
      supabase,
      admin.environment,
      admin.organizationId
    )
    const requested =
      body && typeof body === 'object' && body.options && typeof body.options === 'object'
        ? body.options
        : body
    const preferences = normalizeBackupPreferences({ ...stored, ...requested })
    const options = toRequestOptions(preferences)

    const now = new Date().toISOString()
    const value: BackupRequest = {
      status: 'pending',
      requested_at: now,
      requested_by:
        (typeof admin.user?.email === 'string' && admin.user.email) || undefined,
      message: typeof body?.message === 'string' ? body.message.slice(0, 500) : undefined,
      options,
      progress: {
        stage: 'queued',
        percent: 0,
        detail: 'Aguardando o agente local',
        updated_at: now,
      },
    }

    const { error } = await supabase.from('system_settings').upsert(
      {
        key: 'backup_request',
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
      { error: error?.message || 'Falha ao solicitar o backup.' },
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
    const row = await readRequest(
      supabase,
      admin.environment,
      admin.organizationId
    )
    const preferences = await readPreferences(
      supabase,
      admin.environment,
      admin.organizationId
    )

    // Heartbeat do agente: consulta o registro mais recente, sem filtrar
    // ambiente (a maquina pode rodar em production enquanto a UI esta em test).
    const { data: agentRows } = await supabase
      .from('system_settings')
      .select('value, updated_at')
      .eq('key', 'backup_agent')
      .order('updated_at', { ascending: false })
      .limit(1)

    const agent = parseValue(agentRows?.[0]?.value) as Record<string, any>
    const lastSeen = agent?.last_seen ? Date.parse(agent.last_seen) : 0
    const online = Boolean(lastSeen) && Date.now() - lastSeen < 90_000

    return NextResponse.json(
      {
        request: row ? parseValue(row.value) : null,
        updated_at: row?.updated_at || null,
        preferences,
        agent: {
          online,
          hostname: agent?.hostname || null,
          last_seen: agent?.last_seen || null,
          version: agent?.version || null,
          local_backup: agent?.local_backup || null,
        },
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
      { error: error?.message || 'Falha ao ler a solicitacao de backup.' },
      { status: 500 }
    )
  }
}
