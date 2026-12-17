import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { logAccessAudit } from '@/lib/access-audit'
import {
  exchangeGoogleCodeAndSave,
  GoogleConnectionError,
  googleRedirectUri,
} from '@/lib/google/connection'
import {
  codigoDiagnosticoDoErroGoogle,
  googleOAuthSafeError,
  type GoogleOAuthDiagnosticCode,
} from '@/lib/google/oauth-diagnostics'
import {
  requireGoogleContext,
  type GoogleRouteContext,
} from '@/lib/google/route-guard'

export const dynamic = 'force-dynamic'

type GoogleOauthCtx = {
  organizationId?: string | null
  environment?: 'production' | 'test'
  userId?: number | string
}

function sameState(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}

/**
 * Callback do OAuth do escritório. Revalida sessão, RBAC, state (nonce em
 * cookie httpOnly, uso único) e o contexto organização+ambiente+usuário
 * que iniciou o fluxo — nada é gravado se qualquer peça divergir.
 * A resposta nunca carrega token nem e-mail na URL: só o desfecho e um
 * código estável de diagnóstico que a tela traduz.
 * Auditoria só com enum fechado do erro do Google: nunca descrição livre,
 * código OAuth, state ou token.
 */
export async function GET(request: Request) {
  const origin = new URL(request.url).origin
  const redirect = (status: 'success' | 'error', msg?: string) => {
    const params = new URLSearchParams({
      tab: 'integrations',
      google: status === 'success' ? 'conectado' : 'erro',
      ...(msg ? { msg } : {}),
    })
    return NextResponse.redirect(`${origin}/configuracoes?${params.toString()}`)
  }

  const rl = rateLimit(
    `integrations-google-callback:${getClientIp(request)}`,
    30,
    10 * 60 * 1000
  )
  if (!rl.ok) return redirect('error', 'rate_limited')

  let contexto: GoogleRouteContext | null = null
  const falhar = async (
    code: GoogleOAuthDiagnosticCode,
    googleError?: unknown
  ) => {
    if (contexto) {
      await logAccessAudit({
        action: 'GOOGLE_TENANT_CONNECT_FAILED',
        resource: 'tenant_google_connections',
        actorId: contexto.ctx.userId,
        environment: contexto.scope.environment,
        organizationId: contexto.scope.organizationId,
        ok: false,
        meta: {
          etapa: 'callback',
          code,
          googleError: googleOAuthSafeError(googleError),
        },
      }).catch(() => undefined)
    }
    return redirect('error', code)
  }

  try {
    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const state = searchParams.get('state')
    const err = searchParams.get('error')

    // Revalida sessão + RBAC primeiro (não confia apenas no cookie de
    // state) para toda falha ser auditada no escopo exato.
    contexto = await requireGoogleContext('connect')
    const { ctx, scope } = contexto

    if (err) return falhar(codigoDiagnosticoDoErroGoogle(err), err)
    if (!code || !state) return falhar('missing_params')

    const cookieStore = await cookies()
    const expectedState = cookieStore.get('oauth_google_tenant_state')?.value
    const ctxRaw = cookieStore.get('oauth_google_tenant_ctx')?.value
    // Uso único: apaga antes de trocar o código, dê certo ou errado.
    cookieStore.delete({ name: 'oauth_google_tenant_state', path: '/api/integrations/google' })
    cookieStore.delete({ name: 'oauth_google_tenant_ctx', path: '/api/integrations/google' })

    if (!expectedState || !ctxRaw || !sameState(state, expectedState)) {
      return falhar('invalid_state')
    }

    let oauthCtx: GoogleOauthCtx = {}
    try {
      oauthCtx = JSON.parse(ctxRaw)
    } catch {
      return falhar('invalid_context')
    }

    if (oauthCtx.environment !== scope.environment) {
      return falhar('session_environment_changed')
    }
    if ((oauthCtx.organizationId || null) !== scope.organizationId) {
      return falhar('session_org_changed')
    }
    if (String(oauthCtx.userId ?? '') !== String(ctx.userId)) {
      return falhar('session_user_changed')
    }

    await exchangeGoogleCodeAndSave(scope, {
      code,
      redirectUri: googleRedirectUri(request.url),
      actorId: ctx.userId,
    })

    return redirect('success')
  } catch (error) {
    if (error instanceof GoogleConnectionError) {
      // Troca de código/identificação já auditam na biblioteca com enum
      // seguro; aqui só registramos o que ainda não passou por lá
      // (preflight de configuração e gravação).
      const jaAuditado =
        error.googleError !== undefined ||
        error.code === 'missing_refresh_token'
      if (!jaAuditado) return falhar(error.code as GoogleOAuthDiagnosticCode, error.googleError)
      return redirect('error', error.code)
    }
    if (contexto) return falhar('callback_error')
    return redirect('error', 'callback_error')
  }
}
