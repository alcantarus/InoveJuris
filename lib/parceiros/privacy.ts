// F6 — LGPD de menor: permissão, minimização e retenção configurável.
// D4: clients.minor.read sem concessão ampla (SQL F6 só cria o slug);
// retenção configurável por organização, SEM prazo definitivo inventado:
// null = não expurgar automaticamente até o escritório definir (D4).

export const MINOR_READ_PERMISSION = 'clients.minor.read'

export interface RetentionConfig {
  /** dias para snapshot de documentos de menor; null = indefinido/não expurgar */
  documentSnapshotDays: number | null
  /** dias após fim do vínculo p/ responsável sem papel cliente; null = não expurgar */
  guardianAfterLinkDays: number | null
  /** dias para trilha de auditoria de vínculos */
  auditDays: number | null
}

export const DEFAULT_RETENTION: RetentionConfig = {
  documentSnapshotDays: null,
  guardianAfterLinkDays: null,
  auditDays: null,
}

/** true somente se há prazo definido E vencido. Sem prazo, nunca expurga. */
export function retentionExpired(days: number | null | undefined, sinceIso: string, reference: Date = new Date()): boolean {
  if (days == null || days < 0) return false
  const since = new Date(sinceIso)
  if (Number.isNaN(since.getTime())) return false
  return reference.getTime() - since.getTime() > days * 86_400_000
}

/** Minimização: campos que nunca vão para listagem/picker/busca. */
export const SENSITIVE_PERSON_FIELDS = ['inssPassword', 'pisNisNit', 'lgpd_consent', 'lgpd_source'] as const

export function stripSensitiveFields<T extends Record<string, unknown>>(person: T): T {
  const copy = { ...person }
  for (const field of SENSITIVE_PERSON_FIELDS) delete copy[field]
  return copy
}
