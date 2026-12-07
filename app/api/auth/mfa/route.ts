import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import {
  generateMfaSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  mfaOtpauthUrl,
  verifyTotp,
} from '@/lib/totp'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_MFA_ATTEMPTS = 5

function fail(error: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ success: false, error, ...extra }, { status })
}

/**
 * MFA configurável (TOTP).
 *
 * - `verify`: antes do login concluir (sem sessão) - valida o código do challenge;
 * - `status`, `begin`, `confirm`, `disable`: sessão do próprio usuário;
 * - `admin_set_required`, `admin_reset`: administração em Usuários.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const action = typeof body.action === 'string' ? body.action : ''

  // ---- Verificação do segundo fator (antes da sessão existir) ----
  if (action === 'verify') {
    try {
      const challengeId = typeof body.challenge === 'string' ? body.challenge : ''
      const code = typeof body.code === 'string' ? body.code.trim() : ''
      if (!challengeId || !code) return fail('Informe o código do autenticador.')

      const service = createServiceRoleClient()
      const { data: challenge } = await service
        .from('login_challenges')
        .select('id, user_id, used_at, expires_at, mfa_attempts')
        .eq('id', challengeId)
        .maybeSingle()

      if (!challenge || challenge.used_at || new Date(challenge.expires_at) < new Date()) {
        return fail('A validação expirou. Faça login novamente.', 401)
      }
      if (Number(challenge.mfa_attempts || 0) >= MAX_MFA_ATTEMPTS) {
        return fail('Muitas tentativas. Faça login novamente.', 429)
      }

      const { data: user } = await service
        .from('users')
        .select('id, mfa_secret')
        .eq('id', challenge.user_id)
        .maybeSingle()

      if (!user?.mfa_secret) return fail('MFA não configurada. Faça login novamente.', 400)

      let ok = false
      if (/^\d{6}$/.test(code) && verifyTotp(user.mfa_secret, code)) {
        ok = true
      } else {
        // Alternativa ao aparelho perdido: código de recuperação de uso único.
        const { data: recovery } = await service
          .from('user_mfa_recovery_codes')
          .select('id')
          .eq('user_id', challenge.user_id)
          .eq('code_hash', hashRecoveryCode(code))
          .is('used_at', null)
          .maybeSingle()
        if (recovery) {
          await service
            .from('user_mfa_recovery_codes')
            .update({ used_at: new Date().toISOString() })
            .eq('id', recovery.id)
          ok = true
        }
      }

      if (!ok) {
        await service
          .from('login_challenges')
          .update({ mfa_attempts: Number(challenge.mfa_attempts || 0) + 1 })
          .eq('id', challengeId)
        return fail('Código inválido ou expirado. Confira o aparelho e tente novamente.', 401)
      }

      await service
        .from('login_challenges')
        .update({ mfa_verified_at: new Date().toISOString() })
        .eq('id', challengeId)

      return NextResponse.json({ success: true })
    } catch (error) {
      if (error instanceof ServiceRoleConfigError) return fail('Servidor sem configuração.', 503)
      console.error('[auth/mfa verify]', error)
      return fail('Falha ao verificar o código.', 500)
    }
  }

  // ---- Ações autenticadas ----
  try {
    const context = await requireSessionContext()
    const service = createServiceRoleClient()
    const call = async (fn: string, params: Record<string, unknown>) => {
      const { data, error } = await service.rpc(fn, params)
      if (error) throw new Error(error.message)
      if (!data?.success) throw new Error(data?.error || 'Não foi possível concluir.')
      return data
    }

    if (action === 'status') {
      const data = await call('app_mfa_status', { p_session_id: context.sessionId })
      return NextResponse.json({ success: true, ...data })
    }

    if (action === 'begin') {
      const secret = generateMfaSecret()
      await call('app_mfa_save_secret', { p_session_id: context.sessionId, p_secret: secret })
      const email = typeof context.user?.email === 'string' ? context.user.email : 'usuario'
      return NextResponse.json({ success: true, secret, otpauthUrl: mfaOtpauthUrl(secret, email) })
    }

    if (action === 'confirm') {
      const code = typeof body.code === 'string' ? body.code.trim() : ''
      const { data: row } = await service
        .from('users')
        .select('mfa_secret')
        .eq('id', context.userId)
        .maybeSingle()
      if (!row?.mfa_secret) return fail('Inicie o cadastro da MFA novamente.')
      if (!/^\d{6}$/.test(code) || !verifyTotp(row.mfa_secret, code)) {
        return fail('Código inválido. Confira o horário do aparelho e tente novamente.')
      }
      const recoveryCodes = generateRecoveryCodes()
      await call('app_mfa_confirm', {
        p_session_id: context.sessionId,
        p_recovery_hashes: recoveryCodes.map(hashRecoveryCode),
      })
      // Os códigos puros só aparecem uma vez.
      return NextResponse.json({ success: true, recoveryCodes })
    }

    if (action === 'disable') {
      await call('app_mfa_disable', { p_session_id: context.sessionId })
      return NextResponse.json({ success: true })
    }

    if (action === 'admin_set_required' || action === 'admin_reset') {
      if (!(await serverCan(context, 'members.manage'))) return fail('Acesso negado.', 403)
      const userId = Number(body.user_id)
      if (!Number.isFinite(userId) || userId <= 0) return fail('Usuário inválido.')
      if (action === 'admin_set_required') {
        const required = body.required === true
        await call('app_admin_set_mfa_required', {
          p_session_id: context.sessionId,
          p_user_id: userId,
          p_required: required,
        })
        return NextResponse.json({ success: true, mfa_required: required })
      }
      await call('app_admin_reset_mfa', { p_session_id: context.sessionId, p_user_id: userId })
      return NextResponse.json({ success: true })
    }

    return fail('Ação inválida.')
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof ServiceRoleConfigError) return fail('Servidor sem configuração.', 503)
    console.error('[auth/mfa]', error)
    return fail(error instanceof Error ? error.message : 'Falha ao processar a MFA.', 500)
  }
}
