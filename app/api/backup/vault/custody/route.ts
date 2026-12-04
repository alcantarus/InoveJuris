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
    try { return JSON.parse(value) } catch { return null }
  }
  return value
}

async function readVaultRow(supabase: Supabase, environment: string, organizationId: string | null) {
  let query = supabase.from('system_settings').select('value, updated_at').eq('key', 'backup_key_vault').eq('environment', environment)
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

function clean(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdminContext('settings')
    if (!(await serverCan(admin, 'settings.update')) && !(await serverCan(admin, 'backup.create'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Body inválido.' }, { status: 400 })
    }
    const raw = body as Record<string, unknown>
    const keyId = clean(raw.key_id, 64)
    if (!keyId) return NextResponse.json({ error: 'key_id obrigatório.' }, { status: 400 })

    const custodyRaw = raw.custody && typeof raw.custody === 'object' && !Array.isArray(raw.custody)
      ? (raw.custody as Record<string, unknown>)
      : {}
    const holders = Array.isArray(custodyRaw.holders)
      ? custodyRaw.holders.map((h) => clean(h, 120)).filter(Boolean).slice(0, 10)
      : []
    const location = clean(custodyRaw.location, 200)
    const notes = clean(custodyRaw.notes, 500)
    const verified = raw.verified === true

    const supabase = createServiceRoleClient()
    const row = await readVaultRow(supabase, admin.environment, admin.organizationId)
    const vault = normalizeBackupKeyVault(parseValue(row?.value))
    const idx = vault.keys.findIndex((k) => k.key_id === keyId)
    if (idx < 0) return NextResponse.json({ error: 'Chave não encontrada.' }, { status: 404 })

    const now = new Date().toISOString()
    const prev = vault.keys[idx]
    const keys = vault.keys.map((k) =>
      k.key_id === keyId
        ? {
            ...k,
            custody: {
              holders,
              location,
              notes: notes || undefined,
              last_verified_at: verified ? now : k.custody.last_verified_at,
              last_verified_by: verified
                ? ((typeof admin.user?.email === 'string' && admin.user.email) || (admin.userId != null ? String(admin.userId) : null))
                : k.custody.last_verified_by,
            },
          }
        : k
    )

    const auditEntry: VaultAuditEntry = {
      id: vaultAuditId(),
      at: now,
      action: verified ? 'custody_verified' : 'archive',
      key_id: keyId,
      fingerprint: prev.fingerprint,
      actor_id: admin.userId != null ? String(admin.userId) : null,
      actor_name: (typeof admin.user?.email === 'string' && admin.user.email) || null,
      reason: verified ? 'Custódia confirmada' : 'Custódia atualizada',
      ok: true,
    }

    const saved = await writeVault(supabase, admin.environment, admin.organizationId, {
      ...vault,
      keys,
      audit: [auditEntry, ...vault.audit].slice(0, 200),
    })

    return NextResponse.json({ vault: saved }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: 'Servidor sem configuracao de service role.' }, { status: 503 })
    }
    return NextResponse.json({ error: error?.message || 'Falha ao atualizar custódia.' }, { status: 500 })
  }
}
