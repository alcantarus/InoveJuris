import { NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import {
  buildGoogleAuthUrl,
  googleRedirectUri,
} from '@/lib/google/connection'
import {
  googleRouteError,
  requireGoogleContext,
} from '@/lib/google/route-guard'

export const dynamic = 'force-dynamic'

/**
 * Inicia o OAuth da conta Google do escritório (tenant).
 * Mesmo padrão do Backup: state com nonce em cookie httpOnly + contexto
 * (organização/ambiente/usuário) que o callback revalida contra a sessão.
 * access_type=offline + prompt=consent: refresh token novo a cada conexão.
 */
export async function GET(request: Request) {
  try {
    const rl = rateLimit(
      `integrations-google-auth:${getClientIp(request)}`,
      20,
      10 * 60 * 1000
    )
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'Muitas tentativas. Aguarde alguns minutos.' },
        { status: 429, headers: { 'Cache-Control': 'no-store' } }
      )
    }

    const { ctx, scope } = await requireGoogleContext('connect')

    const clientId = process.env.GOOGLE_CLIENT_ID
    if (!clientId) {
      return NextResponse.json(
        {
          error:
            'Integração Google indisponível: credenciais do aplicativo não configuradas no servidor.',
          code: 'config_missing',
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      )
    }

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

    const url = buildGoogleAuthUrl({
      clientId,
      redirectUri: googleRedirectUri(request.url),
      state,
    })
    return NextResponse.json(
      { url },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    return googleRouteError(error)
  }
}
