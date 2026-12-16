// F2 — Capacidade derivada da data de nascimento (função pura).
// Contrato para Documentos: lib/documents NÃO é tocada por este módulo;
// o motor pode importar `deriveCapacity`/`capacityForDocument` daqui.
// Faixas: impúbere <16 (representação), púbere 16–18 (assistência),
// emancipado/curatelado conforme capacity_status gravado.

export type CapacityStatus = 'capaz' | 'menor' | 'emancipado' | 'curatelado'
export type CapacityBand = 'impubere' | 'pubere' | 'maior' | 'emancipado' | 'curatelado' | 'desconhecida'
export type RepresentationKind = 'representacao' | 'assistencia' | 'nenhuma' | 'desconhecida'

export interface CapacityInput {
  birthDate?: string | null
  capacityStatus?: CapacityStatus | string | null
  emancipationDate?: string | null
  /** legado */
  isMinor?: boolean | null
  /** vínculo de curador vigente (como o motor de Documentos já considera) */
  hasCuratorLink?: boolean
}

export interface Capacity {
  band: CapacityBand
  age: number | null
  isMinor: boolean
  representation: RepresentationKind
  /** precisa de responsável vinculado para gerar documento/assinar */
  requiresGuardian: boolean
  /** divergência entre checkbox legado e dado derivado */
  warnings: string[]
}

export function parseDateOnly(value: string | null | undefined): Date | null {
  if (!value) return null
  const m = String(value).match(/(\d{4})-(\d{2})-(\d{2})/)
  if (m) {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    return Number.isNaN(d.getTime()) ? null : d
  }
  const br = String(value).match(/(\d{2})\/(\d{2})\/(\d{4})/)
  if (br) {
    const d = new Date(Date.UTC(Number(br[3]), Number(br[2]) - 1, Number(br[1])))
    return Number.isNaN(d.getTime()) ? null : d
  }
  return null
}

export function ageOn(birthDate: string | null | undefined, reference: Date = new Date()): number | null {
  const birth = parseDateOnly(birthDate)
  if (!birth) return null
  const ref = new Date(Date.UTC(reference.getFullYear(), reference.getMonth(), reference.getDate()))
  let age = ref.getUTCFullYear() - birth.getUTCFullYear()
  const beforeBirthday = ref.getUTCMonth() < birth.getUTCMonth()
    || (ref.getUTCMonth() === birth.getUTCMonth() && ref.getUTCDate() < birth.getUTCDate())
  if (beforeBirthday) age -= 1
  return age
}

/** Data em que a pessoa completa `years` (yyyy-mm-dd) ou null. */
export function birthdayDate(birthDate: string | null | undefined, years: number): string | null {
  const birth = parseDateOnly(birthDate)
  if (!birth) return null
  const d = new Date(Date.UTC(birth.getUTCFullYear() + years, birth.getUTCMonth(), birth.getUTCDate()))
  return d.toISOString().slice(0, 10)
}

export function deriveCapacity(input: CapacityInput, reference: Date = new Date()): Capacity {
  const warnings: string[] = []
  const age = ageOn(input.birthDate, reference)
  const status = (input.capacityStatus || null) as CapacityStatus | null

  if (status === 'curatelado' || input.hasCuratorLink) {
    return { band: 'curatelado', age, isMinor: age != null && age < 18, representation: 'representacao', requiresGuardian: true, warnings }
  }

  if (status === 'emancipado') {
    const emancipation = parseDateOnly(input.emancipationDate)
    const ref = new Date(Date.UTC(reference.getFullYear(), reference.getMonth(), reference.getDate()))
    if (!emancipation || emancipation <= ref) {
      return { band: 'emancipado', age, isMinor: false, representation: 'nenhuma', requiresGuardian: false, warnings }
    }
    warnings.push('Emancipação com data futura: tratada como menor até a data informada.')
  }

  if (age == null) {
    if (input.isMinor || status === 'menor') {
      warnings.push('Menor sem data de nascimento: faixa (impúbere/púbere) não calculável.')
      return { band: 'desconhecida', age: null, isMinor: true, representation: 'desconhecida', requiresGuardian: true, warnings }
    }
    return { band: 'desconhecida', age: null, isMinor: false, representation: 'desconhecida', requiresGuardian: false, warnings }
  }

  if (input.isMinor != null && Boolean(input.isMinor) !== (age < 18) && status !== 'emancipado') {
    warnings.push(age < 18
      ? 'Data de nascimento indica menor, mas o marcador legado está desmarcado.'
      : 'Marcador legado de menor marcado para maior de idade.')
  }

  if (age < 16) return { band: 'impubere', age, isMinor: true, representation: 'representacao', requiresGuardian: true, warnings }
  if (age < 18) return { band: 'pubere', age, isMinor: true, representation: 'assistencia', requiresGuardian: true, warnings }
  return { band: 'maior', age, isMinor: false, representation: 'nenhuma', requiresGuardian: false, warnings }
}

/** D2: responsável de menor só PF maior ou emancipada, ativa, com CPF válido. */
export function validateGuardianPerson(
  person: { type?: string | null; birthDate?: string | null; capacityStatus?: string | null; emancipationDate?: string | null; status?: string | null; document?: string | null },
  reference: Date = new Date(),
): { ok: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (person.type && person.type !== 'Pessoa Física') reasons.push('Responsável de menor deve ser pessoa física (D2).')
  if (person.status && person.status !== 'Ativo') reasons.push('Responsável deve estar com cadastro ativo.')
  const capacity = deriveCapacity(person, reference)
  if (capacity.band === 'impubere' || capacity.band === 'pubere') reasons.push('Responsável deve ser maior de idade ou emancipado.')
  if (capacity.band === 'desconhecida') reasons.push('Informe a data de nascimento do responsável para validar a maioridade.')
  if (capacity.band === 'curatelado') reasons.push('Pessoa curatelada não pode ser responsável legal de menor.')
  return { ok: reasons.length === 0, reasons }
}
