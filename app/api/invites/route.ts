import { NextResponse } from 'next/server'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import { authErrorResponse, requireSessionContext } from '@/lib/server-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/**
 * Prévia pública do convite pelo token do link (/convite/<token>).
 * Não exige sessão: o token é o segredo. O e-mail volta mascarado.
 */
export async function GET(request: Request) {
  try {
    const token = new URL(request.url).searchParams.get('token')?.trim() || ''
    if (!token) return fail('Token não informado.')

    const supabase = createServiceRoleClient()
    const { data, error } = await supabase.rpc('app_preview_member_invite', { p_token: token })
    if (error) return fail('Não foi possível consultar o convite.', 500)
    if (!data?.success) return fail(data?.error || 'Convite não encontrado.', 404)

    return NextResponse.json({ success: true, invite: data.invite })
  } catch (error) {
    if (error instanceof ServiceRoleConfigError) return fail('Servidor sem configuração de leitura.', 503)
    console.error('[invites/preview]', error)
    return fail('Falha ao consultar o convite.', 500)
  }
}

/**
 * Aceite do convite: exige sessão e o e-mail do convite (validado na RPC).
 */
export async function POST(request: Request) {
  try {
    const context = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const token = typeof body.token === 'string' ? body.token.trim() : ''
    if (!token) return fail('Token não informado.')

    const supabase = createServiceRoleClient()
    const { data, error } = await supabase.rpc('app_accept_member_invite', {
      p_session_id: context.sessionId,
      p_token: token,
    })
    if (error) return fail('Não foi possível aceitar o convite.', 500)
    if (!data?.success) return fail(data?.error || 'Não foi possível aceitar o convite.', 403)

    return NextResponse.json({
      success: true,
      organization_id: data.organization_id,
      organization_name: data.organization_name,
      role_key: data.role_key,
      profile_name: data.profile_name,
      already_member: data.already_member === true,
    })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof ServiceRoleConfigError) return fail('Servidor sem configuração de leitura.', 503)
    console.error('[invites/accept]', error)
    return fail('Falha ao aceitar o convite.', 500)
  }
}
