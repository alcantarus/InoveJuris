export type VaultKdfName = 'PBKDF2-SHA256'

export type EncryptedVaultBlob = {
  v: 1
  alg: 'AES-256-GCM'
  kdf: VaultKdfName
  iterations: number
  salt: string
  iv: string
  ciphertext: string
}

export type VaultKeyStatus = 'active' | 'retained' | 'retired'

export type VaultCustody = {
  holders: string[]
  location: string
  last_verified_at: string | null
  last_verified_by: string | null
  notes?: string
}

export type VaultKeyEntry = {
  key_id: string
  fingerprint: string
  algorithm: 'AES-256-GCM'
  status: VaultKeyStatus
  created_at: string
  rotated_at: string | null
  blob: EncryptedVaultBlob
  recovery_blob: EncryptedVaultBlob | null
  custody: VaultCustody
}

export type VaultAuditEntry = {
  id: string
  at: string
  action:
    | 'archive'
    | 'reveal'
    | 'reveal_failed'
    | 'custody_verified'
    | 'recovery_generated'
    | 'rotated'
    | 'retired'
  key_id: string | null
  fingerprint: string | null
  actor_id: string | null
  actor_name: string | null
  reason: string | null
  ok: boolean
  meta?: Record<string, unknown>
}

export type BackupKeyVault = {
  version: 1
  keys: VaultKeyEntry[]
  audit: VaultAuditEntry[]
  updated_at: string | null
}

export const EMPTY_BACKUP_KEY_VAULT: BackupKeyVault = {
  version: 1,
  keys: [],
  audit: [],
  updated_at: null,
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function fingerprintSecret(secret: string): Promise<string> {
  const hex = await sha256Hex(secret.trim())
  return hex.slice(0, 16)
}

async function deriveKek(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  )
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      iterations,
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export async function encryptVaultSecret(params: {
  secret: string
  passphrase: string
  iterations?: number
}): Promise<EncryptedVaultBlob> {
  const iterations = params.iterations ?? 600000
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const kek = await deriveKek(params.passphrase, salt, iterations)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    kek,
    encoder.encode(params.secret)
  )
  return {
    v: 1,
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  }
}

export async function decryptVaultSecret(params: {
  blob: EncryptedVaultBlob
  passphrase: string
}): Promise<string> {
  const { blob, passphrase } = params
  if (blob.v !== 1 || blob.alg !== 'AES-256-GCM' || blob.kdf !== 'PBKDF2-SHA256') {
    throw new Error('Formato de cofre não suportado.')
  }
  const salt = fromBase64(blob.salt)
  const iv = fromBase64(blob.iv)
  const ciphertext = fromBase64(blob.ciphertext)
  const kek = await deriveKek(passphrase, salt, blob.iterations)
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    kek,
    ciphertext as BufferSource
  )
  return decoder.decode(plaintext)
}

