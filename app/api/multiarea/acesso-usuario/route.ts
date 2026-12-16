import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { MODOS_ACESSO, isAuthorizedSuperadmin, mapearErroRpc, validarIdsAreas } from '@/lib/multiarea'
import { requireSameOrigin } from '@/lib/same-origin'
import { getClientIp, rateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'

const ACOES = new Set(['get', 'save'])

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/**
 * Acesso por area de um membro da organizacao ativa.
 *
 * Leitura: users.read. Escrita: members.manage. A RPC 004 valida no banco que
 * o chamador e admin da organizacao da sessao ou superadmin autorizado e que
 * todas as areas concedidas pertencem a organizacao/ambiente ativos e estao
 * habilitadas com catalogo ativo. O modo e os grants sao gravados juntos.
 */
export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const ctx = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    if (!ACOES.has(action)) return fail('Ação inválida.')
    if (action === 'save') {
      const rl = rateLimit(`multiarea-acesso:${ctx.userId}:${getClientIp(request)}`, 60, 10 * 60 * 1000)
      if (!rl.ok) return fail('Muitas alterações em pouco tempo. Aguarde alguns minutos.', 429)
    }
    if (!ctx.organizationId) return fail('Sessão sem organização ativa.', 403)
    if (body.organization_id !== undefined && body.organization_id !== ctx.organizationId) {
      return fail('A organização selecionada difere da organização da sessão. Entre na organização correta.', 409)
    }

    const userId = Number(body.user_id)
    if (!Number.isInteger(userId) || userId <= 0) return fail('Membro inválido.')

    const client = createServiceRoleClient()

    if (action === 'get') {
      if (!(await serverCan(ctx, 'users.read'))) return fail('Acesso negado.', 403)
      // Ator (quem chama) e alvo (membro da ficha) sao consultados separadamente:
      // can_manage depende do papel do ATOR, nao do membro editado.
      const [ator, vinculo] = await Promise.all([
        client
          .from('user_organizations')
          .select('role_key')
          .eq('user_id', ctx.userId)
          .eq('organization_id', ctx.organizationId)
          .eq('is_active', true)
          .maybeSingle(),
        client
          .from('user_organizations')
          .select('id, user_id, role_key, is_active')
          .eq('user_id', userId)
          .eq('organization_id', ctx.organizationId)
          .eq('is_active', true)
          .maybeSingle(),
      ])
      if (vinculo.error) return fail('Não foi possível carregar o membro.', 500)
      if (!vinculo.data) return fail('Membro não encontrado na organização ativa.', 404)
      const canManage = isAuthorizedSuperadmin(ctx.user) || ator.data?.role_key === 'admin'

      const [acesso, grants, areas, catalogo] = await Promise.all([
        client
          .from('organization_member_area_access')
          .select('access_mode, updated_at')
          .eq('membership_id', vinculo.data.id)
          .maybeSingle(),
        client
          .from('organization_member_area_grants')
          .select('law_area_id, environment')
          .eq('membership_id', vinculo.data.id),
        client
          .from('law_areas')
          .select('id, name, is_enabled, catalog_area_id')
          .eq('organization_id', ctx.organizationId)
          .eq('environment', ctx.environment)
          .order('name', { ascending: true }),
        client
          .from('legal_area_catalog')
          .select('id, code, name, state')
          .order('display_order', { ascending: true }),
      ])
      if (acesso.error || grants.error || areas.error || catalogo.error) {
        return fail('Não foi possível carregar o acesso por área.', 500)
      }
      const catalogoPorId = new Map((catalogo.data || []).map((c: any) => [c.id, c]))
      const areasDetalhadas = (areas.data || []).map((a: any) => {
        const cat: any = a.catalog_area_id ? catalogoPorId.get(a.catalog_area_id) : null
        return {
          id: a.id,
          name: a.name,
          is_enabled: a.is_enabled,
          catalog_code: cat?.code ?? null,
          catalog_name: cat?.name ?? null,
          catalog_state: cat?.state ?? null,
        }
      })
      return NextResponse.json({
        success: true,
        user_id: userId,
        membership_id: vinculo.data.id,
        environment: ctx.environment,
        can_manage: canManage,
        access_mode: acesso.data?.access_mode ?? 'selected',
        granted_area_ids: (grants.data || []).map((g: any) => Number(g.law_area_id)),
        areas: areasDetalhadas,
      })
    }

    // save
    if (!(await serverCan(ctx, 'members.manage'))) return fail('Acesso negado.', 403)
    const accessMode = typeof body.access_mode === 'string' ? body.access_mode : ''
    if (!(MODOS_ACESSO as readonly string[]).includes(accessMode)) return fail('Modo de acesso inválido.')
    const ids = accessMode === 'selected' ? validarIdsAreas(body.law_area_ids ?? []) : []
    if (ids === null) return fail('Lista de áreas inválida.')

    const { data, error } = await client.rpc('app_multiarea_member_access_replace', {
      p_session_id: ctx.sessionId,
      p_environment: ctx.environment,
      p_user_id: userId,
      p_access_mode: accessMode,
      p_law_area_ids: ids,
    })
    if (error) {
      const m = mapearErroRpc(error)
      return fail(m.message, m.status)
    }
    if (!data?.success) return fail('Não foi possível salvar o acesso por área.')
    return NextResponse.json({ success: true, acesso: data })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[multiarea/acesso-usuario]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao processar a solicitação.', 500)
  }
}
