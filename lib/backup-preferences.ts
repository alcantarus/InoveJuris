/**
 * Preferencias de backup do InoveJuris.
 *
 * Ficam em `system_settings` na chave `backup_preferences` e sao lidas tanto
 * pelo navegador (UI) quanto pelo agente local. O pedido de backup guarda um
 * snapshot dessas opcoes, para que uma alteracao no meio do caminho nao mude
 * o que o agente vai executar.
 */

export type BackupMode = 'completo' | 'banco' | 'storage'
export type BackupRetention = 'gfs' | '30d' | '90d' | '365d'
export type BackupFrequency = 'diario' | '12h' | 'semanal' | 'mensal'

export type BackupPreferences = {
  mode: BackupMode
  include_storage: boolean
  upload_drive: boolean
  /** Sempre true: integridade e requisito de seguranca, nao opcao. */
  verify_integrity: boolean
  email_on_failure: boolean
  retry_failures: boolean
  retry_limit: number
  schedule_enabled: boolean
  frequency: BackupFrequency
  time: string
  retention: BackupRetention
  retention_days: number
  alert_email: string
  updated_at: string | null
  updated_by: string | null
}

export const BACKUP_PREFERENCES_KEY = 'backup_preferences'

export const DEFAULT_BACKUP_PREFERENCES: BackupPreferences = {
  mode: 'completo',
  include_storage: true,
  upload_drive: true,
  verify_integrity: true,
  email_on_failure: true,
  retry_failures: true,
  retry_limit: 3,
  schedule_enabled: false,
  frequency: '12h',
  time: '02:00',
  retention: 'gfs',
  retention_days: 30,
  alert_email: '',
  updated_at: null,
  updated_by: null,
}

const MODES: BackupMode[] = ['completo', 'banco', 'storage']
const RETENTIONS: BackupRetention[] = ['gfs', '30d', '90d', '365d']
const FREQUENCIES: BackupFrequency[] = ['diario', '12h', 'semanal', 'mensal']

function asRecord(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function asTime(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const match = value.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/)
  return match ? match[0] : fallback
}

export function normalizeBackupPreferences(value: unknown): BackupPreferences {
  const input = asRecord(value)
  const mode = MODES.includes(input.mode as BackupMode)
    ? (input.mode as BackupMode)
    : DEFAULT_BACKUP_PREFERENCES.mode
  const retention = RETENTIONS.includes(input.retention as BackupRetention)
    ? (input.retention as BackupRetention)
    : DEFAULT_BACKUP_PREFERENCES.retention
  const frequency = FREQUENCIES.includes(input.frequency as BackupFrequency)
    ? (input.frequency as BackupFrequency)
    : DEFAULT_BACKUP_PREFERENCES.frequency

  const retryLimitRaw = Number(input.retry_limit)
  const retry_limit = Number.isFinite(retryLimitRaw)
    ? Math.min(10, Math.max(1, Math.trunc(retryLimitRaw)))
    : DEFAULT_BACKUP_PREFERENCES.retry_limit

  const retentionDaysRaw = Number(input.retention_days)
  const retention_days = Number.isFinite(retentionDaysRaw)
    ? Math.min(3650, Math.max(1, Math.trunc(retentionDaysRaw)))
    : DEFAULT_BACKUP_PREFERENCES.retention_days

  return {
    mode,
    // "somente banco" nunca inclui storage, mesmo que o flag venha true.
    include_storage: mode === 'banco' ? false : asBoolean(input.include_storage, true),
    upload_drive: asBoolean(input.upload_drive, true),
    verify_integrity: true,
    email_on_failure: asBoolean(input.email_on_failure, true),
    retry_failures: asBoolean(input.retry_failures, true),
    retry_limit,
    schedule_enabled: asBoolean(input.schedule_enabled, false),
    frequency,
    time: asTime(input.time, DEFAULT_BACKUP_PREFERENCES.time),
    retention,
    retention_days,
    alert_email:
      typeof input.alert_email === 'string' ? input.alert_email.trim().slice(0, 320) : '',
    updated_at: typeof input.updated_at === 'string' ? input.updated_at : null,
    updated_by: typeof input.updated_by === 'string' ? input.updated_by : null,
  }
}

/** Dias de retencao efetivos para os modos por tempo; GFS usa a regra propria. */
export function retentionDaysFor(preferences: BackupPreferences): number {
  if (preferences.retention === '30d') return 30
  if (preferences.retention === '90d') return 90
  if (preferences.retention === '365d') return 365
  return 0
}

/** Snapshot enxuto enviado ao agente junto do pedido de backup. */
export type BackupRequestOptions = {
  mode: BackupMode
  include_storage: boolean
  upload_drive: boolean
  verify_integrity: boolean
  email_on_failure: boolean
  retry_failures: boolean
  retry_limit: number
  retention: BackupRetention
  retention_days: number
  alert_email: string
}

export function toRequestOptions(
  preferences: BackupPreferences
): BackupRequestOptions {
  return {
    mode: preferences.mode,
    include_storage: preferences.include_storage,
    upload_drive: preferences.upload_drive,
    verify_integrity: true,
    email_on_failure: preferences.email_on_failure,
    retry_failures: preferences.retry_failures,
    retry_limit: preferences.retry_limit,
    retention: preferences.retention,
    retention_days: preferences.retention_days,
    alert_email: preferences.alert_email,
  }
}
