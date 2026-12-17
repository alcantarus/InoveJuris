import { NextResponse } from 'next/server'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { requireSameOrigin } from '@/lib/same-origin'
import { googleStatusPayload, testGoogleConnection } from '@/lib/google/connection'
import {
  googleRouteError,
  requireGoogleContext,
} from '@/lib/google/route-guard'

export const dynamic = 'force-dynamic'

/** Teste real: renova o token no Google e confere a conta. Auditado. */
export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const rl = rateLimit(
      `integrations-google-test:${getClientIp(request)}`,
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
    const status = await testGoogleConnection(scope, ctx.userId)
    return NextResponse.json(
      { ok: true, message: 'Conexão com o Google funcionando.', ...googleStatusPayload(status) },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    return googleRouteError(error)
  }
}
