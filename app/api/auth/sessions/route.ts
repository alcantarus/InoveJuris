import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext } from '@/lib/server-auth'
import { getSupabaseServer } from '@/lib/supabase-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/**
 * Sessões do próprio usuário: listar, encerrar uma ou todas as outras.
 * Só opera sobre as sessões de quem está logado (validado nas RPCs).
 */
export async function POST(request: Request) {
  try {
    const context = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    const supabase = await getSupabaseServer(context)

    if (action === 'list') {
      const { data, error } = await supabase.rpc('app_my_sessions', {
        p_session_id: context.sessionId,
      })
      if (error) return fail('Não foi possível listar as sessões.', 500)
      if (!data?.success) return fail(data?.error || 'Sessão inválida.', 403)
      return NextResponse.json({ success: true, sessions: data.sessions || [] })
    }

    if (action === 'terminate') {
      const target =
        typeof body.session_id === 'string' && UUID_RE.test(body.session_id.trim())
          ? body.session_id.trim()
          : ''
      if (!target) return fail('Sessão inválida.')
      const { data, error } = await supabase.rpc('app_terminate_my_session', {
        p_session_id: context.sessionId,
        p_target_session_id: target,
      })
      if (error) return fail('Não foi possível encerrar a sessão.', 500)
      if (!data?.success) return fail(data?.error || 'Não foi possível encerrar a sessão.', 403)
      return NextResponse.json({ success: true })
    }

    if (action === 'terminate_others') {
      const { data, error } = await supabase.rpc('app_terminate_other_sessions', {
        p_session_id: context.sessionId,
      })
      if (error) return fail('Não foi possível encerrar as sessões.', 500)
      if (!data?.success) return fail(data?.error || 'Não foi possível encerrar as sessões.', 403)
      return NextResponse.json({ success: true, count: data.count || 0 })
    }

    return fail('Ação inválida.')
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[auth/sessions]', error)
    return fail('Falha ao processar a solicitação.', 500)
  }
}
