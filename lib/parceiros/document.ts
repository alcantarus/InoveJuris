// Identidade única por documento: normalização, validação e dedupe.
// Exceções explícitas (fora do índice único): sem documento, estrangeiro.

export type DocumentType = 'cpf' | 'cnpj' | 'estrangeiro' | 'outro'

export function normalizeDocument(value: unknown): string | null {
  if (value == null) return null
  const digits = String(value).replace(/\D/g, '')
  return digits ? digits : null
}

export function inferDocumentType(input: {
  document?: string | null
  personType?: string | null
  documentType?: string | null
}): DocumentType | null {
  if (input.documentType === 'estrangeiro' || input.documentType === 'outro') return input.documentType
  const digits = normalizeDocument(input.document)
  if (!digits) return null
  if (digits.length === 11) return 'cpf'
  if (digits.length === 14) return 'cnpj'
  if (input.personType === 'Pessoa Jurídica') return 'cnpj'
  if (input.personType === 'Pessoa Física') return 'cpf'
  return 'outro'
}

/** document_normalized gravável: nulo para sem-documento/estrangeiro (fora do índice único). */
export function documentNormalizedForIndex(input: {
  document?: string | null
  personType?: string | null
  documentType?: string | null
}): string | null {
  const type = inferDocumentType(input)
  if (type !== 'cpf' && type !== 'cnpj') return null
  return normalizeDocument(input.document)
}

function checkDigits(digits: string, weights: number[]): number {
  const sum = weights.reduce((acc, w, i) => acc + Number(digits[i]) * w, 0)
  const rest = sum % 11
  return rest < 2 ? 0 : 11 - rest
}

export function isValidCpf(value: unknown): boolean {
  const d = normalizeDocument(value)
  if (!d || d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  return checkDigits(d, [10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[9])
    && checkDigits(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[10])
}

export function isValidCnpj(value: unknown): boolean {
  const d = normalizeDocument(value)
  if (!d || d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false
  return checkDigits(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[12])
    && checkDigits(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[13])
}

export function validateDocument(input: {
  document?: string | null
  personType?: string | null
  documentType?: string | null
  required?: boolean
}): { ok: boolean; reason?: string; normalized: string | null; type: DocumentType | null } {
  const type = inferDocumentType(input)
  const normalized = documentNormalizedForIndex(input)
  if (!normalizeDocument(input.document) && !String(input.document || '').trim()) {
    return input.required
      ? { ok: false, reason: 'Documento é obrigatório.', normalized: null, type }
      : { ok: true, normalized: null, type }
  }
  if (type === 'cpf' && !isValidCpf(input.document)) return { ok: false, reason: 'CPF inválido.', normalized, type }
  if (type === 'cnpj' && !isValidCnpj(input.document)) return { ok: false, reason: 'CNPJ inválido.', normalized, type }
  return { ok: true, normalized, type }
}

export interface DedupeCandidate {
  id: number
  name: string
  document?: string | null
  document_normalized?: string | null
  birthDate?: string | null
  roles?: string[]
}

export type DedupeResult =
  | { kind: 'exact_document'; person: DedupeCandidate }
  | { kind: 'possible'; people: DedupeCandidate[] }
  | { kind: 'none' }

function normalizeName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ')
}

/**
 * Dedupe antes de criar pessoa: documento normalizado igual = reaproveitar
 * (nunca criar outro). Sem documento: aviso por nome+nascimento, sem bloquear.
 */
export function findDuplicate(
  input: { name: string; document?: string | null; documentType?: string | null; birthDate?: string | null },
  candidates: DedupeCandidate[],
): DedupeResult {
  const normalized = documentNormalizedForIndex(input)
  if (normalized) {
    const exact = candidates.find(c => (c.document_normalized || normalizeDocument(c.document)) === normalized)
    if (exact) return { kind: 'exact_document', person: exact }
  }
  const name = normalizeName(input.name || '')
  const possible = candidates.filter(c =>
    normalizeName(c.name || '') === name
    && (!input.birthDate || !c.birthDate || String(c.birthDate).slice(0, 10) === String(input.birthDate).slice(0, 10)))
  return possible.length ? { kind: 'possible', people: possible } : { kind: 'none' }
}

/** Grupos de documento repetido para o relatório de mesclagem assistida (D7). */
export function duplicateDocumentGroups<T extends DedupeCandidate>(people: T[]): Array<{ document_normalized: string; people: T[] }> {
  const byDoc = new Map<string, T[]>()
  for (const person of people) {
    const doc = person.document_normalized || normalizeDocument(person.document)
    if (!doc || (doc.length !== 11 && doc.length !== 14)) continue
    byDoc.set(doc, [...(byDoc.get(doc) || []), person])
  }
  return [...byDoc.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([document_normalized, group]) => ({ document_normalized, people: group }))
}
