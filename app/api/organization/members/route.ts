import { NextResponse } from 'next/server'
import { getSupabaseServer } from '@/lib/supabase-server'
import {
  AdminAuthError,
  authErrorResponse,
  requireSessionContext,
  serverCan,
} from '@/lib/server-auth'
import { logAccessAudit } from '@/lib/access-audit'
import { requireSameOrigin } from '@/lib/same-origin'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { safeErrorLabel } from '@/lib/safe-log'

export const runtime = 'nodejs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROLES = ['admin', 'lawyer', 'assistant', 'viewer']
const WRITE_ACTIONS = new Set(['invite', 'update_role', 'remove'])

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const context = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    const supabase = await getSupabaseServer(context)

    if (!['list', 'invite', 'update_role', 'remove'].includes(action)) {
      return fail('Ação inválida.')
    }

    const requiredSlug = WRITE_ACTIONS.has(action) ? 'members.manage' : 'users.read'
    if (!(await serverCan(context, requiredSlug))) {
      return fail('Acesso negado.', 403)
    }
    if (WRITE_ACTIONS.has(action)) {
      const rl = rateLimit(
        `organization-members:${context.userId}:${getClientIp(request)}`,
        60,
        10 * 60 * 1000
      )
      if (!rl.ok) return fail('Muitas alterações em pouco tempo. Aguarde alguns minutos.', 429)
    }

    if (action === 'list') {
      const { data, error } = await supabase.rpc('app_org_members', {
        p_session_id: context.sessionId,
      })
      if (error) return fail('Não foi possível listar os membros.', 500)
      if (!data?.success) return fail(data?.error || 'Acesso negado.', 403)
      return NextResponse.json({
        success: true,
        organization_id: data.organization_id,
        members: data.members || [],
      })
    }

    if (action === 'invite') {
      const email = typeof body.email === 'string' ? body.email.trim() : ''
      const role = typeof body.role === 'string' ? body.role.trim() : ''
      const organizationId =
        typeof body.organization_id === 'string' && UUID_RE.test(body.organization_id.trim())
          ? body.organization_id.trim()
          : null
      if (!email || !ROLES.includes(role)) return fail('E-mail ou cargo inválido.')

      const rpcPayload: Record<string, unknown> = {
        p_session_id: context.sessionId,
        p_email: email,
        p_role_key: role,
      }
      if (organizationId) rpcPayload.p_organization_id = organizationId

      const { data, error } = await supabase.rpc('app_org_invite_member', rpcPayload)
      if (error) return fail('Não foi possível convidar o membro.', 500)
      if (!data?.success) return fail(data?.error || 'Não foi possível convidar.', 403)
      await logAccessAudit({
        action: 'member.link',
        resource: 'organization_access',
        resourceId: organizationId || context.organizationId,
        actorId: context.userId,
        environment: context.environment,
        organizationId: organizationId || context.organizationId,
        ok: true,
        meta: { user_id: data.user_id, role_key: data.role_key },
      })
      return NextResponse.json({ success: true, user_id: data.user_id, role_key: data.role_key })
    }

    if (action === 'update_role') {
      const userId = Number(body.user_id)
      const role = typeof body.role === 'string' ? body.role.trim() : ''
      const organizationId =
        typeof body.organization_id === 'string' && UUID_RE.test(body.organization_id.trim())
          ? body.organization_id.trim()
          : null
      if (!Number.isFinite(userId) || userId <= 0 || !ROLES.includes(role)) {
        return fail('Membro ou cargo inválido.')
      }

      // Defesa em profundidade: não-superadmin não altera vínculo de superadmin.
      if (context.user.is_superadmin !== true) {
        const { data: target } = await supabase
          .from('users')
          .select('is_superadmin')
          .eq('id', userId)
          .maybeSingle()
        if (target?.is_superadmin === true) {
          return fail('Somente superadministradores podem alterar o vínculo de um superadministrador.', 403)
        }
      }

      const { data, error } = await supabase.rpc('app_org_update_member_role', {
        p_session_id: context.sessionId,
        p_user_id: userId,
        p_role_key: role,
      })
      if (error) return fail('Não foi possível alterar o cargo.', 500)
      if (!data?.success) return fail(data?.error || 'Não foi possível alterar o cargo.', 403)
      return NextResponse.json({ success: true, role_key: data.role_key })
    }

    if (action === 'remove') {
      const userId = Number(body.user_id)
      if (!Number.isFinite(userId) || userId <= 0) return fail('Membro inválido.')

      // Defesa em profundidade: não-superadmin não revoga superadmin.
      if (context.user.is_superadmin !== true) {
        const { data: target } = await supabase
          .from('users')
          .select('is_superadmin')
          .eq('id', userId)
          .maybeSingle()
        if (target?.is_superadmin === true) {
          return fail('Somente superadministradores podem revogar o vínculo de um superadministrador.', 403)
        }
      }

      const { data, error } = await supabase.rpc('app_org_remove_member', {
        p_session_id: context.sessionId,
        p_user_id: userId,
      })
      if (error) return fail('Não foi possível revogar o vínculo.', 500)
      if (!data?.success) return fail(data?.error || 'Não foi possível revogar.', 403)
      await logAccessAudit({
        action: 'member.remove',
        resource: 'organization_access',
        resourceId: context.organizationId,
        actorId: context.userId,
        environment: context.environment,
        organizationId: context.organizationId,
        ok: true,
        meta: { user_id: userId },
      })
      return NextResponse.json({ success: true })
    }

    return fail('Ação inválida.')
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof AdminAuthError) return fail(error.message, error.status)
    console.error('[organization/members]', safeErrorLabel(error))
    return fail('Falha ao processar a solicitação.', 500)
  }
}
