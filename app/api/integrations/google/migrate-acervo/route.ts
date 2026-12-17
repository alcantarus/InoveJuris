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
 * POST { dry_run?, limit?, trash_originals?,
 *        finalize_environment_folder?, confirm_finalize?,
 *        confirm_archive_remaining? }:
 * dry_run é TRUE por padrão; executar exige dry_run === false
 * explícito. trash_originals só vale na execução e só com true
 * explícito — sem ele, o original legado fica onde está.
 *
 * finalize_environment_folder === true acrescenta `finalizacao` à
 * resposta: com dry_run, preview somente leitura (contagens +
 * inspeção do Drive, sem migrar/renomear/criar pasta); executando,
 * exige confirm_finalize === true, roda UM lote (limit <= 20) com os
 * originais indo para a lixeira só após cópia verificada e, com a
 * migração zerada e as rotinas em tenant, renomeia a pasta legada
 * Produção/Homologação para nome de arquivo claro — para o Drive
 * mostrar exatamente a pasta tenant, nunca "Produção (1)".
 * confirm_archive_remaining === true autoriza arquivar (preservando)
 * arquivos restantes sem índice dentro da pasta legada renomeada.
 * Resposta: contagens + pulados/falhas/avisos por id + motivo e, na
 * finalização, só contagens/códigos fechados (sem nome de cliente).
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
    // 40/10min: a finalização repete um lote de até 20 por chamada
    // (25 lotes = 500 arquivos) sem bater em 429 no meio; continua
    // protegido contra abuso, com same-origin + permissão connect.
    const rl = rateLimit(
      `integrations-google-migrate-acervo:${getClientIp(request)}`,
      40,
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
      finalizeEnvironmentFolder: body?.finalize_environment_folder === true,
      confirmFinalize: body?.confirm_finalize === true,
      confirmArchiveRemaining: body?.confirm_archive_remaining === true,
    })
    return NextResponse.json(
      { ok: true, ...resultado },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    return googleRouteError(error)
  }
}
