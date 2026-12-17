import { NextResponse } from 'next/server'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { requireSameOrigin } from '@/lib/same-origin'
import { disconnectGoogleConnection, googleStatusPayload } from '@/lib/google/connection'
import {
  googleRouteError,
  requireGoogleContext,
} from '@/lib/google/route-guard'

export const dynamic = 'force-dynamic'

/**
 * Desconecta a conta Google do escritório: revoga no Google, apaga o
 * token cifrado e as pastas cacheadas. Exige confirmação explícita
 * ({ confirm: true }) — a tela nomeia a conta antes de chamar.
 * Arquivos já no Drive do escritório permanecem.
 */
export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const rl = rateLimit(
      `integrations-google-disconnect:${getClientIp(request)}`,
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
    const body: any = await request.json().catch(() => ({}))
    if (body?.confirm !== true) {
      return NextResponse.json(
        {
          error:
            'Confirme a desconexão: a autorização será revogada no Google e as rotinas passarão a pedir reconexão.',
          code: 'confirm_required',
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      )
    }
    const result = await disconnectGoogleConnection(scope, ctx.userId)
    return NextResponse.json(
      { ok: true, revogadoNoGoogle: result.revogadoNoGoogle, ...googleStatusPayload(result.status) },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    return googleRouteError(error)
  }
}
