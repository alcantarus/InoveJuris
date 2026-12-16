// Papéis do cadastro único de pessoas (módulo Parceiros).
// `clients` continua sendo a tabela física; o papel diz o que a pessoa é
// para o escritório. D1: cliente/responsavel/indicador/fornecedor na UI;
// parte_contraria/testemunha só no schema até haver fluxo que os use.

export const PARTNER_ROLES = [
  'cliente',
  'responsavel',
  'indicador',
  'fornecedor',
  'parte_contraria',
  'testemunha',
] as const

export type PartnerRole = (typeof PARTNER_ROLES)[number]

/** Papéis liberados na UI (D1). Os demais existem no schema. */
export const UI_PARTNER_ROLES: PartnerRole[] = ['cliente', 'responsavel', 'indicador', 'fornecedor']

export const ROLE_LABELS: Record<PartnerRole, string> = {
  cliente: 'Cliente',
  responsavel: 'Responsável legal',
  indicador: 'Indicador',
  fornecedor: 'Fornecedor',
  parte_contraria: 'Parte contrária',
  testemunha: 'Testemunha',
}

export type RoleSource = 'cadastro' | 'vinculo_responsavel' | 'lead' | 'manual' | 'migracao' | 'indicador_legado'

export interface ClientRoleRow {
  id?: number
  client_id: number
  role: PartnerRole
  valid_from?: string | null
  valid_until?: string | null
  source?: string | null
}

export function isPartnerRole(value: unknown): value is PartnerRole {
  return typeof value === 'string' && (PARTNER_ROLES as readonly string[]).includes(value)
}

/** Papéis vigentes numa data (ISO yyyy-mm-dd). Sem valid_until = vigente. */
export function activeRoles(rows: ClientRoleRow[] | null | undefined, onDate?: string): PartnerRole[] {
  const ref = onDate || new Date().toISOString().slice(0, 10)
  const out: PartnerRole[] = []
  for (const row of rows || []) {
    if (!isPartnerRole(row.role)) continue
    if (row.valid_from && row.valid_from > ref) continue
    if (row.valid_until && row.valid_until < ref) continue
    if (!out.includes(row.role)) out.push(row.role)
  }
  return out
}

export function hasRole(rows: ClientRoleRow[] | null | undefined, role: PartnerRole, onDate?: string): boolean {
  return activeRoles(rows, onDate).includes(role)
}

export interface PersonLike {
  id: number
  roles?: PartnerRole[] | null
  /** legado: sem client_roles aplicado, todo registro é tratado como cliente */
  rolesKnown?: boolean
}

/**
 * Filtro de papel em memória (pickers/listas que já carregaram as pessoas).
 * Pré-SQL (rolesKnown=false ou roles ausente) degrada para o comportamento
 * atual: ninguém some de lista nenhuma.
 */
export function filterByRoles<T extends PersonLike>(people: T[], wanted: PartnerRole[]): T[] {
  if (!wanted.length) return people
  return people.filter(person => {
    if (!person.rolesKnown || !person.roles) return true
    return person.roles.some(role => wanted.includes(role))
  })
}

/** Rótulo para busca global: "Maria — Responsável legal, Indicador". */
export function roleLabel(roles: PartnerRole[] | null | undefined): string {
  if (!roles?.length) return ROLE_LABELS.cliente
  return roles.map(role => ROLE_LABELS[role]).join(', ')
}

/**
 * D6: encerrar o papel cliente é bloqueado com contrato/processo ativo.
 * Também é bloqueado encerrar o último papel ativo da pessoa e encerrar
 * `responsavel` com vínculo vigente (o vínculo é quem manda).
 */
export function canEndRole(input: {
  role: PartnerRole
  activeRoles: PartnerRole[]
  activeContracts?: number
  activeProcesses?: number
  activeGuardianLinks?: number
}): { ok: boolean; reason?: string } {
  if (!input.activeRoles.includes(input.role)) return { ok: false, reason: 'Papel não está vigente.' }
  if (input.activeRoles.length <= 1) {
    return { ok: false, reason: 'Toda pessoa precisa de pelo menos um papel ativo. Conceda outro papel antes de encerrar este.' }
  }
  if (input.role === 'cliente' && ((input.activeContracts ?? 0) > 0 || (input.activeProcesses ?? 0) > 0)) {
    return { ok: false, reason: 'Não é possível encerrar o papel cliente com contrato ou processo ativo (D6).' }
  }
  if (input.role === 'responsavel' && (input.activeGuardianLinks ?? 0) > 0) {
    return { ok: false, reason: 'Responsável com vínculo vigente: encerre o vínculo (com motivo) antes do papel.' }
  }
  return { ok: true }
}
