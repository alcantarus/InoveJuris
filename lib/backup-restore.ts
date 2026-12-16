// A6 (auditoria 16/12/2026): validação do restore de backup, pura e
// testável. A rota (app/api/backup/restore) só executa o que passar aqui.
//
// Antes, linha sem environment/organization passava e o upsert com
// service_role atualizava pela PK a linha de outro escopo; o manifesto era
// opcional e não havia limite de ZIP/entradas (zip bomb) nem dedupe.
// Agora:
// - manifesto OBRIGATÓRIO, com environment+organization da sessão e
//   SHA-256 + contagem por tabela conferidos contra o conteúdo;
// - limites de tamanho do ZIP, nº de entradas, tamanho descompactado por
//   entrada e total, e razão de compressão;
// - entrada duplicada (mesma tabela duas vezes) recusa o restore inteiro;
// - environment/organization FORÇADOS em toda linha de tabela escopada
//   (linha que declara escopo divergente recusa a tabela, não é reescrita
//   em silêncio para o nosso escopo);
// - PK duplicada dentro da tabela: idêntica deduplica, conflitante recusa.
// A conferência da linha EXISTENTE no banco (escopo antes do upsert) fica
// na rota, que tem o cliente service_role.

import { createHash } from 'node:crypto'
import {
  BACKUP_PARENT_SCOPED_TABLES,
  backupTableScope,
  sanitizeBackupRows,
} from './backup-tables'

export const RESTORE_LIMITS = {
  /** ZIP comprimido máximo aceito no upload. */
  maxZipBytes: 100 * 1024 * 1024,
  /** Entradas no ZIP (tabelas + manifesto + erros). */
  maxEntries: 200,
  /** JSON descompactado máximo por tabela. */
  maxEntryBytes: 64 * 1024 * 1024,
  /** Soma descompactada máxima (zip bomb). */
  maxTotalUncompressedBytes: 256 * 1024 * 1024,
  /** Razão descompactado/comprimido máxima por entrada. */
  maxCompressionRatio: 200,
  /** Linhas máximo por tabela. */
  maxRowsPerTable: 200_000,
} as const

export type RestoreManifestTable = {
  table: string
  rows: number
  sha256?: string
}

export type RestoreManifest = {
  version?: number
  environment?: string
  organization_id?: string | null
  generated_at?: string
  tables?: RestoreManifestTable[]
}

export type RestoreEntryInfo = {
  /** Nome completo dentro do ZIP (com caminho, se houver). */
  entryName: string
  isDirectory: boolean
  compressedSize: number
  uncompressedSize: number
}

