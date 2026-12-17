import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { UUID_RE } from '@/lib/multiarea'
import {
  createResumableSession,
  driveConfigFromEnv,
  ensureFolderPath,
  getAccessToken,
  getFileMetadata,
} from '@/lib/files/drive'
import {
  folderPath, safeFileName, sanitizeFileNameInput, tenantAcervoSegments,
} from '@/lib/files/path'
import {
  ensureDefaultGoogleFolders, getGoogleAccessToken, getGoogleConnectionStatus,
  GoogleConnectionError, scopeFromSessionContext,
} from '@/lib/google/connection'
import {
  getCachedGoogleFolder, putCachedGoogleFolder,
} from '@/lib/google/folder-cache'
import {
  ACERVO_MANUAL_PURPOSE, acervoManualDocType, acervoManualRoute,
  COMPROVANTE_DESPESA_DOC_TYPE_LEGADO, COMPROVANTE_DESPESA_DOC_TYPE_TENANT,
  COMPROVANTE_DESPESA_PURPOSE, comprovanteDespesaRoute, marketingAcervoRoute,
  MSG_ACERVO_MANUAL_SEM_CONEXAO, MSG_COMPROVANTE_SEM_CONEXAO,
} from '@/lib/google/routine-switch'

export const runtime = 'nodejs'

const MODULE_PERMISSION: Record<string, string> = {
  clientes: 'clients',
  documentos: 'documents',
  // Comprovante de despesa financiada: pasta do cliente, módulo Contratos.
  contratos: 'contracts',
  // Marketing ainda não tem slugs próprios no catálogo; usa o de documentos.
  marketing: 'documents',
}

const MIME_PERMITIDOS = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'text/plain',
  'audio/mpeg',
  'audio/ogg',
  'video/mp4',
])

const LIMITE_BYTES = 2 * 1024 * 1024 * 1024

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

function lerTamanho(v: unknown): number | null {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 && n <= LIMITE_BYTES ? n : null
}

