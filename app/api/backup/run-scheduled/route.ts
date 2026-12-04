import { NextResponse } from 'next/server'
import {
  createServiceRoleClient,
  ServiceRoleConfigError,
} from '@/lib/supabase-service'
import {
  normalizeBackupPreferences,
  toRequestOptions,
} from '@/lib/backup-preferences'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type SettingRow = {
  value: unknown
  environment?: string | null
  organization_id?: string | null
  updated_at?: string | null
}

function parseValue(value: unknown): any {
  if (!value) return null
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return null
    }
  }
  return value
}

async function readSetting(
  supabase: ReturnType<typeof createServiceRoleClient>,
  key: string,
  environment: string
): Promise<SettingRow | null> {
  const { data, error } = await supabase
    .from('system_settings')
    .select('value, environment, organization_id, updated_at')
    .eq('key', key)
    .eq('environment', environment)
    .is('organization_id', null)
    .order('updated_at', { ascending: false })
    .limit(1)

  if (error) {
    console.error(`[backup/run-scheduled] Falha ao ler ${key}:`, error.message)
    return null
  }
  return (data?.[0] as SettingRow) || null
}

/**
 * Cron legado da Vercel.
 *
 * A Vercel nao tem pg_dump e nao acessa os arquivos locais do cliente. Em vez
 * de gerar um ZIP/JSON parcial e chama-lo de backup, esta rota apenas enfileira
 * um `backup_request` para o agente local executar o backup integral.
 *
 * Regras para nao duplicar backups:
 * - se o agendamento esta desligado nas preferencias, nao faz nada;
 * - se existem regras em `backup_schedules`, o proprio agente local dispara e
 *   esta rota nao enfileira nada;
 * - sem preferencias salvas (instalacao antiga), mantem o comportamento de
 *   enfileirar quando nao ha regras no agente.
 */
export async function GET(request: Request) {
  try {
    const cronSecret = process.env.CRON_SECRET
    if (!cronSecret) {
      return NextResponse.json(
        { error: 'CRON_SECRET não configurado no servidor. Endpoint bloqueado por segurança.' },
        { status: 503 }
      )
    }
    const auth = request.headers.get('authorization') || ''
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const url = new URL(request.url)
    const environment = url.searchParams.get('environment') === 'test' ? 'test' : 'production'
    const supabase = createServiceRoleClient()

    const preferencesRow = await readSetting(supabase, 'backup_preferences', environment)
    const schedulesRow = await readSetting(supabase, 'backup_schedules', environment)
    const schedules = parseValue(schedulesRow?.value)
    const hasAgentSchedules = Array.isArray(schedules) && schedules.length > 0

    if (hasAgentSchedules) {
      return NextResponse.json(
        {
          ok: true,
          queued: false,
          skipped: true,
          reason: 'local_agent_schedule',
          message:
            'Existem regras em backup_schedules; o agente local e o executor deste backup.',
        },
        { headers: { 'Cache-Control': 'no-store' } }
      )
    }

    if (preferencesRow) {
      const preferences = normalizeBackupPreferences(preferencesRow.value)
      if (!preferences.schedule_enabled) {
        return NextResponse.json(
          {
            ok: true,
            queued: false,
            skipped: true,
            reason: 'schedule_disabled',
            message: 'Agendamento desligado nas preferencias.',
          },
          { headers: { 'Cache-Control': 'no-store' } }
        )
      }

      const existing = await readSetting(supabase, 'backup_request', environment)
      const existingValue = parseValue(existing?.value)
      if (existingValue?.status === 'pending' || existingValue?.status === 'running') {
        return NextResponse.json(
          {
            ok: true,
            queued: false,
            already_queued: true,
            request: existingValue,
          },
          { headers: { 'Cache-Control': 'no-store' } }
        )
      }

      const now = new Date().toISOString()
      const value = {
        status: 'pending',
        requested_at: now,
        requested_by: 'cron',
        message: 'Backup agendado enfileirado pelo cron da Vercel.',
        options: toRequestOptions(preferences),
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
          environment,
          organization_id: null,
          updated_at: now,
        },
        { onConflict: 'key,environment,organization_id' }
      )
      if (error) throw new Error(error.message)

      return NextResponse.json(
        { ok: true, queued: true, request: value },
        { headers: { 'Cache-Control': 'no-store' } }
      )
    }

    // Instalacao antiga sem backup_preferences: enfileira com os defaults para
    // o agente executar, sem produzir backup parcial na Vercel.
    const existing = await readSetting(supabase, 'backup_request', environment)
    const existingValue = parseValue(existing?.value)
    if (existingValue?.status === 'pending' || existingValue?.status === 'running') {
      return NextResponse.json(
        { ok: true, queued: false, already_queued: true, request: existingValue },
        { headers: { 'Cache-Control': 'no-store' } }
      )
    }

    const now = new Date().toISOString()
    const preferences = normalizeBackupPreferences(null)
    const value = {
      status: 'pending',
      requested_at: now,
      requested_by: 'cron',
      message: 'Backup legado enfileirado pelo cron da Vercel.',
      options: toRequestOptions(preferences),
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
        environment,
        organization_id: null,
        updated_at: now,
      },
      { onConflict: 'key,environment,organization_id' }
    )
    if (error) throw new Error(error.message)

    return NextResponse.json(
      { ok: true, queued: true, request: value },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    return NextResponse.json(
      { error: error?.message || 'Erro ao enfileirar o backup agendado' },
      { status: 500 }
    )
  }
}
