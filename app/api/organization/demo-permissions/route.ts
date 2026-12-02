import { NextResponse } from 'next/server'
import { getSupabaseServer } from '@/lib/supabase-server'
import {
  AdminAuthError,
  authErrorResponse,
  requireSessionContext,
  serverCan,
} from '@/lib/server-auth'

export const runtime = 'nodejs'

const KEYS = ['p1','p2','p3','p4','p5','p6','p7','p8','p9','p10','p11','p12']
const ACTIONS = new Set(['targets', 'my', 'set'])

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

export async function POST(request: Request) {
  try {
    const context = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    const supabase = await getSupabaseServer(context)

    if (!ACTIONS.has(action)) {
      return fail('Ação inválida.')
    }

    // "my" le apenas as permissoes do proprio usuario; as demais gerenciam
    // acessos de terceiros e exigem members.manage.
    if (action !== 'my' && !(await serverCan(context, 'members.manage'))) {
      return fail('Acesso negado.', 403)
    }

    if (action === 'targets') {
      const { data, error } = await supabase.rpc('app_demo_targets', {
        p_session_id: context.sessionId,
      })
      if (error) return fail('Não foi possível listar os alvos.', 500)
      if (!data?.success) return fail(data?.error || 'Acesso negado.', 403)
      return NextResponse.json({
        success: true,
        organization_id: data.organization_id,
        targets: data.targets || [],
      })
    }

    if (action === 'my') {
      const { data, error } = await supabase.rpc('app_my_demo_permissions', {
        p_session_id: context.sessionId,
      })
      if (error) return fail('Não foi possível ler suas permissões.', 500)
      if (!data?.success) return fail(data?.error || 'Sessão inválida.', 403)
      return NextResponse.json({ success: true, permissions: data.permissions || [] })
    }

    if (action === 'set') {
      const userId = Number(body.user_id)
      const rawKeys: unknown[] = Array.isArray(body.keys) ? body.keys : []
      if (!Number.isFinite(userId) || userId <= 0) return fail('Usuário inválido.')
      const keys = rawKeys.filter((k): k is string => typeof k === 'string' && KEYS.includes(k))

      const { data, error } = await supabase.rpc('app_set_demo_permissions', {
        p_session_id: context.sessionId,
        p_user_id: userId,
        p_keys: keys,
      })
      if (error) return fail('Não foi possível salvar as permissões.', 500)
      if (!data?.success) return fail(data?.error || 'Acesso negado.', 403)
      return NextResponse.json({
        success: true,
        permissions: data.permissions,
        added: data.added,
        removed: data.removed,
      })
    }

    return fail('Ação inválida.')
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof AdminAuthError) return fail(error.message, error.status)
    console.error('[organization/demo-permissions]', error)
    return fail('Falha ao processar a solicitação.', 500)
  }
}
