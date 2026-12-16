// F3/F4 — Vínculos sem DELETE e guarda compartilhada como regra.
// Contrato para Documentos (outro agente integra): chame
// `evaluateSharedCustody({ guardianshipTypes, activeGuardianIds, waiver })`
// antes de gerar procuração/contrato de menor; `blocked=true` entra como
// pendência daquele cliente na matriz do lote (não trava o lote inteiro).

export type GuardianEndReason = 'troca_guarda' | 'falecimento' | 'maioridade' | 'emancipacao' | 'correcao' | 'outro'

export const GUARDIAN_END_REASONS: GuardianEndReason[] = [
  'troca_guarda', 'falecimento', 'maioridade', 'emancipacao', 'correcao', 'outro',
]

export interface GuardianLinkLike {
  id?: number
  related_client_id: number
  relationship_type: string
  relationship_label?: string | null
  guardianship_type?: string | null
  is_primary: boolean
  valid_from?: string | null
  valid_until?: string | null
}

export interface SharedCustodyWaiver {
  id?: number
  client_id: number
  reason: string
  created_by?: number | null
  created_at?: string | null
  valid_from?: string | null
  valid_until?: string | null
  /** escopo opcional: 'procuracao' | 'contrato' | null = geral */
  scope?: string | null
}

export function isSharedCustody(guardianshipType: string | null | undefined): boolean {
  return String(guardianshipType || '').toLowerCase().includes('compartilhada')
}

export function activeGuardianLinks<T extends GuardianLinkLike>(links: T[], onDate?: string): T[] {
  const ref = onDate || new Date().toISOString().slice(0, 10)
  return (links || []).filter(link =>
    (!link.valid_from || link.valid_from <= ref) && (!link.valid_until || link.valid_until >= ref))
}

export function waiverIsActive(waiver: SharedCustodyWaiver | null | undefined, onDate?: string, scope?: string): boolean {
  if (!waiver || !String(waiver.reason || '').trim()) return false
  const ref = onDate || new Date().toISOString().slice(0, 10)
  if (waiver.valid_from && waiver.valid_from > ref) return false
  if (waiver.valid_until && waiver.valid_until < ref) return false
  if (scope && waiver.scope && waiver.scope !== scope) return false
  return true
}

/**
 * D5: guarda compartilhada exige os dois responsáveis vigentes para
 * procuração/contrato, ou dispensa registrada (motivo + autor + data).
 */
export function evaluateSharedCustody(input: {
  links: GuardianLinkLike[]
  waiver?: SharedCustodyWaiver | null
  onDate?: string
  scope?: 'procuracao' | 'contrato'
}): {
  sharedCustody: boolean
  activeGuardians: number
  requiredGuardians: number
  blocked: boolean
  waived: boolean
  reason?: string
} {
  const active = activeGuardianLinks(input.links, input.onDate)
  const shared = active.some(link => isSharedCustody(link.guardianship_type))
  const distinct = new Set(active.map(link => Number(link.related_client_id))).size
  if (!shared) {
    return { sharedCustody: false, activeGuardians: distinct, requiredGuardians: distinct > 0 ? 1 : 0, blocked: false, waived: false }
  }
  if (distinct >= 2) {
    return { sharedCustody: true, activeGuardians: distinct, requiredGuardians: 2, blocked: false, waived: false }
  }
  const waived = waiverIsActive(input.waiver, input.onDate, input.scope)
  return {
    sharedCustody: true,
    activeGuardians: distinct,
    requiredGuardians: 2,
    blocked: !waived,
    waived,
    reason: waived
      ? undefined
      : 'Guarda compartilhada exige os dois responsáveis vigentes ou dispensa registrada (motivo, autor e data).',
  }
}

/**
 * Diff de vínculos (espelho da RPC F3): o que sai da tela é ENCERRADO
 * (valid_until + motivo), nunca deletado; o que fica é atualizado;
 * o que entra é inserido. Identidade do vínculo: related + tipo.
 */
export function diffGuardianLinks(
  current: GuardianLinkLike[],
  desired: GuardianLinkLike[],
  opts: { endDate: string; endReason: GuardianEndReason },
): {
  toInsert: GuardianLinkLike[]
  toUpdate: GuardianLinkLike[]
  toClose: Array<GuardianLinkLike & { valid_until: string; end_reason: GuardianEndReason; is_primary: false }>
} {
  const key = (l: GuardianLinkLike) => `${Number(l.related_client_id)}:${l.relationship_type}`
  const currentActive = activeGuardianLinks(current, opts.endDate)
  const desiredByKey = new Map(desired.map(l => [key(l), l]))
  const currentByKey = new Map(currentActive.map(l => [key(l), l]))

  const toInsert = desired.filter(l => !currentByKey.has(key(l)))
  const toUpdate = desired.filter(l => currentByKey.has(key(l)))
    .map(l => ({ ...l, id: currentByKey.get(key(l))?.id }))
  const toClose = currentActive
    .filter(l => !desiredByKey.has(key(l)))
    .map(l => ({ ...l, valid_until: opts.endDate, end_reason: opts.endReason, is_primary: false as const }))
  return { toInsert, toUpdate, toClose }
}
