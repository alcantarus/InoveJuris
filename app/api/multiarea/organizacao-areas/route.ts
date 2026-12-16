import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { UUID_RE, isAuthorizedSuperadmin, mapearErroRpc } from '@/lib/multiarea'
import { requireSameOrigin } from '@/lib/same-origin'
import { getClientIp, rateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'

const ACOES = new Set(['list', 'enable', 'disable'])

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/**
 * Areas de atuacao habilitadas por organizacao/ambiente.
 *
 * Organizacao e ambiente vem SEMPRE da sessao validada (nunca do corpo).
 * Escrita: admin da organizacao ativa ou superadmin autorizado; a RPC 004
 * repete a checagem e limita o alvo ao escopo da sessao.
 */
export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const ctx = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    if (!ACOES.has(action)) return fail('Ação inválida.')
    if (action !== 'list') {
      const rl = rateLimit(`multiarea-areas:${ctx.userId}:${getClientIp(request)}`, 60, 10 * 60 * 1000)
      if (!rl.ok) return fail('Muitas alterações em pouco tempo. Aguarde alguns minutos.', 429)
    }
    if (!ctx.organizationId) return fail('Sessão sem organização ativa.', 403)

    // A organização pode ser informada pelo painel aberto (sem trocar a
    // sessão). Sem isso, vale a organização da sessão.
    const requestedOrgId = typeof body.organization_id === 'string' && UUID_RE.test(body.organization_id)
      ? body.organization_id
      : ''
    const targetOrgId = requestedOrgId || ctx.organizationId

    const client = createServiceRoleClient()

    if (action === 'list') {
      if (!(await serverCan(ctx, 'users.read'))) return fail('Acesso negado.', 403)
      const org = await client
        .from('organizations')
        .select('id, name, is_demo')
        .eq('id', targetOrgId)
        .maybeSingle()
      if (org.error) return fail('Não foi possível carregar a organização.', 500)
      if (!org.data) return fail('Organização não encontrada.', 404)

      // Ambiente derivado da organização (nunca do deploy): demonstração => test.
      const targetEnv: 'production' | 'test' = typeof org.data.is_demo === 'boolean'
        ? (org.data.is_demo ? 'test' : 'production')
        : ctx.environment
      const [vinculo, areas, catalogo] = await Promise.all([
        client
          .from('user_organizations')
          .select('role_key')
          .eq('user_id', ctx.userId)
          .eq('organization_id', targetOrgId)
          .eq('is_active', true)
          .maybeSingle(),
        client
          .from('law_areas')
          .select('id, name, is_enabled, catalog_area_id, created_at')
          .eq('organization_id', targetOrgId)
          .eq('environment', targetEnv)
          .order('name', { ascending: true }),
        client
          .from('legal_area_catalog')
          .select('id, code, name, state, display_order')
          .order('display_order', { ascending: true })
          .order('name', { ascending: true }),
      ])
      const superadmin = isAuthorizedSuperadmin(ctx.user)
      if (targetOrgId !== ctx.organizationId && !vinculo.data && !superadmin) {
        return fail('Acesso negado a esta organização.', 403)
      }
      if (areas.error || catalogo.error) return fail('Não foi possível carregar as áreas.', 500)
      return NextResponse.json({
        success: true,
        organization: { id: org.data.id, name: org.data.name },
        environment: targetEnv,
        is_session_org: targetOrgId === ctx.organizationId,
        can_manage: superadmin || vinculo.data?.role_key === 'admin',
        areas: areas.data || [],
        catalog: catalogo.data || [],
      })
    }

    // Escritas: as RPCs são vinculadas à sessão. Para não alterar a
    // organização errada, só permite escrita na organização da sessão.
    if (targetOrgId !== ctx.organizationId) {
      return fail('Você está vendo outra organização. Use "Usar esta organização no sistema" para alterar as áreas dela.', 409)
    }

    if (!(await serverCan(ctx, 'members.manage'))) return fail('Acesso negado.', 403)

    if (action === 'enable') {
      const catalogId = typeof body.catalog_id === 'string' ? body.catalog_id.trim() : ''
      if (!UUID_RE.test(catalogId)) return fail('Item do catálogo inválido.')
      const { data, error } = await client.rpc('app_multiarea_org_area_enable', {
        p_session_id: ctx.sessionId,
        p_environment: ctx.environment,
        p_catalog_id: catalogId,
      })
      if (error) {
        const m = mapearErroRpc(error)
        return fail(m.message, m.status)
      }
      if (!data?.success) return fail('Não foi possível habilitar a área.')
      return NextResponse.json({ success: true, item: data })
    }

    // disable
    const lawAreaId = Number(body.law_area_id)
    if (!Number.isInteger(lawAreaId) || lawAreaId <= 0) return fail('Área inválida.')
    const { data, error } = await client.rpc('app_multiarea_org_area_disable', {
      p_session_id: ctx.sessionId,
      p_environment: ctx.environment,
      p_law_area_id: lawAreaId,
    })
    if (error) {
      const m = mapearErroRpc(error)
      return fail(m.message, m.status)
    }
    if (!data?.success) return fail('Não foi possível desabilitar a área.')
    return NextResponse.json({ success: true, item: data })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[multiarea/organizacao-areas]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao processar a solicitação.', 500)
  }
}
