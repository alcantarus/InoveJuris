import { NextResponse } from 'next/server'
import { getSupabaseServer } from '@/lib/supabase-server'
import {
  AdminAuthError,
  authErrorResponse,
  requireSessionContext,
  serverCan,
} from '@/lib/server-auth'
import { isOrganizationAdmin } from '@/lib/org-admins'

export const runtime = 'nodejs'

const READ_ACTIONS = new Set([
  'companies',
  'people_companies',
  'profiles',
  'access',
  'preview',
])
const WRITE_ACTIONS = new Set([
  'save_company',
  'save_profile',
  'link_member',
  'set_member_profile',
  'set_access',
  'replace_access',
])

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

function asUuid(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null
}

function asId(value: unknown): number | null {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

function asKeys(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length <= 120)
}

async function callRpc(name: string, args: Record<string, unknown>, ctx: { environment: 'production' | 'test'; organizationId: string | null }) {
  const supabase = await getSupabaseServer(ctx)
  const { data, error } = await supabase.rpc(name, args)
  if (error) {
    console.error(`[organization/unified] ${name} rpc error`, error)
    return { data: null, failure: fail(error.message || `Não foi possível concluir (${name}).`, 500) }
  }
  if (!data?.success) return { data, failure: fail(data?.error || 'Acesso negado.', 403) }
  return { data, failure: null }
}

export async function POST(request: Request) {
  try {
    const context = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    const sessionId = context.sessionId

    if (!READ_ACTIONS.has(action) && !WRITE_ACTIONS.has(action)) {
      return fail('Ação inválida.')
    }

    // Escritórios: criar/editar é restrito às contas explícitas de
    // `lib/org-admins.ts` (o banco repete a checagem). `members.manage`
    // continua valendo para as demais ações de escrita.
    if (action === 'save_company') {
      if (!isOrganizationAdmin({ id: context.userId, is_superadmin: context.user?.is_superadmin })) {
        return fail('Acesso negado.', 403)
      }
    } else {
      const requiredSlug = WRITE_ACTIONS.has(action) ? 'members.manage' : 'users.read'
      if (!(await serverCan(context, requiredSlug))) {
        return fail('Acesso negado.', 403)
      }
    }

    if (action === 'companies') {
      const r = await callRpc('app_unified_companies', { p_session_id: sessionId }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, organizations: r.data?.organizations || [] })
    }

    if (action === 'save_company') {
      const id = body.id == null || body.id === '' ? null : asUuid(body.id)
      if (body.id != null && body.id !== '' && !id) return fail('Escritório inválido.')
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      if (!name) return fail('Nome do escritório é obrigatório.')
      const r = await callRpc('app_unified_save_company', {
        p_session_id: sessionId,
        p_id: id,
        p_name: name,
        p_is_demo: Boolean(body.is_demo),
        p_documento: typeof body.documento === 'string' ? body.documento.trim() : null,
        p_cidade: typeof body.cidade === 'string' ? body.cidade.trim() : null,
        p_uf: typeof body.uf === 'string' ? body.uf.trim() : null,
      }, context)
      if (r.failure) return r.failure
      const companyId = r.data?.id ?? r.data?.company?.id ?? null
      return NextResponse.json({ success: true, id: companyId, company: r.data?.company })
    }

    if (action === 'people_companies') {
      const r = await callRpc('app_unified_people_companies', { p_session_id: sessionId }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, links: r.data?.links || [] })
    }

    if (action === 'profiles') {
      const r = await callRpc('app_unified_profiles', { p_session_id: sessionId }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, profiles: r.data?.profiles || [] })
    }

    if (action === 'save_profile') {
      const id = body.id == null || body.id === '' ? null : asId(body.id)
      if (body.id != null && body.id !== '' && !id) return fail('Perfil inválido.')
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      if (!name) return fail('Nome do perfil é obrigatório.')
      const environment = body.environment === 'test' ? 'test' : 'production'
      const r = await callRpc('app_unified_save_profile', {
        p_session_id: sessionId,
        p_id: id,
        p_name: name,
        p_description: typeof body.description === 'string' ? body.description.trim() : '',
        p_environment: environment,
        p_keys: asKeys(body.keys),
      }, context)
      if (r.failure) return r.failure
      const companyId = r.data?.id ?? r.data?.company?.id ?? null
      return NextResponse.json({ success: true, id: companyId, company: r.data?.company })
    }

    if (action === 'link_member') {
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      if (!organizationId || !userId) return fail('Pessoa ou escritório inválido.')
      const r = await callRpc('app_unified_link_member', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_organization_id: organizationId,
      }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, user_id: r.data?.user_id, organization_id: r.data?.organization_id })
    }

    if (action === 'access') {
      const organizationId = asUuid(body.organization_id)
      if (!organizationId) return fail('Escritório inválido.')
      const r = await callRpc('app_unified_access', {
        p_session_id: sessionId,
        p_organization_id: organizationId,
      }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, members: r.data?.members || [] })
    }

    if (action === 'set_member_profile') {
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      const roleId = asId(body.role_id)
      if (!organizationId || !userId || !roleId) return fail('Pessoa, escritório ou perfil inválido.')
      const r = await callRpc('app_unified_set_member_profile', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_organization_id: organizationId,
        p_role_id: roleId,
      }, context)
      if (r.failure) return r.failure
      return NextResponse.json({
        success: true,
        role_id: r.data?.role_id,
        role_key: r.data?.role_key,
        profile: r.data?.profile,
      })
    }

    if (action === 'set_access') {
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      if (!organizationId || !userId) return fail('Membro ou escritório inválido.')
      const r = await callRpc('app_unified_set_access', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_organization_id: organizationId,
        p_allow: asKeys(body.allow),
        p_deny: asKeys(body.deny),
      }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, saved: r.data?.saved ?? 0 })
    }

    if (action === 'replace_access') {
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      if (!organizationId || !userId) return fail('Membro ou escritório inválido.')
      const r = await callRpc('app_unified_replace_access', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_organization_id: organizationId,
        p_allow: asKeys(body.allow),
      }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, saved: r.data?.saved ?? 0, allow: r.data?.allow ?? [] })
    }

    if (action === 'preview') {
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      if (!organizationId || !userId) return fail('Membro ou escritório inválido.')
      const r = await callRpc('app_unified_preview', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_organization_id: organizationId,
      }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, keys: r.data?.keys || [] })
    }

    return fail('Ação inválida.')
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof AdminAuthError) return fail(error.message, error.status)
    console.error('[organization/unified]', error)
    return fail('Falha ao processar a solicitação.', 500)
  }
}
