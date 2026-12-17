import { NextResponse } from 'next/server'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { requireSameOrigin } from '@/lib/same-origin'
import {
  ensureDefaultGoogleFolders,
  extrairIdPastaDrive,
  getGoogleConnectionStatus,
  googleStatusPayload,
  listGoogleFolders,
  setGoogleFolders,
} from '@/lib/google/connection'
import {
  googleRouteError,
  requireGoogleContext,
} from '@/lib/google/route-guard'

export const dynamic = 'force-dynamic'

/**
 * Pastas Acervo/Backup do escritório da sessão + opções visíveis ao app
 * na conta conectada (para a tela oferecer escolha). Sem conexão ou sem
 * resposta do Drive, options vai vazio e a tela usa o campo manual.
 */
export async function GET() {
  try {
    const { scope, canConnect } = await requireGoogleContext('read')
    const status = await getGoogleConnectionStatus(scope)
    let options: Array<{ id: string; name: string; url: string }> = []
    if (status.connected) {
      options = await listGoogleFolders(scope).catch(() => [])
    }
    return NextResponse.json(
      {
        ...googleStatusPayload(status),
        acervoFolderId: status.acervoFolderId,
        acervoFolderName: status.acervoFolderName,
        backupFolderId: status.backupFolderId,
        backupFolderName: status.backupFolderName,
        options,
        canConnect,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    return googleRouteError(error)
  }
}

/**
 * Define as pastas no servidor. Contrato da tela:
 * - { action: 'ensure-default', kind? }: cria/reaproveita
 *   InoveJuris/Acervo e InoveJuris/Backups (plural) na conta conectada;
 *   com kind, só aquela pasta volta ao padrão e a outra escolhida fica;
 * - { acervoFolderId?, backupFolderId? }: aponta pastas existentes,
 *   conferidas no Drive da conta conectada antes de gravar (id puro ou
 *   link do Drive colado).
 * Também aceita a forma antiga da tela ({ kind, mode, folderId }) para
 * não quebrar uma versão em cache.
 */
export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const rl = rateLimit(
      `integrations-google-folders:${getClientIp(request)}`,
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

    const querPadrao =
      body?.action === 'ensure-default' ||
      body?.mode === 'default' ||
      body?.useDefault === true
    const idLegado = extrairIdPastaDrive(body?.folderId ?? body?.folderIdOrUrl)
    const acervoFolderId =
      extrairIdPastaDrive(body?.acervoFolderId) ??
      (body?.kind === 'acervo' ? idLegado ?? undefined : undefined)
    const backupFolderId =
      extrairIdPastaDrive(body?.backupFolderId) ??
      (body?.kind === 'backup' ? idLegado ?? undefined : undefined)

    const kindPadrao =
      body?.kind === 'acervo' || body?.kind === 'backup' ? body.kind : undefined
    const status = querPadrao
      ? await ensureDefaultGoogleFolders(scope, ctx.userId, {}, kindPadrao)
      : await setGoogleFolders(
          scope,
          {
            acervoFolderId: acervoFolderId ?? undefined,
            backupFolderId: backupFolderId ?? undefined,
          },
          ctx.userId
        )

    return NextResponse.json(
      { ok: true, ...googleStatusPayload(status) },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    return googleRouteError(error)
  }
}
