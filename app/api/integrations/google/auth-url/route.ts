import { NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { logAccessAudit } from '@/lib/access-audit'
import {
  buildGoogleAuthUrl,
  GoogleConnectionError,
  preflightGoogleOAuth,
} from '@/lib/google/connection'
import {
  googleRouteError,
  requireGoogleContext,
  type GoogleRouteContext,
} from '@/lib/google/route-guard'

export const dynamic = 'force-dynamic'

/**
 * Inicia o OAuth da conta Google do escritório (tenant).
 * Preflight antes de qualquer cookie/redirecionamento: chave mestra,
 * Client ID, Client Secret e redirect deste domínio precisam estar
 * válidos, senão a pessoa autorizaria no Google e só falharia no retorno.
 * State com nonce em cookie httpOnly + contexto que o callback revalida.
 * access_type=offline + prompt=consent: refresh token novo a cada conexão.
 */
export async function GET(request: Request) {
  let contexto: GoogleRouteContext | null = null
  try {
    const rl = rateLimit(
      `integrations-google-auth:${getClientIp(request)}`,
      20,
      10 * 60 * 1000
    )
    if (!rl.ok) {
      return NextResponse.json(
        {
          error:
            'Muitas tentativas de conexão em pouco tempo. Aguarde alguns minutos e tente de novo.',
          code: 'rate_limited',
        },
        { status: 429, headers: { 'Cache-Control': 'no-store' } }
      )
    }

    contexto = await requireGoogleContext('connect')
    const { ctx, scope } = contexto

    // Falha aqui = diagnóstico acionável na tela, sem ir ao Google.
    const { clientId, redirectUri } = preflightGoogleOAuth(request.url)

    const nonce = randomBytes(32).toString('hex')
    const state = `${nonce}:google_tenant`
    const cookieStore = await cookies()
    const opts = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      path: '/api/integrations/google',
      maxAge: 10 * 60,
    }
    cookieStore.set('oauth_google_tenant_state', state, opts)
    cookieStore.set(
      'oauth_google_tenant_ctx',
      JSON.stringify({
        organizationId: scope.organizationId,
        environment: scope.environment,
        userId: ctx.userId,
      }),
      opts
    )

    const url = buildGoogleAuthUrl({ clientId, redirectUri, state })
    return NextResponse.json(
      { url, redirectUri },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    if (contexto && error instanceof GoogleConnectionError) {
      await logAccessAudit({
        action: 'GOOGLE_TENANT_CONNECT_FAILED',
        resource: 'tenant_google_connections',
        actorId: contexto.ctx.userId,
        environment: contexto.scope.environment,
        organizationId: contexto.scope.organizationId,
        ok: false,
        meta: {
          etapa: 'preflight',
          code: error.code,
          googleError: error.googleError ?? 'unknown',
        },
      }).catch(() => undefined)
    }
    return googleRouteError(error)
  }
}