/** Lista os anexos ativos da organização ativa (opcionalmente por módulo/cliente). */
export async function GET(request: Request) {
  try {
    const ctx = await requireSessionContext()
    const { searchParams } = new URL(request.url)
    const modulo = searchParams.get('module') || ''
    const prefixo = MODULE_PERMISSION[modulo]
    if (!prefixo) return fail('Módulo inválido.')
    if (!(await serverCan(ctx, `${prefixo}.read`))) return fail('Acesso negado.', 403)

    const clientId = searchParams.get('client_id')
    const limite = Math.min(Math.max(Number(searchParams.get('limit')) || 50, 1), 100)

    const admin = createServiceRoleClient()
    let query = admin
      .from('files')
      .select('id, name, mime, size, module, document_type, client_id, created_at')
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .eq('status', 'active')
      .eq('module', modulo)
      .order('created_at', { ascending: false })
      .limit(limite)
    if (clientId) {
      const id = Number(clientId)
      if (!Number.isInteger(id) || id <= 0) return fail('Cliente inválido.')
      query = query.eq('client_id', id)
    }

    const { data, error } = await query
    if (error) return fail('Não foi possível listar os arquivos.', 500)
    return NextResponse.json({ success: true, files: data || [] })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[files/list]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao listar os arquivos.', 500)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    if (action !== 'upload_session' && action !== 'complete') return fail('Ação inválida.')

    const modulo = typeof body.module === 'string' ? body.module : ''
    const prefixo = MODULE_PERMISSION[modulo]
    if (!prefixo) return fail('Módulo inválido.')
    // Contratos: quem pode lançar despesa (contracts.update) também anexa
    // o comprovante; contracts.create continua valendo.
    const permitido = modulo === 'contratos'
      ? (await serverCan(ctx, 'contracts.create')) || (await serverCan(ctx, 'contracts.update'))
      : await serverCan(ctx, `${prefixo}.create`)
    if (!permitido) return fail('Acesso negado.', 403)

    if (!ctx.organizationId) return fail('Organização ativa não identificada na sessão.', 403)
    const purpose = typeof body.purpose === 'string' ? body.purpose : ''
    const ehComprovanteDespesa = purpose === COMPROVANTE_DESPESA_PURPOSE
    // Acervo manual é todo upload desta rota fora do comprovante:
    // Clientes, Documentos/modelos do fluxo antigo e Marketing. A
    // finalidade explícita vem do storage-client; chamada antiga sem
    // finalidade não pode contornar a chave e cair no legado.
    const ehAcervoManual = !ehComprovanteDespesa && modulo !== 'contratos'
    if (ehComprovanteDespesa && modulo !== 'contratos') {
      return fail('Finalidade inválida para este módulo.')
    }
    if (purpose === ACERVO_MANUAL_PURPOSE && !ehAcervoManual) {
      return fail('Finalidade inválida para este módulo.')
    }
    if (purpose && !ehComprovanteDespesa && purpose !== ACERVO_MANUAL_PURPOSE) {
      return fail('Finalidade inválida.')
    }
    const admin = createServiceRoleClient()
    const { data: org, error: orgErr } = await admin
      .from('organizations')
      .select('id, name')
      .eq('id', ctx.organizationId)
      .maybeSingle()
    if (orgErr || !org) return fail('Organização não encontrada.', 404)

    // Cliente só quando informado: precisa existir E ser da mesma organização.
    let cliente: { id: number; name: string } | null = null
    if (body.client_id !== undefined && body.client_id !== null && body.client_id !== '') {
      const clientId = Number(body.client_id)
      if (!Number.isInteger(clientId) || clientId <= 0) return fail('Cliente inválido.')
      const { data } = await admin
        .from('clients')
        .select('id, name, organization_id, environment')
        .eq('id', clientId)
        .eq('organization_id', ctx.organizationId)
        .eq('environment', ctx.environment)
        .maybeSingle()
      if (!data) return fail('Cliente não encontrado.', 404)
      cliente = { id: Number(data.id), name: String(data.name) }
    }

    // Rotinas migradas: comprovante de despesa e Acervo manual. Tenant
    // com a chave da rotina ligada grava SOMENTE na conta Google dele;
    // desligada, o legado só vale para as organizações do Al; outro
    // escritório falha fechado (409, nunca 503 — 503 faria o
    // storage-client cair para o Supabase). Documentos gerados e versões
    // do editor têm chaves próprias no servidor; Backup ainda não.
    let token: string
    let contaFingerprint: string | null = null
    let rootFolderId: string
    let segmentos: string[]
    let storageRoute: 'tenant' | 'legado' = 'legado'
    const escopoRotina = {
      environment: ctx.environment,
      organizationId: ctx.organizationId,
    }
    const rota = ehComprovanteDespesa
      ? comprovanteDespesaRoute(escopoRotina)
      : ehAcervoManual
        ? modulo === 'marketing'
          ? marketingAcervoRoute(escopoRotina)
          : acervoManualRoute(escopoRotina)
        : 'legado'
    const msgSemConexao = ehComprovanteDespesa
      ? MSG_COMPROVANTE_SEM_CONEXAO
      : MSG_ACERVO_MANUAL_SEM_CONEXAO
    if (rota === 'bloqueado') return fail(msgSemConexao, 409)
    storageRoute = rota
    if (
      (ehComprovanteDespesa || ehAcervoManual) &&
      typeof body.storage_route === 'string' && body.storage_route &&
      body.storage_route !== storageRoute
    ) {
      return fail(
        'A forma de gravar o arquivo mudou durante o envio. Tente de novo — nada foi gravado.',
        409
      )
    }
    if (rota === 'tenant') {
      const scope = scopeFromSessionContext(ctx)
      let status = await getGoogleConnectionStatus(scope)
      if (!status.connected) return fail(msgSemConexao, 409)
      if (!status.acervoFolderId) {
        status = await ensureDefaultGoogleFolders(scope, ctx.userId)
      }
      if (!status.acervoFolderId) return fail(msgSemConexao, 409)
      contaFingerprint = status.googleAccountEmail
      token = await getGoogleAccessToken(scope)
      rootFolderId = status.acervoFolderId
      // Padrão único do Acervo: nome exato da organização e ambiente
      // legível. Nada de pasta "test" nem de sufixo com id sem colisão
      // comprovada com outra organização na mesma conta.
      segmentos = tenantAcervoSegments({
        organizationName: typeof org.name === 'string' ? org.name : null,
        organizationId: ctx.organizationId,
        environment: ctx.environment,
        module: modulo,
        clientName: cliente?.name,
        clientId: cliente?.id,
      })
    } else {
      const config = driveConfigFromEnv()
      if (!config) return fail('Armazenamento no Drive não configurado.', 503)
      token = await getAccessToken(config)
      rootFolderId = config.rootFolderId
      segmentos = folderPath({
        organizationName: typeof org.name === 'string' ? org.name : null,
        organizationId: ctx.organizationId,
        environment: ctx.environment,
        module: modulo,
        clientName: cliente?.name,
        clientId: cliente?.id,
      })
    }

    // Modelo sem cliente cai em Modelos pela função central de caminhos
    // (fluxo antigo e versões do editor convergem na mesma pasta).

    if (action === 'upload_session') {
      const nome = sanitizeFileNameInput(typeof body.name === 'string' ? body.name : '')
      if (!nome) return fail('Nome do arquivo inválido.')
      const mime = typeof body.mime === 'string' ? body.mime.trim().toLowerCase() : ''
      if (!MIME_PERMITIDOS.has(mime)) return fail('Tipo de arquivo não permitido.')
      const size = lerTamanho(body.size)
      if (!size) return fail('Tamanho inválido (máximo 2 GB).')

      // Id gerado no servidor: o cliente não escolhe o registro nem o caminho.
      const fileId = randomUUID()
      const finalName = safeFileName(nome, fileId)
      const { folderId } = await ensureFolderPath(
        { clientEmail: '', privateKey: '', rootFolderId },
        segmentos,
        token,
        undefined,
        {
          // Na conta do escritório a raiz já é a pasta Acervo (organização
          // é o 1º segmento); na legada a raiz é InoveJuris e Acervo vem
          // antes da organização.
          organizationSegmentIndex: storageRoute === 'tenant' ? 0 : 1,
          organizationId: ctx.organizationId,
          // Marcador determinístico por escopo + cache de IDs conferido:
          // a mesma pasta nunca nasce duas vezes por busca de nome.
          markerSeed: `${storageRoute}:${ctx.environment}:${ctx.organizationId}`,
          folderCache: storageRoute === 'tenant'
            ? {
                get: async (pathKey: string) =>
                  (await getCachedGoogleFolder(escopoRotina, pathKey, contaFingerprint))
                    ?.folderId ?? null,
                put: async (pathKey: string, folderId: string, parentFolderId: string, folderName: string) => {
                  await putCachedGoogleFolder(escopoRotina, pathKey, {
                    folderId, parentFolderId, folderName,
                    accountFingerprint: contaFingerprint,
                  })
                },
              }
            : undefined,
        }
      )
      const uploadUrl = await createResumableSession(
        {
          folderId, name: finalName, mime, size,
          // Origin libera o PUT direto do navegador para a sessão do Drive.
          origin: request.headers.get('origin') || undefined,
        },
        token
      )
      return NextResponse.json({
        success: true,
        file_id: fileId,
        folder_id: folderId,
        final_name: finalName,
        upload_url: uploadUrl,
        storage_route: storageRoute,
      })
    }

    // complete: confere no Drive antes de indexar.
    const fileId = typeof body.file_id === 'string' && UUID_RE.test(body.file_id) ? body.file_id : ''
    if (!fileId) return fail('Registro inválido.')
    const driveFileId = typeof body.drive_file_id === 'string' ? body.drive_file_id.trim() : ''
    if (!driveFileId) return fail('Arquivo do Drive inválido.')
    const folderId = typeof body.folder_id === 'string' ? body.folder_id.trim() : ''
    if (!folderId) return fail('Pasta inválida.')
    const sha256 = typeof body.sha256 === 'string' ? body.sha256.trim().toLowerCase() : ''
    if (!/^[0-9a-f]{64}$/.test(sha256)) return fail('Identificador de integridade inválido.')

    const meta = await getFileMetadata(driveFileId, token)
    if (!meta || meta.trashed) return fail('O arquivo não está disponível no Drive.', 404)
    if (!Array.isArray(meta.parents) || !meta.parents.includes(folderId)) {
      return fail('O arquivo não está na pasta esperada.', 409)
    }
    const sizeReal = Number(meta.size)
    const sizeDeclarado = lerTamanho(body.size)
    if (!sizeDeclarado || sizeReal !== sizeDeclarado) return fail('Tamanho divergente do enviado.', 409)

    const { data: repetido } = await admin
      .from('files')
      .select('id')
      .eq('drive_file_id', driveFileId)
      .maybeSingle()
    if (repetido) return fail('Este arquivo já foi indexado.', 409)

    const { error: insErr } = await admin.from('files').insert({
      id: fileId,
      organization_id: ctx.organizationId,
      environment: ctx.environment,
      module: modulo,
      // Marcador da origem: arquivo gravado na conta do escritório
      // continua baixável mesmo se a chave voltar ao legado depois.
      // Marcador nunca vem do navegador (evita forjar origem tenant).
      document_type: ehComprovanteDespesa
        ? (storageRoute === 'tenant'
          ? COMPROVANTE_DESPESA_DOC_TYPE_TENANT
          : COMPROVANTE_DESPESA_DOC_TYPE_LEGADO)
        : ehAcervoManual
          ? acervoManualDocType(body.document_type, storageRoute)
          : null,
      client_id: cliente?.id ?? null,
      name: sanitizeFileNameInput(typeof body.name === 'string' ? body.name : '') || String(meta.name || 'arquivo'),
      mime: String(meta.mimeType || body.mime || 'application/octet-stream'),
      size: sizeReal,
      sha256,
      drive_file_id: driveFileId,
      drive_folder_id: folderId,
      uploaded_by: ctx.userId,
    })
    if (insErr) return fail('Não foi possível indexar o arquivo.', 500)

    return NextResponse.json({ success: true, id: fileId, md5: meta.md5Checksum ?? null })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof GoogleConnectionError) {
      return fail(error.message, error.status)
    }
    console.error('[files/post]', error instanceof Error ? error.message : 'erro')
    // Erro de pasta/Drive já vem em linguagem de usuário e sem segredo:
    // mostrar a causa em vez do genérico "Falha ao processar o arquivo".
    if (
      error instanceof Error &&
      /^(Acervo|Drive):/.test(error.message)
    ) {
      return fail(error.message, 502)
    }
    return fail('Falha ao processar o arquivo.', 500)
  }
}
