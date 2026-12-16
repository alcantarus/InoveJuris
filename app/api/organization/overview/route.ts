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
type Area = { id: number; name: string | null; organization_id: string; environment: string; is_enabled: boolean }

/** Rotulo traduzido do cargo legado, para nunca expor role_key cru na tela. */
const ROLE_LABEL: Record<string, string> = {
  admin: 'Sócio / Administrador',
  lawyer: 'Advogado',
  assistant: 'Assistente',
  viewer: 'Somente leitura',
}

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
 *
 * Areas do administrador (fidelidade ao mockup aprovado): quem e
 * superadmin (users.is_superadmin) ou tem vinculo role_key='admin' ve
 * TODAS as areas habilitadas da organizacao/ambiente — access_mode
 * 'all_enabled' e areas_granted = total habilitado, com os nomes em
 * areas_granted_names. Para o admin isso PRESSUPOE o backfill
 * docs/SQL-ORGANIZACAO-AREAS-ADMIN-FORWARD-20261216.sql aplicado (ele
 * grava all_enabled no banco, que e o que as demais telas leem); se o
 * vinculo admin ainda nao tem all_enabled gravado, a exibicao ja mostra
 * todas, mas o payload avisa em warnings/areas_pending_backfill.
 * environment (production/test, derivado de organizations.is_demo) e
 * organization_id vao explicitos em cada vinculo devolvido.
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
        return NextResponse.json({ success: true, organizations: [], people: [], profiles: [], warnings: [] })
      }
    }

    let orgQuery = client.from('organizations').select('id, name, is_demo').order('name', { ascending: true })
    if (!isSuper) orgQuery = orgQuery.in('id', allowedOrgIds)
    const { data: orgsData, error: orgError } = await orgQuery
    if (orgError) return fail('Não foi possível carregar as organizações.', 500)

    const organizations = (orgsData || []) as Organization[]
    const orgIds = organizations.map((o) => o.id)
    if (orgIds.length === 0) {
      return NextResponse.json({ success: true, organizations: [], people: [], profiles: [], warnings: [] })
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
      client.from('law_areas').select('id, name, organization_id, environment, is_enabled').in('organization_id', orgIds),
    ])

    if (membersRes.error) return fail('Não foi possível carregar os membros.', 500)

    // Superadmin e da PESSOA (users.is_superadmin), nao do vinculo: sem ler
    // isso, o dono do sistema caia em 'selected' com 0 grants ("0 de 6 areas").
    const warnings: string[] = []
    const memberUserIds = Array.from(new Set(((membersRes.data || []) as Membership[]).map((m) => Number(m.user_id))))
    const superadminIds = new Set<number>()
    if (memberUserIds.length > 0) {
      const usersRes = await client.from('users').select('id, is_superadmin').in('id', memberUserIds)
      if (usersRes.error) {
        warnings.push('Não foi possível ler users.is_superadmin: superadministradores podem aparecer sem todas as áreas.')
      } else {
        for (const u of usersRes.data || []) {
          if ((u as any).is_superadmin === true) superadminIds.add(Number((u as any).id))
        }
      }
    }
    if (accessRes.error) {
      warnings.push('Tabela organization_member_area_access indisponível: modos de acesso por área não foram lidos do banco.')
    }
    if (grantsRes.error) {
      warnings.push('Tabela organization_member_area_grants indisponível: áreas concedidas individualmente não foram lidas do banco.')
    }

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

    const enabledAreasByOrgEnv = new Map<string, Map<number, string>>()
    for (const a of areas) {
      if (!a.is_enabled) continue
      const key = `${a.organization_id}:${a.environment}`
      const map = enabledAreasByOrgEnv.get(key) || new Map<number, string>()
      map.set(Number(a.id), String(a.name || '').trim() || 'Área sem nome')
      enabledAreasByOrgEnv.set(key, map)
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
      organization_id: string
      environment: 'production' | 'test'
      name: string
      is_demo: boolean
      profile: string | null
      areas_granted: number
      areas_enabled: number
      areas_granted_names: string[]
      access_mode: string
      is_admin: boolean
      is_superadmin: boolean
      areas_pending_backfill: boolean
    }>>()
    const profileNames = new Set<string>()

    for (const m of memberships) {
      const org = orgById.get(m.organization_id)
      if (!org) continue
      const env = org.is_demo ? 'test' : 'production'
      const enabledMap = enabledAreasByOrgEnv.get(`${org.id}:${env}`) || new Map<number, string>()
      const storedMode = accessByMembership.get(String(m.id)) || 'selected'
      const isAdmin = m.role_key === 'admin'
      const isSuperadmin = superadminIds.has(Number(m.user_id))
      // Admin/superadmin: todas as habilitadas. Para o admin, a exibicao
      // pressupoe o FORWARD do backfill; sem ele gravado, avisa no payload.
      const mode = isSuperadmin || isAdmin ? 'all_enabled' : storedMode
      const pendingBackfill = isAdmin && !isSuperadmin && !accessRes.error && storedMode !== 'all_enabled'
      if (pendingBackfill) {
        warnings.push(
          `Vínculo de administrador em ${org.name} (${env === 'test' ? 'homologação' : 'produção'}) ainda sem all_enabled no banco: aplique docs/SQL-ORGANIZACAO-AREAS-ADMIN-FORWARD-20261216.sql.`
        )
      }
      const grantedIds = grantsByMembership.get(String(m.id)) || []
      const grantedNames = (mode === 'all_enabled'
        ? Array.from(enabledMap.values())
        : grantedIds.filter((id) => enabledMap.has(id)).map((id) => enabledMap.get(id) as string)
      ).sort((a, b) => a.localeCompare(b))
      const profile =
        (m.role_id != null ? roleById.get(Number(m.role_id))?.name ?? null : null) ??
        (m.role_key ? ROLE_LABEL[m.role_key] ?? null : null)
      if (profile) profileNames.add(profile)

      const list = peopleMap.get(Number(m.user_id)) || []
      list.push({
        id: org.id,
        organization_id: org.id,
        environment: env,
        name: org.name,
        is_demo: org.is_demo,
        profile,
        areas_granted: grantedNames.length,
        areas_enabled: enabledMap.size,
        areas_granted_names: grantedNames,
        access_mode: mode,
        is_admin: isAdmin,
        is_superadmin: isSuperadmin,
        areas_pending_backfill: pendingBackfill,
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
      warnings: Array.from(new Set(warnings)),
    })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[organization/overview]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao processar a solicitação.', 500)
  }
}
