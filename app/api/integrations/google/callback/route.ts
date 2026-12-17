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
import { requireGoogleContext } from '@/lib/google/route-guard'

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
 * A resposta nunca carrega token nem e-mail na URL: só o desfecho.
 */
export async function GET(request: Request) {
  const origin = new URL(request.url).origin
  // Contrato com a tela: aba real de Configurações é `integrations`
  // (Integrações & API) e a seção lê ?google=conectado|erro (+msg=<código>
  // em erro). Nunca token nem e-mail na URL: só o desfecho.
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

  try {
    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const state = searchParams.get('state')
    const err = searchParams.get('error')
    if (err) return redirect('error', 'google_denied')
    if (!code || !state) return redirect('error', 'missing_params')

    // Revalida sessão + RBAC (não confia apenas no cookie de state).
    const { ctx, scope } = await requireGoogleContext('connect')

    const cookieStore = await cookies()
    const expectedState = cookieStore.get('oauth_google_tenant_state')?.value
    const ctxRaw = cookieStore.get('oauth_google_tenant_ctx')?.value
    // Uso único: apaga antes de trocar o código, dê certo ou errado.
    cookieStore.delete({ name: 'oauth_google_tenant_state', path: '/api/integrations/google' })
    cookieStore.delete({ name: 'oauth_google_tenant_ctx', path: '/api/integrations/google' })

    if (!expectedState || !ctxRaw || !sameState(state, expectedState)) {
      return redirect('error', 'invalid_state')
    }

    let oauthCtx: GoogleOauthCtx = {}
    try {
      oauthCtx = JSON.parse(ctxRaw)
    } catch {
      return redirect('error', 'invalid_context')
    }

    if (oauthCtx.environment !== scope.environment) {
      return redirect('error', 'session_environment_changed')
    }
    if ((oauthCtx.organizationId || null) !== scope.organizationId) {
      return redirect('error', 'session_org_changed')
    }
    if (String(oauthCtx.userId ?? '') !== String(ctx.userId)) {
      return redirect('error', 'session_user_changed')
    }

    await exchangeGoogleCodeAndSave(scope, {
      code,
      redirectUri: googleRedirectUri(request.url),
      actorId: ctx.userId,
    })

    return redirect('success')
  } catch (error) {
    await logAccessAudit({
      action: 'GOOGLE_TENANT_CONNECT_FAILED',
      resource: 'tenant_google_connections',
      ok: false,
      meta: {
        etapa: 'callback',
        code:
          error instanceof GoogleConnectionError ? error.code : 'unknown',
      },
    }).catch(() => undefined)
    if (error instanceof GoogleConnectionError) {
      return redirect('error', error.code)
    }
    return redirect('error', 'callback_error')
  }
}
