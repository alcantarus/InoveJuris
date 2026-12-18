export type BackupHistoryItem = {
  id?: string | number
  file_name?: string | null
  status?: string | null
  message?: string | null
  created_at?: string | null
  environment?: string | null
  organization_id?: string | null
  size_bytes?: number | null
  sha256?: string | null
  integrity_verified?: boolean | null
  destinations?: string[] | null
  type?: string | null
  mode?: string | null
  drive_link?: string | null
  storage_files?: number | null
  storage_bytes?: number | null
  plaintext_size?: number | null
  plaintext_sha256?: string | null
  encrypted?: boolean | null
  encryption_key_id?: string | null
  encryption_algorithm?: string | null
  schedule_id?: string | null
  schedule_name?: string | null
  [key: string]: unknown
}

type Source = 'catalog' | 'log'
type InternalItem = BackupHistoryItem & { __source: Source }

const BACKUP_FILE_RE =
  /backup-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}-[A-Za-z0-9._-]+\.(?:dump|sql|zip|json)(?:\.enc)?/i

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function positiveNumber(value: unknown): number | null {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

function fileNameFromMessage(message: string | null): string | null {
  if (!message) return null
  const match = message.match(BACKUP_FILE_RE)
  return match ? match[0] : null
}

function validFileName(value: unknown, message: string | null): string | null {
  const name = text(value)
  if (name && name.toLowerCase() !== 'backup') return name
  return fileNameFromMessage(message)
}

function shaFromMessage(message: string | null): string | null {
  if (!message) return null
  const match = message.match(/SHA-256:\s*([a-f0-9]{64})/i)
  return match ? match[1].toLowerCase() : null
}

function driveLinkFromMessage(message: string | null): string | null {
  if (!message) return null
  const match = message.match(/drive_url=(\S+)/i)
  return match && /^https?:\/\//i.test(match[1]) ? match[1] : null
}

function normalizeDestinations(
  raw: BackupHistoryItem,
  status: string | null,
  message: string | null,
  sizeBytes: number | null,
  sha256: string | null
): string[] {
  const destinations = new Set<string>()
  if (Array.isArray(raw.destinations)) {
    for (const destination of raw.destinations) {
      const value = text(destination)?.toLowerCase()
      if (!value) continue
      destinations.add(
        value === 'drive' || value === 'google-drive' ? 'google_drive' : value
      )
    }
  }

  if (message && /\bdrive=ok\b/i.test(message)) destinations.add('google_drive')

  // Falha antes de existir artefato: o catálogo antigo gravava "local" por
  // padrão, mas nenhum arquivo chegou a um destino. Não afirmar destino.
  const failedBeforeArtifact =
    status === 'error' &&
    !sizeBytes &&
    !sha256 &&
    Boolean(message && /\b(EMFILE|too many open files|open\s+['"])/i.test(message))
  if (failedBeforeArtifact) return []

  // Backup web antigo só tinha backup_logs. "drive=skipped" prova que o
  // arquivo foi entregue localmente (download), sem inventar Drive.
  if (
    status === 'success' &&
    destinations.size === 0 &&
    message &&
    /\bdrive=skipped\b/i.test(message)
  ) {
    destinations.add('local')
  }

  return Array.from(destinations)
}

export function normalizeBackupHistoryItem(
  raw: BackupHistoryItem,
  source: Source
): InternalItem {
  const message = text(raw.message)
  const rawStatus = text(raw.status)?.toLowerCase() || null
  const status =
    rawStatus === 'success' || rawStatus === 'succeeded'
      ? 'success'
      : rawStatus === 'error' || rawStatus === 'failure' || rawStatus === 'failed'
        ? 'error'
        : rawStatus
  const sizeBytes = positiveNumber(raw.size_bytes)
  const sha256 = text(raw.sha256)?.toLowerCase() || shaFromMessage(message)
  const rawType = text(raw.type)?.toLowerCase() || null
  const type =
    rawType === 'scheduled' ? 'auto' : rawType || (raw.schedule_id || raw.schedule_name ? 'auto' : null)

  return {
    ...raw,
    __source: source,
    file_name: validFileName(raw.file_name, message),
    status,
    message,
    size_bytes: sizeBytes,
    sha256,
    integrity_verified: raw.integrity_verified === true ? true : null,
    destinations: normalizeDestinations(raw, status, message, sizeBytes, sha256),
    type,
    drive_link: text(raw.drive_link) || driveLinkFromMessage(message),
  }
}

function timestamp(item: BackupHistoryItem): number | null {
  if (!item.created_at) return null
  const value = Date.parse(item.created_at)
  return Number.isFinite(value) ? value : null
}

function sameScope(a: BackupHistoryItem, b: BackupHistoryItem): boolean {
  const environmentA = text(a.environment)
  const environmentB = text(b.environment)
  const organizationA = text(a.organization_id)
  const organizationB = text(b.organization_id)
  return (
    (!environmentA || !environmentB || environmentA === environmentB) &&
    (!organizationA || !organizationB || organizationA === organizationB)
  )
}

function isSameBackup(existing: InternalItem, candidate: InternalItem): boolean {
  // Catálogo e backup_logs são dois registros do mesmo evento. Tentativas
  // repetidas dentro da mesma fonte são eventos distintos e ficam visíveis.
  if (existing.__source === candidate.__source) return false
  if (!sameScope(existing, candidate)) return false
  if (existing.status && candidate.status && existing.status !== candidate.status) {
    return false
  }

  const existingTime = timestamp(existing)
  const candidateTime = timestamp(candidate)
  const exactTime =
    existingTime !== null && candidateTime !== null && existingTime === candidateTime
  const nearTime =
    existingTime !== null &&
    candidateTime !== null &&
    Math.abs(existingTime - candidateTime) <= 5 * 60 * 1000
  const sameMessage = Boolean(
    existing.message && candidate.message && existing.message === candidate.message
  )
  const sameFile = Boolean(
    existing.file_name && candidate.file_name && existing.file_name === candidate.file_name
  )

  if (exactTime && (sameMessage || sameFile)) return true
  if (nearTime && sameFile && sameMessage) return true
  // Registros antigos do agente podiam gravar os dois lados em sequência,
  // com o mesmo arquivo, mas sem a mesma mensagem.
  if (nearTime && sameFile && existing.status === 'success') return true
  return false
}

function enrich(existing: InternalItem, candidate: InternalItem): InternalItem {
  const merged: InternalItem = { ...candidate, ...existing }
  for (const [key, value] of Object.entries(candidate)) {
    const current = merged[key]
    if (current === null || current === undefined || current === '') {
      merged[key] = value
    }
  }

  const destinations = new Set([
    ...(Array.isArray(existing.destinations) ? existing.destinations : []),
    ...(Array.isArray(candidate.destinations) ? candidate.destinations : []),
  ])
  merged.destinations =
    existing.status === 'error' && !merged.size_bytes && !merged.sha256
      ? []
      : Array.from(destinations)
  merged.integrity_verified =
    existing.integrity_verified === true || candidate.integrity_verified === true
      ? true
      : null
  return merged
}

/**
 * Mescla o catálogo rico do agente com backup_logs sem duplicar o evento e
 * sem inventar arquivo/tamanho/integridade/destino que não foi registrado.
 */
export function mergeBackupHistory(
  catalog: BackupHistoryItem[],
  logs: BackupHistoryItem[]
): BackupHistoryItem[] {
  const accepted: InternalItem[] = []

  for (const item of [
    ...catalog.map((entry) => normalizeBackupHistoryItem(entry, 'catalog')),
    ...logs.map((entry) => normalizeBackupHistoryItem(entry, 'log')),
  ]) {
    const index = accepted.findIndex((existing) => isSameBackup(existing, item))
    if (index >= 0) {
      accepted[index] = enrich(accepted[index], item)
    } else {
      accepted.push(item)
    }
  }

  return accepted
    .sort((a, b) => (timestamp(b) || 0) - (timestamp(a) || 0))
    .map(({ __source: _source, ...item }) => item)
}
