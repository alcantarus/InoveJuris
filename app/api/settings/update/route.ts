import { NextResponse } from 'next/server'
import {
  authErrorResponse,
  requireAdminContext,
  serverCan,
  type AdminContext,
} from '@/lib/server-auth'
import { logAccessAudit } from '@/lib/access-audit'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'

export const dynamic = 'force-dynamic'

// Chaves operacionais: so podem ser gravadas por rotas de servidor.
// backup_status e escrito por /api/backup/generate; email_oauth_* guarda
// tokens OAuth e nunca deve aceitar valor vindo do navegador;
// environment_appearance tem rota própria (sempre no ambiente test e só
// superadmin) em /api/settings/environment-appearance.
const RESERVED_KEYS = new Set([
  'backup_status',
  'backup_agent',
  'backup_request',
  'backup_kit_request',
  'backup_catalog',
  'backup_google_drive',
  'backup_key_vault',
  'environment_appearance',
])
const RESERVED_PREFIXES = ['email_oauth_']

// Chaves de plataforma: gravadas apenas por superadministrador e sempre na
// camada global (organization_id nulo). Sem isso, um admin de tenant poderia
// bloquear o login de toda a plataforma via maintenance_mode.
const SUPERADMIN_ONLY_KEYS = new Set(['maintenance_mode'])

const KEY_PATTERN = /^[a-z][a-z0-9_]{2,63}$/

function isWritableKey(key: string): boolean {
  if (!KEY_PATTERN.test(key)) return false
  if (RESERVED_KEYS.has(key)) return false
  return !RESERVED_PREFIXES.some((prefix) => key.startsWith(prefix))
}

type Supabase = ReturnType<typeof createServiceRoleClient>

/**
 * So guarda os campos conhecidos da smtp_config. `has_password` e `pass` sao
 * artefatos de UI/legado e nunca viram coluna.
 */
function sanitizeSmtp(value: unknown): Record<string, unknown> {
  const input =
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}

  const out: Record<string, unknown> = {}

  if (typeof input.host === 'string') out.host = input.host.trim()
  if (typeof input.user === 'string') out.user = input.user.trim()
  if (typeof input.from_email === 'string') out.from_email = input.from_email.trim()
  if (typeof input.secure === 'boolean') out.secure = input.secure

  const port = Number(input.port)
  if (Number.isFinite(port) && port > 0 && port < 65536) out.port = Math.trunc(port)

  // Senha em branco significa "manter a atual"; nunca sobrescreve com vazio.
  if (typeof input.password === 'string' && input.password.trim() !== '') {
    out.password = input.password
  }

  return out
}

/**
 * Reaproveita a senha ja salva quando o navegador nao mandou uma nova. O
 * cliente nunca recebe o segredo, entao nao tem como reenvia-lo.
 */
async function preserveStoredPassword(
  supabase: Supabase,
  admin: AdminContext,
  smtp: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (typeof smtp.password === 'string' && smtp.password !== '') return smtp

  let query = supabase
    .from('system_settings')
    .select('value')
    .eq('key', 'smtp_config')
    .eq('environment', admin.environment)

  if (admin.organizationId) {
    query = query.eq('organization_id', admin.organizationId)
  } else {
    // Sem tenant resolvido, preserva apenas a senha da configuracao global;
    // nunca reutiliza o segredo de outra organizacao.
    query = query.is('organization_id', null)
  }

  const { data, error } = await query
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.warn('[settings/update] Nao foi possivel ler smtp_config antiga:', error.message)
    return smtp
  }

  const stored = data?.value
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return smtp

  const previous = stored as Record<string, unknown>
  const password =
    typeof previous.password === 'string'
      ? previous.password
      : typeof previous.pass === 'string'
        ? previous.pass
        : ''

  if (password !== '') smtp.password = password

  return smtp
}

export async function POST(request: Request) {
  try {
    // Autorizacao no servidor: nao confia no cliente nem em cookies crus.
    const admin = await requireAdminContext('settings')

    if (!(await serverCan(admin, 'settings.update'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    const parsed: unknown = await request.json().catch(() => null)
    const body =
      parsed !== null && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : null

    const key = typeof body?.key === 'string' ? body.key.trim() : ''

    if (!isWritableKey(key)) {
      return NextResponse.json({ error: 'Configuração inválida.' }, { status: 400 })
    }

    const isPlatformKey = SUPERADMIN_ONLY_KEYS.has(key)
    if (isPlatformKey && admin.user?.is_superadmin !== true) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    if (!body || !('value' in body) || body.value === null || body.value === undefined) {
      return NextResponse.json(
        { error: 'O valor da configuração é obrigatório.' },
        { status: 400 }
      )
    }

    // environment e updated_by vem da sessao validada, nunca do corpo.
    const supabase = createServiceRoleClient()

    const value =
      key === 'smtp_config'
        ? await preserveStoredPassword(supabase, admin, sanitizeSmtp(body.value))
        : body.value

    const { data, error } = await supabase
      .from('system_settings')
      .upsert(
        {
          key,
          value,
          environment: admin.environment,
          // Chaves de plataforma vivem só na camada global.
          organization_id: isPlatformKey ? null : admin.organizationId,
          updated_at: new Date().toISOString(),
          updated_by: admin.userId,
        },
        { onConflict: 'key,environment,organization_id' }
      )
      .select('key, environment, updated_at')
      .single()

    if (error) {
      console.error(`[settings/update] Falha ao gravar "${key}":`, error)
      return NextResponse.json(
        { error: 'Não foi possível salvar a configuração.' },
        { status: 500 }
      )
    }

    await logAccessAudit({
      action: 'SETTINGS_UPDATE',
      resource: 'system_settings',
      resourceId: key,
      actorId: admin.userId,
      environment: admin.environment,
      organizationId: admin.organizationId || null,
      ok: true,
      meta: { key },
    })

    return NextResponse.json({ ok: true, setting: data })
  } catch (error: unknown) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized

    if (error instanceof ServiceRoleConfigError) {
      console.error('[settings/update]', error.message)
      return NextResponse.json(
        { error: 'Servidor sem configuração de escrita.' },
        { status: 500 }
      )
    }

    console.error('[settings/update] Erro:', error)
    return NextResponse.json(
      { error: 'Falha ao salvar configuração.' },
      { status: 500 }
    )
  }
}