export function sha256Hex(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

/** Nome de tabela a partir da entrada; caminho dentro do ZIP é recusado. */
export function tableNameFromEntry(entryName: string): string | null {
  if (entryName.includes('/') || entryName.includes('\\')) return null
  if (!/^[A-Za-z0-9_]+\.json$/i.test(entryName)) return null
  return entryName.slice(0, -'.json'.length)
}

/**
 * Limites estruturais do ZIP, antes de descompactar qualquer JSON.
 * Retorna a mensagem de recusa ou null se estiver dentro dos limites.
 */
export function validateRestoreZipStructure(
  zipBytes: number,
  entries: RestoreEntryInfo[]
): string | null {
  if (zipBytes > RESTORE_LIMITS.maxZipBytes) {
    return `Arquivo excede o limite de ${Math.round(RESTORE_LIMITS.maxZipBytes / 1024 / 1024)} MB para restore.`
  }
  const files = entries.filter((entry) => !entry.isDirectory)
  if (files.length > RESTORE_LIMITS.maxEntries) {
    return `ZIP com ${files.length} arquivos excede o limite de ${RESTORE_LIMITS.maxEntries} entradas.`
  }
  const seen = new Set<string>()
  let totalUncompressed = 0
  for (const entry of files) {
    const key = entry.entryName.toLowerCase()
    if (seen.has(key)) {
      return `ZIP com entrada duplicada (${entry.entryName}). Restore recusado: não dá para saber qual cópia vale.`
    }
    seen.add(key)
    if (entry.uncompressedSize > RESTORE_LIMITS.maxEntryBytes) {
      return `Entrada ${entry.entryName} descompacta para mais de ${Math.round(RESTORE_LIMITS.maxEntryBytes / 1024 / 1024)} MB. Restore recusado.`
    }
    totalUncompressed += entry.uncompressedSize
    if (totalUncompressed > RESTORE_LIMITS.maxTotalUncompressedBytes) {
      return 'ZIP descompacta para tamanho acima do limite (possível zip bomb). Restore recusado.'
    }
    if (
      entry.compressedSize > 0 &&
      entry.uncompressedSize / entry.compressedSize > RESTORE_LIMITS.maxCompressionRatio
    ) {
      return `Entrada ${entry.entryName} com razão de compressão suspeita. Restore recusado.`
    }
  }
  return null
}

/**
 * Manifesto obrigatório e do mesmo escopo da sessão. Backup antigo sem
 * manifesto (ou sem hash por tabela) não é mais restaurável por esta rota:
 * sem manifesto não há como provar de qual ambiente/organização ele veio.
 */
export function validateRestoreManifest(
  manifest: RestoreManifest | null,
  scope: { environment: string; organizationId: string }
): string | null {
  if (!manifest) {
    return 'Backup sem manifesto (_manifest.json). Restore recusado: gere um backup novo para restaurar.'
  }
  if (!manifest.environment || manifest.environment !== scope.environment) {
    return `Backup do ambiente "${manifest.environment ?? 'desconhecido'}" não pode ser restaurado em "${scope.environment}".`
  }
  if (!manifest.organization_id || manifest.organization_id !== scope.organizationId) {
    return 'Backup de outra organização (ou sem organização no manifesto). Restore cruzado bloqueado.'
  }
  if (!Array.isArray(manifest.tables) || manifest.tables.length === 0) {
    return 'Manifesto sem a lista de tabelas com hash. Restore recusado: gere um backup novo.'
  }
  for (const entry of manifest.tables) {
    if (!entry || typeof entry.table !== 'string' || typeof entry.sha256 !== 'string') {
      return 'Manifesto sem hash SHA-256 de todas as tabelas. Restore recusado: gere um backup novo.'
    }
  }
  return null
}

/** Confere conteúdo de uma tabela contra o manifesto (hash + contagem). */
export function validateManifestTableContent(
  manifest: RestoreManifest,
  table: string,
  content: string,
  rowCount: number
): string | null {
  const entry = (manifest.tables ?? []).find((item) => item.table === table)
  if (!entry) {
    return `Tabela ${table} não consta no manifesto. Restore recusado.`
  }
  if (entry.sha256 !== sha256Hex(content)) {
    return `Hash da tabela ${table} não bate com o manifesto (arquivo alterado ou corrompido). Restore recusado.`
  }
  if (entry.rows !== rowCount) {
    return `Contagem de linhas de ${table} (${rowCount}) não bate com o manifesto (${entry.rows}). Restore recusado.`
  }
  return null
}

export type NormalizedRestoreRows = {
  rows?: Record<string, unknown>[]
  error?: string
  /** Linhas idênticas repetidas que foram deduplicadas. */
  deduped: number
  removedColumns: string[]
}

/**
 * Força environment/organization em TODA linha (conforme a classificação
 * de escopo da tabela), recusa linha que declara escopo divergente,
 * deduplica PK repetida idêntica e remove coluna sensível.
 */
export function normalizeRestoreRows(
  table: string,
  rows: unknown[],
  scope: { environment: string; organizationId: string }
): NormalizedRestoreRows {
  const fail = (error: string): NormalizedRestoreRows => ({
    error,
    deduped: 0,
    removedColumns: [],
  })

  if (rows.length > RESTORE_LIMITS.maxRowsPerTable) {
    return fail(
      `${rows.length} linhas excedem o limite de ${RESTORE_LIMITS.maxRowsPerTable} por tabela.`
    )
  }
  const objects = rows.filter(
    (row): row is Record<string, unknown> =>
      row !== null && typeof row === 'object' && !Array.isArray(row)
  )
  if (objects.length !== rows.length) {
    return fail('Contém linhas que não são objetos JSON.')
  }

  const kind = backupTableScope(table)
  const parentScoped = table in BACKUP_PARENT_SCOPED_TABLES
  const forceEnvironment = kind !== 'global' && !parentScoped
  const forceOrganization = kind === 'organization'

  const normalized: Record<string, unknown>[] = []
  for (const row of objects) {
    if (row.environment != null && row.environment !== scope.environment) {
      return fail(
        `Linha de outro ambiente ("${String(row.environment)}"). Esperado "${scope.environment}". Tabela inteira recusada.`
      )
    }
    if (row.organization_id != null && row.organization_id !== scope.organizationId) {
      return fail(
        'Linha de outra organização. Restore cruzado bloqueado: tabela inteira recusada.'
      )
    }
    const copy = { ...row }
    // Força mesmo quando a coluna não veio no ZIP: é o furo do A6 (linha
    // sem escopo atualizava pela PK a linha de produção a partir de
    // homologação). Junção sem coluna de escopo (contract_diseases) não
    // ganha coluna inventada — o escopo dela é conferido pelo pai na rota.
    if (forceEnvironment) copy.environment = scope.environment
    if (forceOrganization) copy.organization_id = scope.organizationId
    normalized.push(copy)
  }

  // Dedupe por PK (id): repetida idêntica sai; repetida conflitante recusa
  // (upsert de lote com PK repetida falha no Postgres e mascarava o erro).
  const byId = new Map<string, string>()
  const dedupedRows: Record<string, unknown>[] = []
  let deduped = 0
  for (const row of normalized) {
    if (row.id == null) {
      dedupedRows.push(row)
      continue
    }
    const key = String(row.id)
    const fingerprint = JSON.stringify(row)
    const previous = byId.get(key)
    if (previous !== undefined) {
      if (previous === fingerprint) {
        deduped += 1
        continue
      }
      return fail(
        `Linhas duplicadas e conflitantes para o id ${key}. Tabela inteira recusada.`
      )
    }
    byId.set(key, fingerprint)
    dedupedRows.push(row)
  }

  const { rows: safeRows, removedColumns } = sanitizeBackupRows(table, dedupedRows)
  return { rows: safeRows, deduped, removedColumns }
}

/**
 * Linha existente no banco está fora do escopo do restore? Usado pela rota
 * antes do upsert: PK que já existe em outro ambiente/organização nunca é
 * sobrescrita, mesmo que a linha do ZIP venha sem escopo.
 */
export function existingRowOutOfScope(
  existing: { environment?: unknown; organization_id?: unknown },
  scope: { environment: string; organizationId: string }
): boolean {
  if (existing.environment != null && existing.environment !== scope.environment) {
    return true
  }
  if (
    existing.organization_id != null &&
    existing.organization_id !== scope.organizationId
  ) {
    return true
  }
  return false
}
