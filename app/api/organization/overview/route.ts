import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'

export const runtime = 'nodejs'

type Organization = { id: string; name: string; is_demo: boolean }
type Membership = {
  // `user_organizations.id` e uuid: usar como chave de mapa exige string.
  id: string
  user_id: number
  organization_id: string
  role_key: string | null
  role_id: number | null
}
type Role = { id: number; name: string; environment: string }
type Area = { id: number; organization_id: string; environment: string; is_enabled: boolean }

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/**
 * Visao agregada (somente leitura) para as telas de Pessoas e Organizacoes.
 *
 * As tabelas de acesso por area sao service_role-only, e as RPCs atuais nao
 * devolvem perfil/areas por pessoa. Esta rota monta o resumo com consultas
 * agregadas, sem alterar banco, RLS ou RPCs, e limita o resultado as
 * organizacoes que a sessao realmente pode ver.
 */
export async function GET() {
  try {
    const ctx = await requireSessionContext()
    if (!(await serverCan(ctx, 'users.read'))) return fail('Acesso negado.', 403)

    const client = createServiceRoleClient()
    const isSuper = ctx.user?.is_superadmin === true

    let allowedOrgIds: string[] = []
    if (!isSuper) {
      const { data: links, error } = await client
        .from('user_organizations')
        .select('organization_id')
        .eq('user_id', ctx.userId)
        .eq('is_active', true)
      if (error) return fail('Não foi possível carregar as organizações.', 500)
      allowedOrgIds = (links || []).map((l: any) => String(l.organization_id))
      if (allowedOrgIds.length === 0) {
        return NextResponse.json({ success: true, organizations: [], people: [], profiles: [] })
      }
    }

    let orgQuery = client.from('organizations').select('id, name, is_demo').order('name', { ascending: true })
    if (!isSuper) orgQuery = orgQuery.in('id', allowedOrgIds)
    const { data: orgsData, error: orgError } = await orgQuery
    if (orgError) return fail('Não foi possível carregar as organizações.', 500)

    const organizations = (orgsData || []) as Organization[]
    const orgIds = organizations.map((o) => o.id)
    if (orgIds.length === 0) {
      return NextResponse.json({ success: true, organizations: [], people: [], profiles: [] })
    }

    const [membersRes, rolesRes, accessRes, grantsRes, areasRes] = await Promise.all([
      client
        .from('user_organizations')
        .select('id, user_id, organization_id, role_key, role_id')
        .eq('is_active', true)
        .in('organization_id', orgIds),
      client.from('roles').select('id, name, environment'),
      client
        .from('organization_member_area_access')
        .select('membership_id, access_mode')
        .in('organization_id', orgIds),
      client
        .from('organization_member_area_grants')
        .select('membership_id, law_area_id')
        .in('organization_id', orgIds),
      client.from('law_areas').select('id, organization_id, environment, is_enabled').in('organization_id', orgIds),
    ])

    if (membersRes.error) return fail('Não foi possível carregar os membros.', 500)

    const memberships = (membersRes.data || []) as Membership[]
    const roles = (rolesRes.data || []) as Role[]
    const areas = (areasRes.data || []) as Area[]
    // Tabelas de multiarea podem nao existir em ambientes antigos: o resumo
    // continua util mesmo sem elas.
    const accessRows = accessRes.error ? [] : (accessRes.data || [])
    const grantRows = grantsRes.error ? [] : (grantsRes.data || [])

    const roleById = new Map<number, Role>()
    for (const r of roles) roleById.set(Number(r.id), r)

    const orgById = new Map<string, Organization>()
    for (const o of organizations) orgById.set(o.id, o)

    const enabledAreasByOrgEnv = new Map<string, Set<number>>()
    for (const a of areas) {
      if (!a.is_enabled) continue
      const key = `${a.organization_id}:${a.environment}`
      const set = enabledAreasByOrgEnv.get(key) || new Set<number>()
      set.add(Number(a.id))
      enabledAreasByOrgEnv.set(key, set)
    }

    const accessByMembership = new Map<string, string>()
    for (const a of accessRows) accessByMembership.set(String(a.membership_id), String(a.access_mode || 'selected'))

    const grantsByMembership = new Map<string, number[]>()
    for (const g of grantRows) {
      const key = String(g.membership_id)
      const list = grantsByMembership.get(key) || []
      list.push(Number(g.law_area_id))
      grantsByMembership.set(key, list)
    }

    const orgStats = new Map<string, { members: number; admins: number; areas_enabled: number }>()
    for (const o of organizations) {
      const env = o.is_demo ? 'test' : 'production'
      orgStats.set(o.id, {
        members: 0,
        admins: 0,
        areas_enabled: enabledAreasByOrgEnv.get(`${o.id}:${env}`)?.size || 0,
      })
    }

    const peopleMap = new Map<number, Array<{
      id: string
      name: string
      is_demo: boolean
      profile: string | null
      areas_granted: number
      areas_enabled: number
      access_mode: string
      is_admin: boolean
    }>>()
    const profileNames = new Set<string>()

    for (const m of memberships) {
      const org = orgById.get(m.organization_id)
      if (!org) continue
      const env = org.is_demo ? 'test' : 'production'
      const enabledSet = enabledAreasByOrgEnv.get(`${org.id}:${env}`) || new Set<number>()
      const mode = accessByMembership.get(String(m.id)) || 'selected'
      const grantedIds = grantsByMembership.get(String(m.id)) || []
      const granted = mode === 'all_enabled'
        ? enabledSet.size
        : grantedIds.filter((id) => enabledSet.has(id)).length
      const profile = m.role_id != null ? roleById.get(Number(m.role_id))?.name ?? null : null
      if (profile) profileNames.add(profile)

      const list = peopleMap.get(Number(m.user_id)) || []
      list.push({
        id: org.id,
        name: org.name,
        is_demo: org.is_demo,
        profile,
        areas_granted: granted,
        areas_enabled: enabledSet.size,
        access_mode: mode,
        is_admin: m.role_key === 'admin',
      })
      peopleMap.set(Number(m.user_id), list)

      const stats = orgStats.get(org.id)
      if (stats) {
        stats.members += 1
        if (m.role_key === 'admin') stats.admins += 1
      }
    }

    return NextResponse.json({
      success: true,
      organizations: organizations.map((o) => ({
        id: o.id,
        name: o.name,
        is_demo: o.is_demo,
        ...(orgStats.get(o.id) || { members: 0, admins: 0, areas_enabled: 0 }),
      })),
      people: Array.from(peopleMap.entries()).map(([id, companies]) => ({
        id,
        companies: companies.sort((a, b) => a.name.localeCompare(b.name)),
      })),
      profiles: Array.from(profileNames).sort((a, b) => a.localeCompare(b)),
    })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[organization/overview]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao processar a solicitação.', 500)
  }
}
