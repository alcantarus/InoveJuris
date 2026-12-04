import { NextResponse } from 'next/server'
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import {
  normalizeBackupKeyVault,
  vaultAuditId,
  type BackupKeyVault,
  type VaultAuditEntry,
} from '@/lib/backup-vault-crypto'

export const dynamic = 'force-dynamic'

type Supabase = ReturnType<typeof createServiceRoleClient>

function parseValue(value: unknown): unknown {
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

async function readVaultRow(supabase: Supabase, environment: string, organizationId: string | null) {
  let query = supabase
    .from('system_settings')
    .select('value, updated_at')
    .eq('key', 'backup_key_vault')
    .eq('environment', environment)
  query = organizationId ? query.eq('organization_id', organizationId) : query.is('organization_id', null)
  const { data, error } = await query.order('updated_at', { ascending: false }).limit(1)
  if (error) throw new Error(error.message)
  return data?.[0] || null
}

async function writeVault(supabase: Supabase, environment: string, organizationId: string | null, vault: BackupKeyVault) {
  const now = new Date().toISOString()
  const value = { ...vault, updated_at: now }
  const { error } = await supabase.from('system_settings').upsert(
    { key: 'backup_key_vault', value, environment, organization_id: organizationId, updated_at: now },
    { onConflict: 'key,environment,organization_id' }
  )
  if (error) throw new Error(error.message)
  return value
}

const ALLOWED_ACTIONS = new Set(['reveal', 'reveal_failed', 'custody_verified', 'recovery_generated', 'rotated', 'retired'])

export async function POST(request: Request) {
  try {
    const admin = await requireAdminContext('settings')
    if (!(await serverCan(admin, 'backup.restore')) && !(await serverCan(admin, 'settings.update'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Body inválido.' }, { status: 400 })
    }
    const raw = body as Record<string, unknown>

    for (const forbidden of ['secret', 'passphrase', 'password', 'plaintext', 'key', 'BACKUP_ENCRYPTION_KEY', 'blob', 'recovery_blob']) {
      if (typeof raw[forbidden] === 'string' && raw[forbidden].trim()) {
        return NextResponse.json({ error: 'Campo sensível não aceito neste endpoint.' }, { status: 400 })
      }
    }

    const action = String(raw.action || '')
    if (!ALLOWED_ACTIONS.has(action)) {
      return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 })
    }
    const keyId = typeof raw.key_id === 'string' ? raw.key_id.trim().slice(0, 64) : ''
    const fingerprint = typeof raw.fingerprint === 'string' ? raw.fingerprint.trim().slice(0, 64).toLowerCase() : ''
    const reason = typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 300) : ''

    const supabase = createServiceRoleClient()
    const row = await readVaultRow(supabase, admin.environment, admin.organizationId)
    const vault = normalizeBackupKeyVault(parseValue(row?.value))

    const entry: VaultAuditEntry = {
      id: vaultAuditId(),
      at: new Date().toISOString(),
      action: action as VaultAuditEntry['action'],
      key_id: keyId || null,
      fingerprint: fingerprint || null,
      actor_id: admin.userId != null ? String(admin.userId) : null,
      actor_name: (typeof admin.user?.email === 'string' && admin.user.email) || null,
      reason: reason || null,
      ok: raw.ok !== false,
      meta:
        raw.meta && typeof raw.meta === 'object' && !Array.isArray(raw.meta)
          ? (raw.meta as Record<string, unknown>)
          : undefined,
    }

    const saved = await writeVault(supabase, admin.environment, admin.organizationId, {
      ...vault,
      audit: [entry, ...vault.audit].slice(0, 200),
    })

    return NextResponse.json({ vault: saved, audit: entry }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: 'Servidor sem configuracao de service role.' }, { status: 503 })
    }
    return NextResponse.json({ error: error?.message || 'Falha ao registrar auditoria.' }, { status: 500 })
  }
}
