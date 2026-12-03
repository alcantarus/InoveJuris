import { NextResponse } from 'next/server'
import { getSupabaseServer } from '@/lib/supabase-server'
import { AdminAuthError, authErrorResponse, requireSessionContext } from '@/lib/server-auth'
import { getPermissionsMode } from '@/lib/permissions-mode'

export const runtime = 'nodejs'

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/**
 * Permissoes CRUD efetivas da sessao (empresa ativa) + modo de rollout.
 * Homologacao sempre usa CRUD; producao usa CRUD apenas em `PERMISSIONS_MODE=crud`.
 */
export async function POST(request: Request) {
  try {
    const context = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''

    if (action !== 'my') return fail('Ação inválida.')

    const supabase = await getSupabaseServer(context)
    const { data, error } = await supabase.rpc('app_my_permissions', {
      p_session_id: context.sessionId,
    })

    if (error) return fail('Não foi possível ler suas permissões.', 500)
    if (!data?.success) return fail(data?.error || 'Sessão inválida.', 403)

    return NextResponse.json({
      success: true,
      organization_id: data.organization_id,
      environment: data.environment,
      is_demo: data.is_demo === true,
      is_superadmin: data.is_superadmin === true,
      permissions_mode: getPermissionsMode(),
      permissions: data.permissions || [],
    })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof AdminAuthError) return fail(error.message, error.status)
    console.error('[organization/permissions]', error)
    return fail('Falha ao processar a solicitação.', 500)
  }
}