export function generateRecoveryKey(): string {
  // 32 bytes, exibido como base64url sem padding; fácil de copiar e guardar offline.
  const bytes = randomBytes(32)
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function generateBackupKeyBase64(): string {
  // Mesmo formato do scripts/backup-key.js: 32 bytes aleatórios em base64.
  return toBase64(randomBytes(32))
}

export function normalizeRecoveryKey(input: string): string {
  return input.trim().replace(/\s+/g, '')
}

export async function encryptWithRecoveryKey(params: {
  secret: string
  recoveryKey: string
}): Promise<EncryptedVaultBlob> {
  // A recovery key já é segredo de alta entropia; usamos KDF com menos custo mas
  // salt/iv aleatórios e AES-GCM. Mantemos o mesmo formato de blob.
  return encryptVaultSecret({
    secret: params.secret,
    passphrase: normalizeRecoveryKey(params.recoveryKey),
    iterations: 120000,
  })
}

export async function decryptWithRecoveryKey(params: {
  blob: EncryptedVaultBlob
  recoveryKey: string
}): Promise<string> {
  return decryptVaultSecret({
    blob: params.blob,
    passphrase: normalizeRecoveryKey(params.recoveryKey),
  })
}

export function maskFingerprint(fingerprint: string | null | undefined): string {
  if (!fingerprint) return '—'
  const clean = fingerprint.replace(/[^a-f0-9]/gi, '')
  if (clean.length < 8) return '••••••••'
  return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`
}

export function normalizeBackupKeyVault(value: unknown): BackupKeyVault {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...EMPTY_BACKUP_KEY_VAULT }
  }
  const raw = value as Record<string, unknown>
  const keys = Array.isArray(raw.keys)
    ? raw.keys
        .filter((k): k is Record<string, unknown> => !!k && typeof k === 'object' && !Array.isArray(k))
        .map((k) => {
          const blob = (k.blob || {}) as Record<string, unknown>
          const recoveryBlob =
            k.recovery_blob && typeof k.recovery_blob === 'object' && !Array.isArray(k.recovery_blob)
              ? (k.recovery_blob as Record<string, unknown>)
              : null
          const custody = (k.custody || {}) as Record<string, unknown>
          const status: VaultKeyStatus =
            k.status === 'active' || k.status === 'retained' || k.status === 'retired'
              ? k.status
              : 'retained'
          return {
            key_id: String(k.key_id || '').trim(),
            fingerprint: String(k.fingerprint || '').trim(),
            algorithm: 'AES-256-GCM' as const,
            status,
            created_at: String(k.created_at || ''),
            rotated_at: k.rotated_at ? String(k.rotated_at) : null,
            blob: {
              v: 1 as const,
              alg: 'AES-256-GCM' as const,
              kdf: 'PBKDF2-SHA256' as const,
              iterations: Number(blob.iterations) || 600000,
              salt: String(blob.salt || ''),
              iv: String(blob.iv || ''),
              ciphertext: String(blob.ciphertext || ''),
            },
            recovery_blob: recoveryBlob
              ? {
                  v: 1 as const,
                  alg: 'AES-256-GCM' as const,
                  kdf: 'PBKDF2-SHA256' as const,
                  iterations: Number(recoveryBlob.iterations) || 120000,
                  salt: String(recoveryBlob.salt || ''),
                  iv: String(recoveryBlob.iv || ''),
                  ciphertext: String(recoveryBlob.ciphertext || ''),
                }
              : null,
            custody: {
              holders: Array.isArray(custody.holders)
                ? custody.holders.map((h) => String(h)).filter(Boolean).slice(0, 10)
                : [],
              location: String(custody.location || '').slice(0, 200),
              last_verified_at: custody.last_verified_at ? String(custody.last_verified_at) : null,
              last_verified_by: custody.last_verified_by ? String(custody.last_verified_by) : null,
              notes: custody.notes ? String(custody.notes).slice(0, 500) : undefined,
            },
          } satisfies VaultKeyEntry
        })
        .filter((k) => k.key_id)
    : []

  const audit = Array.isArray(raw.audit)
    ? raw.audit
        .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object' && !Array.isArray(a))
        .slice(0, 200)
        .map((a) => ({
          id: String(a.id || ''),
          at: String(a.at || ''),
          action: String(a.action || 'archive') as VaultAuditEntry['action'],
          key_id: a.key_id ? String(a.key_id) : null,
          fingerprint: a.fingerprint ? String(a.fingerprint) : null,
          actor_id: a.actor_id ? String(a.actor_id) : null,
          actor_name: a.actor_name ? String(a.actor_name) : null,
          reason: a.reason ? String(a.reason) : null,
          ok: Boolean(a.ok),
          meta: a.meta && typeof a.meta === 'object' && !Array.isArray(a.meta) ? (a.meta as Record<string, unknown>) : undefined,
        }))
    : []

  return {
    version: 1,
    keys,
    audit,
    updated_at: raw.updated_at ? String(raw.updated_at) : null,
  }
}

export function vaultAuditId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `vault-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`
}
