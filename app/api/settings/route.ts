import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import { requireSessionContext } from '@/lib/server-auth'

export const dynamic = 'force-dynamic'

/**
 * Chaves que o navegador realmente consome. Qualquer outra fica de fora,
 * inclusive `email_oauth_*` (tokens) e qualquer segredo futuro.
 */
const CLIENT_SETTING_KEYS = new Set([
  'appearance',
  'backup_agent',
  'backup_catalog',
  'backup_config',
  'backup_kit_request',
  'backup_preferences',
  'backup_request',
  'backup_schedules',
  'backup_status',
  'dashboard_goals',
  'environment_appearance',
  'general_preferences',
  'last_backup_date',
  'maintenance_mode',
  'office_logo',
  'receipt_signature_config',
  'session_timeout',
  'smtp_config',
  'webhooks',
])

/**
 * Remove segredo do payload. `smtp_config` continua tendo host/porta/usuario,
 * mas nunca a senha: o cliente recebe apenas `has_password`.
 */
function sanitize(key: string, value: unknown): unknown {
  if (key !== 'smtp_config') return value
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value

  const config = { ...(value as Record<string, unknown>) }
  const hasPassword = Boolean(config.password) || Boolean(config.pass)
  delete config.password
  delete config.pass

  return { ...config, has_password: hasPassword }
}

type Supabase = ReturnType<typeof createServiceRoleClient>
type SettingRow = { key: string; value: unknown; updated_at: string }

async function readScoped(
  supabase: Supabase,
  environment: string,
  organizationId: string | null
): Promise<{ rows: SettingRow[]; error: Error | null }> {
  let query = supabase
    .from('system_settings')
    .select('key, value, updated_at')
    .eq('environment', environment)
    .order('updated_at', { ascending: true })

  // Sem sessao, so a configuracao global (organization_id nulo). Isso evita
  // que o login/primeira carga veja a configuracao de outra organizacao.
  if (organizationId) {
    query = query.eq('organization_id', organizationId)
  } else {
    query = query.is('organization_id', null)
  }

  const { data, error } = await query
  if (error) return { rows: [], error: new Error(error.message) }
  return { rows: (data ?? []) as SettingRow[], error: null }
}

export async function GET() {
  try {
    const cookieStore = await cookies()
    const environment = cookieStore.get('app_env')?.value === 'test' ? 'test' : 'production'

    // Leitura com service_role: a tabela nao tem mais SELECT para anon nem
    // para authenticated, entao o navegador nunca ve o valor cru (segredo).
    const supabase = createServiceRoleClient()

    // Tenta resolver a organizacao da sessao sem quebrar a tela de login:
    // sem sessao valida, cai para a configuracao global.
    let organizationId: string | null = null
    try {
      const context = await requireSessionContext()
      if (context.environment === environment) {
        organizationId = context.organizationId
      }
    } catch {
      organizationId = null
    }

    // Primeiro a camada global (legado, organization_id nulo); depois a da
    // organizacao, que vence para aquele tenant.
    const globalResult = await readScoped(supabase, environment, null)
    if (globalResult.error) {
      console.error('[settings] Falha ao ler system_settings:', globalResult.error.message)
      return NextResponse.json(
        { error: 'Nao foi possivel carregar as configuracoes.' },
        { status: 500 }
      )
    }

    let rows = globalResult.rows

    if (organizationId) {
      const orgResult = await readScoped(supabase, environment, organizationId)
      if (orgResult.error) {
        console.error(
          '[settings] Falha ao ler configuracoes da organizacao:',
          orgResult.error.message
        )
      } else {
        rows = [...rows, ...orgResult.rows]
      }
    }

    const settings: Record<string, unknown> = {}

    // Ordenado do mais antigo para o mais novo: a ultima linha de cada chave
    // vence. A camada da organizacao entra depois da global.
    for (const row of rows) {
      if (!CLIENT_SETTING_KEYS.has(row.key)) continue
      settings[row.key] = sanitize(row.key, row.value)
    }

    return NextResponse.json(
      { environment, settings },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: unknown) {
    if (error instanceof ServiceRoleConfigError) {
      console.error('[settings]', error.message)
      return NextResponse.json(
        { error: 'Servidor sem configuracao de leitura.' },
        { status: 503 }
      )
    }

    console.error('[settings] Erro inesperado:', error)
    return NextResponse.json(
      { error: 'Falha ao carregar configuracoes.' },
      { status: 500 }
    )
  }
}
