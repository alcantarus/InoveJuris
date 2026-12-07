import { NextResponse } from 'next/server'
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import {
  normalizeBackupKeyVault,
  vaultAuditId,
  type BackupKeyVault,
  type EncryptedVaultBlob,
  type VaultAuditEntry,
  type VaultKeyEntry,
  type VaultKeyStatus,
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

async function readVaultRow(
  supabase: Supabase,
  environment: string,
  organizationId: string | null
) {
  let query = supabase
    .from('system_settings')
    .select('value, updated_at')
    .eq('key', 'backup_key_vault')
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

async function writeVault(
  supabase: Supabase,
  environment: string,
  organizationId: string | null,
  vault: BackupKeyVault
) {
  const now = new Date().toISOString()
  const value = { ...vault, updated_at: now }
  const { error } = await supabase.from('system_settings').upsert(
    {
      key: 'backup_key_vault',
      value,
      environment,
      organization_id: organizationId,
      updated_at: now,
    },
    { onConflict: 'key,environment,organization_id' }
  )
  if (error) throw new Error(error.message)
  return value
}

function isBase64ish(value: unknown, maxLen: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLen &&
    /^[A-Za-z0-9+/=_-]+$/.test(value)
  )
}

function parseBlob(value: unknown): EncryptedVaultBlob | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const iterations = Number(raw.iterations)
  if (raw.v !== 1) return null
  if (raw.alg !== 'AES-256-GCM') return null
  if (raw.kdf !== 'PBKDF2-SHA256') return null
  if (!Number.isFinite(iterations) || iterations < 100000 || iterations > 2000000) return null
  if (!isBase64ish(raw.salt, 256)) return null
  if (!isBase64ish(raw.iv, 256)) return null
  if (!isBase64ish(raw.ciphertext, 32768)) return null
  return {
    v: 1,
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: Math.trunc(iterations),
    salt: String(raw.salt),
    iv: String(raw.iv),
    ciphertext: String(raw.ciphertext),
  }
}

