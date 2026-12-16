import { randomBytes } from 'crypto'
import { NextResponse } from 'next/server'
import { getSupabaseServer } from '@/lib/supabase-server'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createSmtpTransport, loadSmtpConfig } from '@/lib/smtp-config'
import { logAccessAudit } from '@/lib/access-audit'
import { validadeConviteValida } from '@/lib/organizacao/acessos-logic'
import { requireSameOrigin } from '@/lib/same-origin'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { safeErrorLabel } from '@/lib/safe-log'

export const runtime = 'nodejs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROLES = ['admin', 'lawyer', 'assistant', 'viewer']
const WRITE_ACTIONS = new Set(['create', 'resend', 'revoke', 'delete', 'send_email'])

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

function newToken(): string {
  return randomBytes(24).toString('hex')
}

function inviteLink(origin: string, token: string): string {
  return `${origin.replace(/\/$/, '')}/convite/${token}`
}

function formatDatePt(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('pt-BR')
}

export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const context = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    const supabase = await getSupabaseServer(context)

    if (!['list', ...WRITE_ACTIONS].includes(action)) {
      return fail('Ação inválida.')
    }

    const requiredSlug = WRITE_ACTIONS.has(action) ? 'members.manage' : 'users.read'
    if (!(await serverCan(context, requiredSlug))) {
      return fail('Acesso negado.', 403)
    }
    if (WRITE_ACTIONS.has(action)) {
      const rl = rateLimit(
        `organization-invites:${context.userId}:${getClientIp(request)}`,
        30,
        10 * 60 * 1000
      )
      if (!rl.ok) return fail('Muitos convites em pouco tempo. Aguarde alguns minutos.', 429)
    }

    const organizationId =
      typeof body.organization_id === 'string' && UUID_RE.test(body.organization_id.trim())
        ? body.organization_id.trim()
        : null

    if (action === 'list') {
      const payload: Record<string, unknown> = { p_session_id: context.sessionId }
      if (organizationId) payload.p_organization_id = organizationId
      const { data, error } = await supabase.rpc('app_list_member_invites', payload)
      if (error) return fail('Não foi possível listar os convites.', 500)
      if (!data?.success) return fail(data?.error || 'Acesso negado.', 403)
      // A8: token/link de convite só para quem gerencia membros. Quem só
      // tem users.read lista os convites sem o segredo do link, mesmo que
      // a RPC devolva o token.
      const canManage = await serverCan(context, 'members.manage')
      const invites = (data.invites || []).map((invite: Record<string, unknown>) => {
        if (canManage || !invite || typeof invite !== 'object') return invite
        const { token, link, invite_link, url, ...rest } = invite as Record<string, unknown>
        void token; void link; void invite_link; void url
        return rest
      })
      return NextResponse.json({ success: true, invites })
    }

    if (action === 'create') {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      const role = typeof body.role_key === 'string' ? body.role_key.trim() : ''
      const profileName = typeof body.profile_name === 'string' ? body.profile_name.trim() : ''
      const phone = typeof body.phone === 'string' ? body.phone.trim() : ''
      if (!email || !ROLES.includes(role) || !organizationId) {
        return fail('E-mail, cargo ou organização inválidos.')
      }
      const expiresDays = validadeConviteValida(body.expires_days)
        ? Number(body.expires_days)
        : 7
      const token = newToken()
      const { data, error } = await supabase.rpc('app_create_member_invite', {
        p_session_id: context.sessionId,
        p_email: email,
        p_role_key: role,
        p_profile_name: profileName,
        p_organization_id: organizationId,
        p_token: token,
        p_phone: phone || null,
        p_expires_days: expiresDays,
      })
      if (error) return fail('Não foi possível criar o convite.', 500)
      if (!data?.success) return fail(data?.error || 'Não foi possível criar o convite.', 403)
      await logAccessAudit({
        action: 'invite.create',
        resource: 'organization_access',
        resourceId: organizationId,
        actorId: context.userId,
        environment: context.environment,
        organizationId,
        ok: true,
        meta: { invite_id: data.invite_id, profile_name: profileName, expires_days: expiresDays },
      })
      const origin = new URL(request.url).origin
      return NextResponse.json({
        success: true,
        invite_id: data.invite_id,
        token: data.token,
        link: inviteLink(origin, data.token),
      })
    }

    const inviteId =
      typeof body.invite_id === 'string' && UUID_RE.test(body.invite_id.trim())
        ? body.invite_id.trim()
        : ''
    if (!inviteId) return fail('Convite inválido.')

    if (action === 'resend') {
      const token = newToken()
      const { data, error } = await supabase.rpc('app_resend_member_invite', {
        p_session_id: context.sessionId,
        p_invite_id: inviteId,
        p_token: token,
      })
      if (error) return fail('Não foi possível reenviar o convite.', 500)
      if (!data?.success) return fail(data?.error || 'Não foi possível reenviar o convite.', 403)
      const origin = new URL(request.url).origin
      return NextResponse.json({
        success: true,
        invite_id: data.invite_id,
        token: data.token,
        link: inviteLink(origin, data.token),
      })
    }

    if (action === 'revoke' || action === 'delete') {
      const rpc = action === 'revoke' ? 'app_revoke_member_invite' : 'app_delete_member_invite'
      const { data, error } = await supabase.rpc(rpc, {
        p_session_id: context.sessionId,
        p_invite_id: inviteId,
      })
      if (error) return fail('Não foi possível concluir a ação.', 500)
      if (!data?.success) return fail(data?.error || 'Não foi possível concluir a ação.', 403)
      return NextResponse.json({ success: true })
    }

    if (action === 'send_email') {
      const service = createServiceRoleClient()
      const { data: invite, error: inviteError } = await service
        .from('member_invites')
        .select('id, email, token, profile_name, organization_id, environment, expires_at, status')
        .eq('id', inviteId)
        .maybeSingle()
      if (inviteError || !invite) return fail('Convite não encontrado.', 404)
      if (invite.status !== 'pending') return fail('Só é possível enviar convites pendentes.')

      // Defesa em profundidade: exige admin da organização do convite
      // (as RPCs de gestão validam o mesmo no banco).
      if (context.user?.is_superadmin !== true) {
        const { data: link } = await service
          .from('user_organizations')
          .select('role_key')
          .eq('user_id', context.userId)
          .eq('organization_id', invite.organization_id)
          .eq('is_active', true)
          .maybeSingle()
        if (link?.role_key !== 'admin') return fail('Acesso negado.', 403)
      }

      const { data: org } = await service
        .from('organizations')
        .select('name')
        .eq('id', invite.organization_id)
        .maybeSingle()

      const smtp = await loadSmtpConfig(service, context.environment, invite.organization_id)
      if (!smtp || !smtp.host || !smtp.user || !smtp.password) {
        return fail('SMTP não configurado. Ajuste em Configurações > Integrações.', 400)
      }

      const origin = new URL(request.url).origin
      const link = inviteLink(origin, invite.token)
      const orgName = org?.name || 'sua organização'
      const profile = invite.profile_name || 'membro'
      const expires = formatDatePt(invite.expires_at)

      const transport = createSmtpTransport(smtp)
      const from = smtp.from_email || smtp.user
      await transport.sendMail({
        from,
        to: invite.email,
        subject: `Convite para ${orgName} · InoveJuris`,
        text: [
          `Olá!`,
          ``,
          `Você foi convidado(a) para participar de ${orgName} no InoveJuris com o perfil ${profile}.`,
          ``,
          `Aceite pelo link:`,
          link,
          ``,
          expires ? `O convite expira em ${expires}.` : '',
          `Se você não esperava este convite, ignore esta mensagem.`,
        ]
          .filter(Boolean)
          .join('\n'),
        html: `
          <div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;color:#0f172a">
            <h2 style="font-size:18px;margin:0 0 8px">Convite para ${orgName}</h2>
            <p style="font-size:14px;line-height:1.6;color:#334155;margin:0 0 16px">
              Você foi convidado(a) para participar de <b>${orgName}</b> no InoveJuris
              com o perfil <b>${profile}</b>.
            </p>
            <p style="margin:0 0 18px">
              <a href="${link}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:10px">
                Aceitar convite
              </a>
            </p>
            <p style="font-size:12px;color:#64748b;line-height:1.6;margin:0 0 6px">
              Se o botão não funcionar, copie e cole este endereço no navegador:<br>
              <span style="color:#2563eb;word-break:break-all">${link}</span>
            </p>
            ${expires ? `<p style="font-size:12px;color:#64748b">O convite expira em ${expires}.</p>` : ''}
            <p style="font-size:12px;color:#94a3b8;margin-top:18px">
              Se você não esperava este convite, ignore esta mensagem.
            </p>
          </div>
        `,
      })

      const { data: marcado, error: marcaErro } = await service
        .from('member_invites')
        .update({ last_sent_at: new Date().toISOString(), last_sent_channel: 'email' })
        .eq('id', inviteId)
        .eq('organization_id', invite.organization_id)
        .eq('environment', invite.environment)
        .select('id')
      if (marcaErro || !marcado || marcado.length === 0) {
        return fail(
          'O e-mail foi enviado, mas não consegui marcar o envio no convite. Confira na lista antes de reenviar.',
          500
        )
      }
      await logAccessAudit({
        action: 'invite.send_email',
        resource: 'organization_access',
        resourceId: invite.organization_id,
        actorId: context.userId,
        environment: invite.environment,
        organizationId: invite.organization_id,
        ok: true,
        meta: { invite_id: inviteId },
      })

      return NextResponse.json({ success: true, link })
    }

    return fail('Ação inválida.')
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof ServiceRoleConfigError) {
      console.error('[organization/invites]', safeErrorLabel(error))
      return fail('Servidor sem configuração de leitura.', 503)
    }
    console.error('[organization/invites]', safeErrorLabel(error))
    return fail('Falha ao processar a solicitação.', 500)
  }
}
