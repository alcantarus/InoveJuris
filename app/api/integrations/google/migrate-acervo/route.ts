import { NextResponse } from 'next/server'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { requireSameOrigin } from '@/lib/same-origin'
import { migrateAcervoLegadoParaTenant } from '@/lib/google/acervo-migration'
import {
  googleRouteError,
  requireGoogleContext,
} from '@/lib/google/route-guard'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Migração do Acervo legado para a conexão Google do escritório da
 * sessão (só organizações legadas do Al, no ambiente da sessão — outro
 * escopo falha fechado na lib).
 *
 * GET: dry-run de leitura — contagens, pulados e motivos, sem baixar
 * nem gravar nada.
 *
 * POST { dry_run?, limit?, trash_originals? }: dry_run é TRUE por
 * padrão; executar exige dry_run === false explícito. trash_originals
 * só vale na execução e só com true explícito — sem ele, o original
 * legado fica onde está. Resposta: contagens + pulados/falhas/avisos
 * por id + motivo (sem nome de cliente).
 */
export async function GET(request: Request) {
  try {
    const rl = rateLimit(
      `integrations-google-migrate-acervo:${getClientIp(request)}`,
      20,
      10 * 60 * 1000
    )
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'Muitas tentativas. Aguarde alguns minutos.' },
        { status: 429, headers: { 'Cache-Control': 'no-store' } }
      )
    }
    const { ctx, scope } = await requireGoogleContext('read')
    const resultado = await migrateAcervoLegadoParaTenant({
      environment: scope.environment,
      organizationId: scope.organizationId,
      actorId: ctx.userId,
      dryRun: true,
    })
    return NextResponse.json(
      { ok: true, ...resultado },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    return googleRouteError(error)
  }
}

export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const rl = rateLimit(
      `integrations-google-migrate-acervo:${getClientIp(request)}`,
      10,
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

    const resultado = await migrateAcervoLegadoParaTenant({
      environment: scope.environment,
      organizationId: scope.organizationId,
      actorId: ctx.userId,
      // Qualquer coisa que não seja false explícito continua dry-run.
      dryRun: body?.dry_run !== false,
      limit: typeof body?.limit === 'number' ? body.limit : undefined,
      trashOriginals: body?.trash_originals === true,
    })
    return NextResponse.json(
      { ok: true, ...resultado },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    return googleRouteError(error)
  }
}