function cleanString(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function parseStatus(value: unknown): VaultKeyStatus {
  return value === 'active' || value === 'retained' || value === 'retired'
    ? value
    : 'retained'
}

function canRead(adminCan: (p: string) => Promise<boolean>) {
  return Promise.all([
    adminCan('backup.create'),
    adminCan('backup.restore'),
    adminCan('settings.update'),
    adminCan('settings.read'),
  ]).then((vals) => vals.some(Boolean))
}

export async function GET() {
  try {
    const admin = await requireAdminContext('settings')
    if (!(await canRead((p) => serverCan(admin, p)))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }
    const supabase = createServiceRoleClient()
    const row = await readVaultRow(supabase, admin.environment, admin.organizationId)
    const vault = normalizeBackupKeyVault(parseValue(row?.value))
    const canReveal =
      (await serverCan(admin, 'backup.restore')) ||
      (await serverCan(admin, 'settings.update'))
    const safeVault = canReveal
      ? vault
      : {
          ...vault,
          keys: vault.keys.map((k) => ({
            ...k,
            blob: { ...k.blob, ciphertext: '', salt: '', iv: '' },
            recovery_blob: k.recovery_blob
              ? { ...k.recovery_blob, ciphertext: '', salt: '', iv: '' }
              : null,
          })),
        }
    return NextResponse.json(
      { vault: safeVault, can_reveal: canReveal },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: 'Servidor sem configuracao de service role.' }, { status: 503 })
    }
    console.error('[backup/vault]', error?.message || error)
    return NextResponse.json({ error: 'Falha ao ler cofre.' }, { status: 500 })
  }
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

    // Nunca aceitar segredo em texto puro.
    for (const forbidden of ['secret', 'passphrase', 'password', 'plaintext', 'key', 'BACKUP_ENCRYPTION_KEY']) {
      if (typeof raw[forbidden] === 'string' && raw[forbidden].trim()) {
        return NextResponse.json(
          { error: 'Segredo em texto puro não é aceito. Envie apenas blob cifrado.' },
          { status: 400 }
        )
      }
    }

    const keyId = cleanString(raw.key_id, 64)
    if (!/^[a-zA-Z0-9._-]{1,64}$/.test(keyId)) {
      return NextResponse.json({ error: 'key_id inválido.' }, { status: 400 })
    }
    const fingerprint = cleanString(raw.fingerprint, 64).toLowerCase()
    if (!/^[a-f0-9]{8,64}$/.test(fingerprint)) {
      return NextResponse.json({ error: 'fingerprint inválido.' }, { status: 400 })
    }
    const blob = parseBlob(raw.blob)
    if (!blob) {
      return NextResponse.json({ error: 'Blob cifrado inválido.' }, { status: 400 })
    }
    const recoveryBlob = raw.recovery_blob ? parseBlob(raw.recovery_blob) : null
    if (raw.recovery_blob && !recoveryBlob) {
      return NextResponse.json({ error: 'Recovery blob inválido.' }, { status: 400 })
    }

    const custodyRaw = raw.custody && typeof raw.custody === 'object' && !Array.isArray(raw.custody)
      ? (raw.custody as Record<string, unknown>)
      : {}
    const custody = {
      holders: Array.isArray(custodyRaw.holders)
        ? custodyRaw.holders.map((h) => cleanString(h, 120)).filter(Boolean).slice(0, 10)
        : [],
      location: cleanString(custodyRaw.location, 200),
      last_verified_at: cleanString(custodyRaw.last_verified_at, 64) || null,
      last_verified_by: cleanString(custodyRaw.last_verified_by, 120) || null,
      notes: cleanString(custodyRaw.notes, 500) || undefined,
    }

    const status = parseStatus(raw.status)
    const now = new Date().toISOString()

    const supabase = createServiceRoleClient()
    const row = await readVaultRow(supabase, admin.environment, admin.organizationId)
    const vault = normalizeBackupKeyVault(parseValue(row?.value))

    const existingIdx = vault.keys.findIndex((k) => k.key_id === keyId)
    const prev = existingIdx >= 0 ? vault.keys[existingIdx] : null

    // Se marcar ativa, rebaixa outras ativas para retained (não apaga).
    let keys = vault.keys.map((k) =>
      status === 'active' && k.key_id !== keyId && k.status === 'active'
        ? { ...k, status: 'retained' as const }
        : k
    )

    const entry: VaultKeyEntry = {
      key_id: keyId,
      fingerprint,
      algorithm: 'AES-256-GCM',
      status,
      created_at: prev?.created_at || now,
      rotated_at: cleanString(raw.rotated_at, 64) || prev?.rotated_at || null,
      blob,
      recovery_blob: recoveryBlob,
      custody,
    }

    if (existingIdx >= 0) {
      keys = keys.map((k) => (k.key_id === keyId ? entry : k))
    } else {
      keys = [entry, ...keys]
    }

    const auditEntry: VaultAuditEntry = {
      id: vaultAuditId(),
      at: now,
      action: prev ? 'archive' : 'archive',
      key_id: keyId,
      fingerprint,
      actor_id: admin.userId != null ? String(admin.userId) : null,
      actor_name:
        (typeof admin.user?.email === 'string' && admin.user.email) || null,
      reason: cleanString(raw.reason, 300) || (prev ? 'Atualização de chave no cofre' : 'Chave arquivada no cofre'),
      ok: true,
      meta: { status, had_previous: Boolean(prev) },
    }

    const nextVault: BackupKeyVault = {
      version: 1,
      keys,
      audit: [auditEntry, ...vault.audit].slice(0, 200),
      updated_at: now,
    }

    const saved = await writeVault(supabase, admin.environment, admin.organizationId, nextVault)

    return NextResponse.json(
      { vault: saved },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: 'Servidor sem configuracao de service role.' }, { status: 503 })
    }
    return NextResponse.json({ error: error?.message || 'Falha ao arquivar no cofre.' }, { status: 500 })
  }
}
