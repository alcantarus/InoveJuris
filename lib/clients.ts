// Helper central de pessoas/parceiros (F1). Toda query NOVA de pessoas
// passa por aqui; o filtro de papel NÃO mora no Proxy de lib/supabase.ts
// (ele quebraria ficha, onboarding e GuardianPicker).
//
// Compatibilidade pré/pós-SQL: se client_roles ainda não existe, as
// funções degradam para o comportamento atual (todos são "cliente") e
// retornam rolesKnown=false. Nada some de lista nenhuma antes do SQL.

import { supabase } from '@/lib/supabase'
import { getAppEnv, type AppEnv } from '@/lib/env'
import { activeRoles, filterByRoles, type ClientRoleRow, type PartnerRole } from '@/lib/parceiros/roles'
import { normalizeDocument } from '@/lib/parceiros/document'
import { sanitizeBrowserSelect, stripSensitiveFields } from '@/lib/parceiros/privacy'
import { getSessionOrganizationId } from '@/lib/session-token'
import { rpcScoped } from '@/lib/rpc-scope'

export type { PartnerRole }
export { filterByRoles }

export interface Person {
  id: number
  name: string
  document: string | null
  document_normalized?: string | null
  email?: string | null
  phone?: string | null
  type?: string | null
  status?: string | null
  birthDate?: string | null
  isMinor?: boolean | null
  roles: PartnerRole[]
  rolesKnown: boolean
  [key: string]: unknown
}

const PERSON_COLUMNS = 'id, name, document, email, phone, type, status, "birthDate", "isMinor", created_at'

function isMissingTable(error: any): boolean {
  const code = String(error?.code || '')
  const message = String(error?.message || '')
  return code === '42P01' || code === 'PGRST205' || /client_roles/.test(message) && /does not exist|not find|schema cache/i.test(message)
}

/** Papéis vigentes por pessoa; null = tabela ainda não aplicada (legado). */
export async function fetchRolesForPeople(
  clientIds: number[],
  env: AppEnv = getAppEnv(),
): Promise<Map<number, PartnerRole[]> | null> {
  if (!clientIds.length) return new Map()
  const { data, error } = await supabase
    .from('client_roles')
    .select('client_id, role, valid_from, valid_until')
    .eq('environment', env)
    .in('client_id', clientIds)
  if (error) {
    if (isMissingTable(error)) return null
    console.error('[clients] erro ao carregar papéis:', error.message || error)
    return null
  }
  const grouped = new Map<number, ClientRoleRow[]>()
  for (const row of data || []) {
    grouped.set(row.client_id, [...(grouped.get(row.client_id) || []), row])
  }
  const result = new Map<number, PartnerRole[]>()
  for (const id of clientIds) result.set(id, activeRoles(grouped.get(id) || []))
  return result
}

function toPerson(row: any, rolesMap: Map<number, PartnerRole[]> | null): Person {
  const rolesKnown = rolesMap !== null
  return {
    // Minimização: listagem/picker nunca carrega campo sensível (senha INSS etc.).
    ...stripSensitiveFields(row),
    document_normalized: row.document_normalized ?? normalizeDocument(row.document),
    roles: rolesKnown ? (rolesMap.get(row.id) || []) : ['cliente'],
    rolesKnown,
  }
}

export async function listPeople(options: {
  roles?: PartnerRole[]
  search?: string
  limit?: number
  columns?: string
  env?: AppEnv
} = {}): Promise<Person[]> {
  const env = options.env || getAppEnv()
  // Colunas pedidas pelo chamador passam pela mesma guarda do Proxy:
  // '*' ou inssPassword explícito nunca viram consulta ao banco.
  let query = supabase.from('clients').select(sanitizeBrowserSelect('clients', options.columns || PERSON_COLUMNS)).eq('environment', env).order('name')
  if (options.search?.trim()) {
    const term = options.search.trim().replace(/[%_,()]/g, ' ')
    query = query.or(`name.ilike.%${term}%,document.ilike.%${term}%,email.ilike.%${term}%`)
  }
  // Com filtro de papel pós-SQL buscamos mais e filtramos pelo mapa de
  // papéis; a lista principal de Parceiros usa a rota /api/parceiros.
  query = query.limit(options.roles?.length ? Math.max(options.limit || 500, 1000) : options.limit || 500)
  const { data, error } = await query
  if (error) throw error
  const rows = data || []
  const rolesMap = await fetchRolesForPeople(rows.map((r: any) => r.id), env)
  const people = rows.map((row: any) => toPerson(row, rolesMap))
  const filtered = options.roles?.length ? filterByRoles(people, options.roles) : people
  return filtered.slice(0, options.limit || 500)
}

/** Só clientes (pickers de contrato/processo, aniversários, KPIs). */
export function listClientsOnly(options: Omit<Parameters<typeof listPeople>[0], 'roles'> = {}): Promise<Person[]> {
  return listPeople({ ...options, roles: ['cliente'] })
}

export async function countPeople(options: { roles?: PartnerRole[]; env?: AppEnv } = {}): Promise<number> {
  const env = options.env || getAppEnv()
  if (!options.roles?.length) {
    const { count, error } = await supabase
      .from('clients').select('id', { count: 'exact', head: true }).eq('environment', env)
    if (error) throw error
    return count || 0
  }
  const { data, error } = await supabase
    .from('client_roles')
    .select('client_id')
    .eq('environment', env)
    .in('role', options.roles)
    .is('valid_until', null)
  if (error) {
    if (isMissingTable(error)) return countPeople({ env })
    throw error
  }
  return new Set((data || []).map((r: any) => r.client_id)).size
}

export function countClients(env?: AppEnv): Promise<number> {
  return countPeople({ roles: ['cliente'], env })
}

export async function searchPeople(term: string, options: { roles?: PartnerRole[]; limit?: number; env?: AppEnv } = {}): Promise<Person[]> {
  return listPeople({ ...options, search: term, limit: options.limit || 20 })
}

export async function getPerson(id: number, env: AppEnv = getAppEnv()): Promise<Person | null> {
  const { data, error } = await supabase
    .from('clients').select(PERSON_COLUMNS).eq('environment', env).eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) return null
  const rolesMap = await fetchRolesForPeople([id], env)
  return toPerson(data, rolesMap)
}

/** Concede papel via RPC F1. Pré-SQL retorna erro explícito (não finge). */
export async function grantClientRole(clientId: number, role: PartnerRole, source = 'manual'): Promise<{ error: string | null }> {
  const { error } = await rpcScoped(supabase, 'grant_client_role', {
    p_client_id: clientId, p_environment: getAppEnv(), p_role: role, p_source: source,
  }, { p_organization_id: getSessionOrganizationId() })
  return { error: error ? (error.message || String(error)) : null }
}

export async function endClientRole(clientId: number, role: PartnerRole): Promise<{ error: string | null }> {
  const { error } = await rpcScoped(supabase, 'end_client_role', {
    p_client_id: clientId, p_environment: getAppEnv(), p_role: role,
  }, { p_organization_id: getSessionOrganizationId() })
  return { error: error ? (error.message || String(error)) : null }
}
