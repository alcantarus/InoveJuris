/**
 * Resolução única de destino/token do Acervo para rotinas migradas que
 * gravam pelo servidor (documento gerado e versão de modelo).
 *
 * A chave da rotina decide ANTES do upload:
 * - tenant: somente a conta Google do escritório (environment +
 *   organization_id exatos), árvore nova abaixo da pasta Acervo dele;
 * - legado: somente organizações do Al, na conta/raiz legadas e na mesma
 *   árvore legível abaixo de InoveJuris/Acervo;
 * - bloqueado: falha fechada, sem fallback para a conta do Al nem para
 *   outro escritório.
 *
 * Leitura/download não usa a chave atual: segue o marcador gravado em
 * files.document_type. Assim, desligar a chave depois não prende arquivo
 * já gravado na conta do escritório, e arquivo legado de Documentos nunca
 * é lido por outro escritório.
 */
import {
  ensureDefaultGoogleFolders,
  getGoogleAccessToken,
  getGoogleConnectionStatus,
  GoogleConnectionError,
  type GoogleConnectionPublic,
  type GoogleTenantScope,
} from './connection'
import {
  isGoogleTenantFileMarker,
  LEGADO_GOOGLE_ORGS,
  type GoogleRoutineEnvironment,
  type GoogleRoutineRoute,
} from './routine-switch'
import {
  driveConfigFromEnv,
  getAccessToken,
  type DriveConfig,
  type FolderIdCache,
} from '@/lib/files/drive'
import {
  getCachedGoogleFolder,
  putCachedGoogleFolder,
} from './folder-cache'
import { folderPath, tenantAcervoSegments } from '@/lib/files/path'

export interface GoogleAcervoDriveDeps {
  getStatus?: (scope: GoogleTenantScope) => Promise<GoogleConnectionPublic>
  ensureFolders?: (
    scope: GoogleTenantScope,
    actorId: number
  ) => Promise<GoogleConnectionPublic>
  getTenantToken?: (scope: GoogleTenantScope) => Promise<string>
  driveConfig?: () => DriveConfig | null
  getLegacyToken?: (config: DriveConfig) => Promise<string>
}

export interface ResolvedGoogleAcervoDrive {
  route: 'tenant' | 'legado'
  /** Semente do marcador determinístico de pasta (escopo exato). */
  markerSeed: string
  /** Cache de IDs de pasta; só na rota tenant (legado não polui o cache). */
  folderCache?: FolderIdCache
  token: string
  rootFolderId: string
  segments: string[]
  organizationSegmentIndex: number
}

function assertScope(input: {
  environment: string
  organizationId: string
}): GoogleTenantScope {
  if (input.environment !== 'production' && input.environment !== 'test') {
    throw new GoogleConnectionError(
      'Ambiente inválido para gravar no Acervo do escritório.',
      'invalid_scope',
      409
    )
  }
  if (!input.organizationId) {
    throw new GoogleConnectionError(
      'Organização não identificada para gravar no Acervo.',
      'invalid_scope',
      409
    )
  }
  return {
    environment: input.environment,
    organizationId: input.organizationId,
  }
}

export async function resolveGoogleAcervoDrive(
  input: {
    route: GoogleRoutineRoute
    environment: string
    organizationId: string
    organizationName?: string | null
    module: string
    clientName?: string
    clientId?: number | string
    actorId: number
    blockedMessage: string
  },
  deps: GoogleAcervoDriveDeps = {}
): Promise<ResolvedGoogleAcervoDrive> {
  const scope = assertScope(input)
  if (input.route === 'bloqueado') {
    throw new GoogleConnectionError(input.blockedMessage, 'not_connected', 409)
  }

  const pathParts = {
    organizationName: input.organizationName,
    organizationId: scope.organizationId,
    environment: scope.environment,
    module: input.module,
    clientName: input.clientName,
    clientId: input.clientId,
  }

  if (input.route === 'tenant') {
    const getStatus = deps.getStatus ?? getGoogleConnectionStatus
    const ensureFolders = deps.ensureFolders ?? ensureDefaultGoogleFolders
    const getTenantToken = deps.getTenantToken ?? getGoogleAccessToken
    let status = await getStatus(scope)
    if (!status.connected) {
      throw new GoogleConnectionError(input.blockedMessage, 'not_connected', 409)
    }
    if (!status.acervoFolderId) {
      status = await ensureFolders(scope, input.actorId)
    }
    if (!status.acervoFolderId) {
      throw new GoogleConnectionError(input.blockedMessage, 'not_connected', 409)
    }
    const fingerprint = status.googleAccountEmail
    return {
      route: 'tenant',
      markerSeed: `tenant:${scope.environment}:${scope.organizationId}`,
      folderCache: {
        get: async (pathKey) =>
          (await getCachedGoogleFolder(scope, pathKey, fingerprint))?.folderId ?? null,
        put: async (pathKey, folderId, parentFolderId, folderName) => {
          await putCachedGoogleFolder(scope, pathKey, {
            folderId, parentFolderId, folderName,
            accountFingerprint: fingerprint,
          })
        },
      },
      token: await getTenantToken(scope),
      rootFolderId: status.acervoFolderId,
      segments: tenantAcervoSegments(pathParts),
      organizationSegmentIndex: 0,
    }
  }

  const config = (deps.driveConfig ?? driveConfigFromEnv)()
  if (!config) {
    throw new GoogleConnectionError(
      'Acervo do Google Drive não configurado.',
      'acervo_not_configured',
      503
    )
  }
  return {
    route: 'legado',
    markerSeed: `legado:${scope.environment}:${scope.organizationId}`,
    token: await (deps.getLegacyToken ?? getAccessToken)(config),
    rootFolderId: config.rootFolderId,
    segments: folderPath(pathParts),
    organizationSegmentIndex: 1,
  }
}

export interface IndexedGoogleFileScope {
  organization_id: string
  environment: string
  module?: string | null
  document_type?: string | null
  client_id?: number | string | null
}

/**
 * Token para ler/baixar/excluir um arquivo já indexado. Marcador tenant
 * manda na conta do escritório; qualquer arquivo de Documentos sem esse
 * marcador nasceu no legado (gerado/modelo/manual antigo) e só pode ser
 * lido nas organizações do Al.
 */
export async function googleTokenForIndexedFile(
  row: IndexedGoogleFileScope,
  blockedMessage: string,
  deps: GoogleAcervoDriveDeps = {}
): Promise<string> {
  const scope = assertScope({
    environment: row.environment,
    organizationId: row.organization_id,
  })
  if (isGoogleTenantFileMarker(row.document_type)) {
    return (deps.getTenantToken ?? getGoogleAccessToken)(scope)
  }
  const legadoDoAl =
    LEGADO_GOOGLE_ORGS[scope.environment as GoogleRoutineEnvironment] ===
    scope.organizationId
  if (!legadoDoAl) {
    throw new GoogleConnectionError(blockedMessage, 'not_connected', 409)
  }
  const config = (deps.driveConfig ?? driveConfigFromEnv)()
  if (!config) {
    throw new GoogleConnectionError(
      'Armazenamento no Drive não configurado.',
      'acervo_not_configured',
      503
    )
  }
  return (deps.getLegacyToken ?? getAccessToken)(config)
}
