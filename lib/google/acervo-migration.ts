/**
 * Migração segura do Acervo legado para a conexão Google do escritório.
 *
 * Por que copiar bytes em vez de mover: a conexão tenant usa o escopo
 * `drive.file` — a visibilidade é por arquivo CRIADO pelo app naquela
 * autorização. Pasta/arquivo legado criado por outro cliente OAuth é
 * invisível ao token tenant, e mover o arquivo legado para uma pasta nova
 * NÃO o torna visível. A única migração que funciona é: baixar os bytes
 * com o token legado, subir com o token tenant para a pasta canônica,
 * verificar a cópia e SÓ ENTÃO apontar o índice `files` para ela.
 *
 * Regras sem exceção:
 * - só as organizações legadas do Al (LEGADO_GOOGLE_ORGS, por ambiente
 *   explícito production/test); outro escopo falha fechado, antes de
 *   qualquer leitura;
 * - candidato é arquivo ativo do índice com marcador legado conhecido ou
 *   sem marcador (document_type null) nos módulos do Acervo — marcador
 *   tenant nunca reentra (idempotente);
 * - dry-run é o padrão e não baixa nem grava nada: só conta e classifica;
 * - execução em lote limitado; falha num arquivo não derruba o lote;
 * - o índice só muda depois da cópia verificada (tamanho, pasta e, quando
 *   o índice tem, sha256 dos bytes baixados); cópia que não verifica ou
 *   cujo índice não atualiza vai para a lixeira tenant (best-effort) para
 *   não acumular órfã invisível ao índice;
 * - o original legado só vai para a lixeira com `trashOriginals`
 *   explícito, depois do índice atualizado; falha na lixeira não desfaz
 *   a migração, só vira aviso;
 * - relatório por arquivo leva só id + motivo (código fechado), nunca
 *   nome de cliente nem nome de arquivo.
 */
import { createHash } from 'node:crypto'
import {
  ensureDefaultGoogleFolders,
  getGoogleAccessToken,
  getGoogleConnectionStatus,
  GoogleConnectionError,
  type GoogleConnectionPublic,
  type GoogleTenantScope,
} from './connection'
import {
  acervoManualDocType,
  acervoManualRoute,
  ACERVO_MANUAL_DOC_TYPE_LEGADO,
  ACERVO_MANUAL_DOC_TYPE_TENANT,
  comprovanteDespesaRoute,
  COMPROVANTE_DESPESA_DOC_TYPE_LEGADO,
  COMPROVANTE_DESPESA_DOC_TYPE_TENANT,
  documentosGeradosRoute,
  DOCUMENTO_GERADO_DOC_TYPE_LEGADO,
  DOCUMENTO_GERADO_DOC_TYPE_TENANT,
  isGoogleTenantFileMarker,
  isLegacyGoogleRoutineFile,
  LEGADO_GOOGLE_ORGS,
  modelosVersoesRoute,
  MODELO_DOC_TYPE_LEGADO,
  MODELO_DOC_TYPE_TENANT,
  MODELO_VERSAO_DOC_TYPE_LEGADO,
  MODELO_VERSAO_DOC_TYPE_TENANT,
  type GoogleRoutineEnvironment,
  type GoogleRoutineRoute,
} from './routine-switch'
import {
  downloadFromDrive,
  DRIVE_FOLDER_MIME_TYPE,
  driveConfigFromEnv,
  ensureFolderPath,
  folderNameKey,
  folderPathMarker,
  FOLDER_MARKER_PROPERTY,
  getAccessToken,
  getFileMetadata,
  listDriveChildren,
  ORGANIZATION_FOLDER_PROPERTY,
  renameDriveFile,
  trashOnDrive,
  uploadToDrive,
  type DriveChild,
  type DriveConfig,
} from '@/lib/files/drive'
import {
  environmentFolder,
  organizationFolder,
  STORAGE_FOLDER,
  tenantAcervoSegments,
} from '@/lib/files/path'
import { getCachedGoogleFolder, putCachedGoogleFolder } from './folder-cache'

/** Teto por arquivo: os bytes passam pela memória do servidor. */
export const ACERVO_MIGRATION_MAX_BYTES = 50 * 1024 * 1024
/** Teto do lote por chamada; repetir a chamada continua de onde parou. */
export const ACERVO_MIGRATION_MAX_LIMIT = 20

const MODULOS_SEM_MARCADOR = new Set([
  'clientes',
  'documentos',
  'contratos',
  'marketing',
])

const MARCADOR_TENANT: Record<string, string> = {
  [COMPROVANTE_DESPESA_DOC_TYPE_LEGADO]: COMPROVANTE_DESPESA_DOC_TYPE_TENANT,
  [ACERVO_MANUAL_DOC_TYPE_LEGADO]: ACERVO_MANUAL_DOC_TYPE_TENANT,
  [MODELO_DOC_TYPE_LEGADO]: MODELO_DOC_TYPE_TENANT,
  [DOCUMENTO_GERADO_DOC_TYPE_LEGADO]: DOCUMENTO_GERADO_DOC_TYPE_TENANT,
  [MODELO_VERSAO_DOC_TYPE_LEGADO]: MODELO_VERSAO_DOC_TYPE_TENANT,
}

export interface AcervoMigrationInput {
  environment: string
  organizationId: string
  /** Quem executa (auditoria das pastas padrão); exigido só se faltar pasta. */
  actorId?: number
  /** Padrão TRUE: só conta e classifica. Execução exige `false` explícito. */
  dryRun?: boolean
  /** Arquivos migráveis por lote; preso entre 1 e ACERVO_MIGRATION_MAX_LIMIT. */
  limit?: number
  /** Padrão false: original legado fica onde está. */
  trashOriginals?: boolean
  /**
   * Finalização definitiva da pasta de ambiente: depois da migração
   * zerada, renomeia a pasta legada Produção/Homologação para nome de
   * arquivo claro, para o Drive mostrar exatamente a pasta tenant —
   * nunca "Produção (1)" por duplicada legada invisível ao drive.file.
   */
  finalizeEnvironmentFolder?: boolean
  /** Exigido na execução da finalização (dryRun false). */
  confirmFinalize?: boolean
  /**
   * Confirma arquivar (preservando, sem apagar) os arquivos restantes
   * sem índice dentro da pasta legada renomeada.
   */
  confirmArchiveRemaining?: boolean
}

/** Motivos fechados da finalização; nunca texto livre nem nome de arquivo. */
export type AcervoFinalizacaoMotivo =
  | 'confirmacao_finalizacao_ausente'
  | 'migracao_restante'
  | 'migracao_incompleta'
  | 'rotinas_nao_tenant'
  | 'legado_nao_configurado'
  | 'sem_conexao_tenant'
  | 'pasta_acervo_tenant_ausente'
  | 'pasta_canonica_ausente'
  | 'pasta_canonica_nome_variante'
  | 'pasta_canonica_marcador_divergente'
  | 'arquivo_tenant_na_pasta_legada'
  | 'candidato_legado_na_pasta_legada'
  | 'arquivos_restantes_sem_confirmacao'
  | 'inventario_incompleto'
  | 'falha_inspecao_drive'
  | 'falha_garantir_pasta_canonica'
  | 'renomeacao_falhou'
  | 'verificacao_final_falhou'

export interface AcervoFinalizacao {
  estado: 'preview' | 'pendente' | 'bloqueada' | 'concluida'
  /** Nome exato esperado da pasta de ambiente: Produção ou Homologação. */
  ambientePasta: string
  pastaCanonicaNome: string | null
  pastaCanonicaExiste: boolean
  /** Pastas legadas de ambiente encontradas (excluída a canônica tenant). */
  pastasLegadas: number
  pastasLegadasRenomeadas: number
  /** Arquivos (não pastas) dentro das pastas legadas, recursivo. */
  arquivosLegadosRestantes: number
  arquivosSemIndice: number
  arquivosTenantNaLegada: number
  /** Acervo manual/comprovante/documentos gerados/modelos versões em tenant. */
  rotinasTenant: boolean
  motivo: AcervoFinalizacaoMotivo | null
  /** Nome de arquivo legado aplicado (ou planejado, no preview). */
  nomeArquivoLegado: string | null
}

export interface AcervoMigrationItemReport {
  id: string
  motivo: string
}

export interface AcervoMigrationResult {
  dryRun: boolean
  environment: GoogleRoutineEnvironment
  organizationId: string
  limit: number
  /** Candidatos no escopo (legado conhecido ou sem marcador no Acervo). */
  totalCandidatos: number
  /** Já na conexão tenant: fora da migração, para sempre. */
  ignoradosTenant: number
  migraveis: number
  /** Migráveis além do lote desta chamada (no dry-run, todos). */
  restantes: number
  migrados: number
  pulados: AcervoMigrationItemReport[]
  falhas: AcervoMigrationItemReport[]
  avisos: AcervoMigrationItemReport[]
  /** Presente só quando finalizeEnvironmentFolder foi pedido. */
  finalizacao?: AcervoFinalizacao
}

/** Rotas das quatro rotinas do Acervo no escopo (chaves do servidor). */
export interface AcervoRoutineRoutes {
  acervoManual: GoogleRoutineRoute
  comprovanteDespesa: GoogleRoutineRoute
  documentosGerados: GoogleRoutineRoute
  modelosVersoes: GoogleRoutineRoute
}

type DriveMetadata = Awaited<ReturnType<typeof getFileMetadata>>

export interface AcervoMigrationDeps {
  /** Cliente Supabase service_role (injetável para teste). */
  client?: any
  getStatus?: (scope: GoogleTenantScope) => Promise<GoogleConnectionPublic>
  ensureFolders?: (
    scope: GoogleTenantScope,
    actorId: number
  ) => Promise<GoogleConnectionPublic>
  getTenantToken?: (scope: GoogleTenantScope) => Promise<string>
  driveConfig?: () => DriveConfig | null
  getLegacyToken?: (config: DriveConfig) => Promise<string>
  ensureFolderPath?: typeof ensureFolderPath
  downloadFromDrive?: (
    fileId: string,
    token: string
  ) => Promise<{ arrayBuffer: () => Promise<ArrayBuffer> }>
  uploadToDrive?: typeof uploadToDrive
  getFileMetadata?: (fileId: string, token: string) => Promise<DriveMetadata>
  trashOnDrive?: (fileId: string, token: string) => Promise<void>
  /** Finalização: filhos diretos de uma pasta (paginado na lib real). */
  listDriveChildren?: (parentId: string, token: string) => Promise<DriveChild[]>
  /** Finalização: renomeia e devolve os metadados conferidos. */
  renameDriveFile?: (
    fileId: string,
    name: string,
    token: string
  ) => Promise<DriveChild>
  /** Finalização: variáveis das chaves de rotina (padrão process.env). */
  env?: Record<string, string | undefined>
  /** Finalização: rotas das rotinas já resolvidas (teste). */
  routineRoutes?: (scope: GoogleTenantScope) => AcervoRoutineRoutes
  /** Finalização: relógio do nome de arquivo legado (teste). */
  now?: () => Date
  /** Finalização: leitura do cache de IDs de pasta tenant. */
  getCachedFolder?: (
    scope: GoogleTenantScope,
    pathKey: string,
    accountFingerprint: string | null
  ) => Promise<{ folderId: string } | null>
  /** Finalização: escrita do cache de IDs de pasta tenant. */
  putCachedFolder?: (
    scope: GoogleTenantScope,
    pathKey: string,
    input: {
      folderId: string
      parentFolderId: string | null
      folderName: string | null
      accountFingerprint: string | null
    }
  ) => Promise<unknown>
}

interface FileRow {
  id: string
  organization_id: string
  environment: string
  module: string | null
  document_type: string | null
  client_id: number | string | null
  name: string | null
  mime: string | null
  size: number | string | null
  sha256: string | null
  drive_file_id: string | null
  drive_folder_id: string | null
  status: string
}

interface Candidato {
  row: FileRow
  clientName?: string
  clientId?: number
}

async function resolveClient(deps: AcervoMigrationDeps): Promise<any> {
  if (deps.client) return deps.client
  const mod = await import('../supabase-service')
  return mod.createServiceRoleClient()
}

function assertEscopoLegado(input: AcervoMigrationInput): GoogleTenantScope {
  if (input.environment !== 'production' && input.environment !== 'test') {
    throw new GoogleConnectionError(
      'Ambiente inválido para migrar o Acervo: informe produção ou homologação.',
      'invalid_environment',
      400
    )
  }
  const organizationId = String(input.organizationId ?? '').trim()
  if (LEGADO_GOOGLE_ORGS[input.environment] !== organizationId) {
    // Fechado antes de ler qualquer coisa: o legado é só do Al, e a
    // migração nunca lê nem grava no escopo de outro escritório.
    throw new GoogleConnectionError(
      'A migração do Acervo legado vale só para as organizações do Al, ' +
        'no ambiente exato. Nada foi lido nem gravado.',
      'acervo_migration_not_allowed',
      403
    )
  }
  return { environment: input.environment, organizationId }
}

function ehCandidato(row: FileRow): boolean {
  if (isGoogleTenantFileMarker(row.document_type)) return false
  if (isLegacyGoogleRoutineFile(row.document_type)) return true
  return (
    (row.document_type === null || row.document_type === undefined) &&
    MODULOS_SEM_MARCADOR.has(String(row.module ?? ''))
  )
}

/**
 * Módulo que exige cliente identificado para ter pasta canônica.
 * Marketing e modelo (documentos sem cliente) ficam no nível do
 * ambiente; documento gerado sem cliente não é modelo — não inventa
 * pasta, pula para revisão manual.
 */
function exigeCliente(row: FileRow): boolean {
  const modulo = String(row.module ?? '')
  if (modulo === 'clientes' || modulo === 'contratos') return true
  if (modulo === 'documentos') {
    return row.document_type === DOCUMENTO_GERADO_DOC_TYPE_LEGADO
  }
  return false
}

/** Marcador tenant que o índice recebe depois da cópia verificada. */
export function marcadorTenantAposMigracao(row: {
  document_type: string | null
  module: string | null
  client_id: number | string | null
}): string {
  const conhecido = row.document_type
    ? MARCADOR_TENANT[row.document_type]
    : undefined
  if (conhecido) return conhecido
  // Sem marcador: documentos sem cliente é modelo do fluxo antigo
  // (pasta Modelos); o resto é upload manual do Acervo.
  if (String(row.module ?? '') === 'documentos' && !row.client_id) {
    return acervoManualDocType(MODELO_DOC_TYPE_LEGADO, 'tenant')
  }
  return acervoManualDocType(null, 'tenant')
}

function tamanhoDoIndice(row: FileRow): number | null {
  const n = Number(row.size)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** Classificação do dry-run, reusada na execução: motivo ou null. */
function motivoParaPular(c: Candidato): string | null {
  const { row } = c
  if (!MODULOS_SEM_MARCADOR.has(String(row.module ?? ''))) {
    return 'modulo_sem_destino'
  }
  if (!String(row.drive_file_id ?? '').trim()) return 'sem_drive_file_id'
  const size = tamanhoDoIndice(row)
  if (size !== null && size > ACERVO_MIGRATION_MAX_BYTES) {
    return 'tamanho_acima_do_limite'
  }
  if (exigeCliente(row) && !c.clientName) return 'sem_cliente_identificado'
  // client_id apontando para fora do escopo (ou cliente apagado): não
  // grava na pasta de outro cliente nem inventa pasta sem nome.
  if (row.client_id && !c.clientName && String(row.module ?? '') !== 'marketing') {
    return 'sem_cliente_identificado'
  }
  return null
}

async function lerCandidatos(
  client: any,
  scope: GoogleTenantScope
): Promise<{ candidatos: FileRow[]; ignoradosTenant: number }> {
  const candidatos: FileRow[] = []
  let ignoradosTenant = 0
  const pagina = 1000
  for (let from = 0; ; from += pagina) {
    const { data, error } = await client
      .from('files')
      .select(
        'id, organization_id, environment, module, document_type, client_id, ' +
          'name, mime, size, sha256, drive_file_id, drive_folder_id, status'
      )
      .eq('organization_id', scope.organizationId)
      .eq('environment', scope.environment)
      .eq('status', 'active')
      .order('created_at', { ascending: true })
      .range(from, from + pagina - 1)
    if (error) {
      throw new GoogleConnectionError(
        'Falha ao ler o índice de arquivos do Acervo.',
        'db_error',
        500
      )
    }
    const rows = (Array.isArray(data) ? data : []) as FileRow[]
    for (const row of rows) {
      // Escopo conferido linha a linha, mesmo com o filtro na consulta.
      if (
        row.organization_id !== scope.organizationId ||
        row.environment !== scope.environment ||
        row.status !== 'active'
      ) {
        continue
      }
      if (isGoogleTenantFileMarker(row.document_type)) {
        ignoradosTenant += 1
      } else if (ehCandidato(row)) {
        candidatos.push(row)
      }
    }
    if (rows.length < pagina) break
  }
  return { candidatos, ignoradosTenant }
}

async function lerOrganizacaoEClientes(
  client: any,
  scope: GoogleTenantScope,
  rows: FileRow[]
): Promise<{ organizationName: string; clientes: Map<number, string> }> {
  const { data: org, error: orgError } = await client
    .from('organizations')
    .select('id, name')
    .eq('id', scope.organizationId)
    .maybeSingle()
  if (orgError || !org || String(org.id) !== scope.organizationId) {
    throw new GoogleConnectionError(
      'Organização não encontrada para migrar o Acervo. Nada foi gravado.',
      'organization_not_found',
      404
    )
  }

  const ids = Array.from(
    new Set(
      rows
        .map((row) => Number(row.client_id))
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  )
  const clientes = new Map<number, string>()
  if (ids.length) {
    const { data, error } = await client
      .from('clients')
      .select('id, name, organization_id, environment')
      .in('id', ids)
      .eq('organization_id', scope.organizationId)
      .eq('environment', scope.environment)
    if (error) {
      throw new GoogleConnectionError(
        'Falha ao conferir os clientes do Acervo.',
        'db_error',
        500
      )
    }
    for (const cliente of Array.isArray(data) ? data : []) {
      // Só entra cliente do escopo exato; o resto vira "sem cliente".
      if (
        cliente.organization_id === scope.organizationId &&
        cliente.environment === scope.environment &&
        String(cliente.name ?? '').trim()
      ) {
        clientes.set(Number(cliente.id), String(cliente.name))
      }
    }
  }
  return { organizationName: String(org.name ?? ''), clientes }
}

class FalhaMigracao extends Error {
  motivo: string
  constructor(motivo: string) {
    super(motivo)
    this.motivo = motivo
  }
}

async function executarMigracaoAcervo(
  input: AcervoMigrationInput,
  deps: AcervoMigrationDeps = {}
): Promise<AcervoMigrationResult> {
  const scope = assertEscopoLegado(input)
  const dryRun = input.dryRun !== false
  const limitBruto = Number(input.limit)
  const limit = Number.isFinite(limitBruto)
    ? Math.min(Math.max(Math.trunc(limitBruto), 1), ACERVO_MIGRATION_MAX_LIMIT)
    : ACERVO_MIGRATION_MAX_LIMIT
  const trashOriginals = !dryRun && input.trashOriginals === true

  const client = await resolveClient(deps)
  const { candidatos: rows, ignoradosTenant } = await lerCandidatos(client, scope)
  const { organizationName, clientes } = await lerOrganizacaoEClientes(
    client,
    scope,
    rows
  )

  const pulados: AcervoMigrationItemReport[] = []
  const migraveis: Candidato[] = []
  for (const row of rows) {
    const clientId = Number(row.client_id)
    const candidato: Candidato = {
      row,
      clientId:
        Number.isInteger(clientId) && clientId > 0 ? clientId : undefined,
      clientName:
        Number.isInteger(clientId) && clientId > 0
          ? clientes.get(clientId)
          : undefined,
    }
    const motivo = motivoParaPular(candidato)
    if (motivo) pulados.push({ id: String(row.id), motivo })
    else migraveis.push(candidato)
  }

  const resultado: AcervoMigrationResult = {
    dryRun,
    environment: scope.environment,
    organizationId: scope.organizationId,
    limit,
    totalCandidatos: rows.length,
    ignoradosTenant,
    migraveis: migraveis.length,
    restantes: migraveis.length,
    migrados: 0,
    pulados,
    falhas: [],
    avisos: [],
  }
  if (dryRun || migraveis.length === 0) return resultado

  // Execução: legado configurado e conexão tenant de pé ANTES de baixar
  // qualquer byte ou criar pasta — sem um dos dois, nada acontece.
  const configLegado = (deps.driveConfig ?? driveConfigFromEnv)()
  if (!configLegado) {
    throw new GoogleConnectionError(
      'Acervo legado do Google Drive não configurado. Nada foi migrado.',
      'acervo_not_configured',
      503
    )
  }
  const getStatus = deps.getStatus ?? getGoogleConnectionStatus
  let status = await getStatus(scope)
  if (!status.connected) {
    throw new GoogleConnectionError(
      'A conta Google deste escritório ainda não está conectada. ' +
        'Conecte em Configurações › Integrações › Google e tente de novo — ' +
        'nada foi migrado.',
      'not_connected',
      409
    )
  }
  if (!status.acervoFolderId) {
    if (!input.actorId) {
      throw new GoogleConnectionError(
        'Falta definir a pasta Acervo da conta do escritório. ' +
          'Defina em Configurações › Integrações › Google e tente de novo.',
        'not_connected',
        409
      )
    }
    status = await (deps.ensureFolders ?? ensureDefaultGoogleFolders)(
      scope,
      input.actorId
    )
  }
  const acervoFolderId = status.acervoFolderId
  if (!acervoFolderId) {
    throw new GoogleConnectionError(
      'A pasta Acervo da conta do escritório não está definida. Nada foi migrado.',
      'not_connected',
      409
    )
  }

  const tokenLegado = await (deps.getLegacyToken ?? getAccessToken)(configLegado)
  const tokenTenant = await (deps.getTenantToken ?? getGoogleAccessToken)(scope)
  const ensurePath = deps.ensureFolderPath ?? ensureFolderPath
  const download = deps.downloadFromDrive ?? downloadFromDrive
  const upload = deps.uploadToDrive ?? uploadToDrive
  const metadata = deps.getFileMetadata ?? getFileMetadata
  const trash = deps.trashOnDrive ?? trashOnDrive

  const lote = migraveis.slice(0, limit)
  resultado.restantes = migraveis.length - lote.length

  for (const candidato of lote) {
    const { row } = candidato
    const driveFileIdLegado = String(row.drive_file_id)
    let etapa = 'pasta'
    let copiaId: string | null = null
    try {
      const segmentos = tenantAcervoSegments({
        organizationName,
        organizationId: scope.organizationId,
        environment: scope.environment,
        module: String(row.module ?? ''),
        clientName: candidato.clientName,
        clientId: candidato.clientName ? candidato.clientId : undefined,
      })
      const { folderId } = await ensurePath(
        { clientEmail: '', privateKey: '', rootFolderId: acervoFolderId },
        segmentos,
        tokenTenant,
        undefined,
        {
          organizationSegmentIndex: 0,
          organizationId: scope.organizationId,
          // Mesma árvore canônica dos uploads: marcador por escopo +
          // cache de IDs conferido, nunca uma pasta paralela.
          markerSeed: `tenant:${scope.environment}:${scope.organizationId}`,
          folderCache: {
            get: async (pathKey) =>
              (await getCachedGoogleFolder(scope, pathKey, status.googleAccountEmail))
                ?.folderId ?? null,
            put: async (pathKey, folderId, parentFolderId, folderName) => {
              await putCachedGoogleFolder(scope, pathKey, {
                folderId, parentFolderId, folderName,
                accountFingerprint: status.googleAccountEmail,
              })
            },
          },
        }
      )

      etapa = 'leitura_original'
      const metaLegado = await metadata(driveFileIdLegado, tokenLegado)
      if (!metaLegado || metaLegado.trashed) {
        throw new FalhaMigracao('original_indisponivel')
      }
      const nome = String(metaLegado.name || row.name || '').trim()
      if (!nome) throw new FalhaMigracao('sem_nome')
      const mime = String(
        metaLegado.mimeType || row.mime || 'application/octet-stream'
      )

      etapa = 'download'
      const resposta = await download(driveFileIdLegado, tokenLegado)
      const buffer = Buffer.from(await resposta.arrayBuffer())
      if (buffer.length > ACERVO_MIGRATION_MAX_BYTES) {
        throw new FalhaMigracao('tamanho_acima_do_limite')
      }
      const sizeIndice = tamanhoDoIndice(row)
      if (sizeIndice !== null && sizeIndice !== buffer.length) {
        throw new FalhaMigracao('tamanho_divergente')
      }
      const shaEsperado = String(row.sha256 ?? '').trim().toLowerCase()
      if (/^[0-9a-f]{64}$/.test(shaEsperado)) {
        const shaReal = createHash('sha256').update(buffer).digest('hex')
        if (shaReal !== shaEsperado) throw new FalhaMigracao('sha256_divergente')
      }

      etapa = 'upload'
      const copia = await upload(
        { folderId, name: nome, mime, buffer },
        tokenTenant
      )
      if (!copia?.id) throw new FalhaMigracao('copia_nao_verificada')
      copiaId = String(copia.id)

      etapa = 'verificacao'
      const metaNovo = await metadata(copiaId, tokenTenant)
      const sizeNovo = Number(metaNovo?.size)
      if (
        !metaNovo ||
        metaNovo.trashed ||
        !Number.isFinite(sizeNovo) ||
        sizeNovo !== buffer.length ||
        !Array.isArray(metaNovo.parents) ||
        !metaNovo.parents.includes(folderId)
      ) {
        throw new FalhaMigracao('copia_nao_verificada')
      }

      // Só agora, com a cópia verificada na conta tenant, o índice muda.
      // O filtro pelo drive_file_id antigo é a trava de idempotência:
      // se outra rodada já migrou, esta não sobrescreve nada.
      etapa = 'indice'
      const { data: atualizados, error: updateError } = await client
        .from('files')
        .update({
          drive_file_id: copiaId,
          drive_folder_id: folderId,
          document_type: marcadorTenantAposMigracao(row),
        })
        .eq('id', row.id)
        .eq('organization_id', scope.organizationId)
        .eq('environment', scope.environment)
        .eq('status', 'active')
        .eq('drive_file_id', driveFileIdLegado)
        .select('id')
      if (updateError || !Array.isArray(atualizados) || atualizados.length !== 1) {
        throw new FalhaMigracao('indice_nao_atualizado')
      }

      resultado.migrados += 1
      copiaId = null // cópia é o arquivo oficial agora; nunca vai p/ lixeira

      if (trashOriginals) {
        try {
          await trash(driveFileIdLegado, tokenLegado)
        } catch {
          resultado.avisos.push({
            id: String(row.id),
            motivo: 'original_nao_foi_para_lixeira',
          })
        }
      }
    } catch (error) {
      // Cópia que não virou oficial sai da frente (best-effort): o índice
      // continua apontando para o original legado, intacto.
      if (copiaId) await trash(copiaId, tokenTenant).catch(() => undefined)
      resultado.falhas.push({
        id: String(row.id),
        motivo:
          error instanceof FalhaMigracao ? error.motivo : `falha_${etapa}`,
      })
    }
  }

  return resultado
}

/**
 * Finalização definitiva da pasta de ambiente (Produção/Homologação).
 *
 * O problema: a pasta legada de ambiente foi criada pelo cliente OAuth
 * antigo e é invisível ao token tenant (drive.file). A pasta tenant tem
 * o nome exato no Drive, mas o desktop mostra "Produção (1)" porque a
 * legada homônima continua lá. Migrar os arquivos não basta: é preciso
 * renomear a pasta legada para um nome de arquivo claro, preservando o
 * que restar dentro dela — nunca apagar.
 *
 * Só renomeia quando TODAS as travas passam, nesta ordem:
 * 1. escopo exato do Al (assertEscopoLegado, antes de qualquer leitura);
 * 2. confirmação explícita da finalização na execução;
 * 3. migração zerada numa conferência fresca (candidatos/migráveis/
 *    restantes/pulados/falhas = 0) — lote com restante volta pendente
 *    e a tela repete a chamada;
 * 4. as quatro rotinas do Acervo (manual, comprovante, documentos
 *    gerados, modelos/versões) já gravando na conexão tenant, para
 *    nada novo nascer na pasta legada depois do arquivamento;
 * 5. inventário recursivo das pastas legadas de ambiente: arquivo com
 *    marcador tenant ou candidato legado ativo dentro bloqueia;
 *    arquivo sem índice/restante só arquiva com confirmação explícita;
 * 6. pasta canônica tenant garantida com nome exato e pai esperado.
 *
 * Preview (dry-run) é somente leitura: conta a migração e inspeciona o
 * Drive (listar/metadados), sem migrar, renomear nem criar pasta — se a
 * canônica não existe, reporta ausente em vez de criar.
 * Relatório só com contagens e códigos fechados: nunca nome de cliente
 * nem nome de arquivo.
 */

interface PastaAmbienteRef {
  id: string
  parentId: string
  name: string
}

interface ContextoFinalizacao {
  scope: GoogleTenantScope
  organizationName: string
  orgFolderName: string
  envFolderName: string
  segments: string[]
  markerSeed: string
  envMarker: string
}

interface InspecaoFinalizacao {
  status: GoogleConnectionPublic | null
  configLegado: DriveConfig | null
  tokenLegado: string | null
  tokenTenant: string | null
  canonica: PastaAmbienteRef | null
  canonicaNome: string | null
  canonicaExiste: boolean
  canonicaMarcadorDivergente: boolean
  legadas: PastaAmbienteRef[]
  arquivosRestantes: number
  arquivosSemIndice: number
  arquivosTenant: number
  arquivosCandidatoLegado: number
  arquivosRestanteIndexado: number
  inventarioCompleto: boolean
  motivoInspecao: AcervoFinalizacaoMotivo | null
}

function nomeExatoIgual(a: string | null | undefined, b: string): boolean {
  return String(a ?? '').normalize('NFC') === b.normalize('NFC')
}

function ehPastaFilha(filho: DriveChild): boolean {
  return Boolean(filho.id) && !filho.trashed &&
    filho.mimeType === DRIVE_FOLDER_MIME_TYPE
}

function rotasDasRotinas(
  scope: GoogleTenantScope,
  deps: AcervoMigrationDeps
): AcervoRoutineRoutes {
  if (deps.routineRoutes) return deps.routineRoutes(scope)
  const env = (deps.env ?? process.env) as NodeJS.ProcessEnv
  return {
    acervoManual: acervoManualRoute(scope, env),
    comprovanteDespesa: comprovanteDespesaRoute(scope, env),
    documentosGerados: documentosGeradosRoute(scope, env),
    modelosVersoes: modelosVersoesRoute(scope, env),
  }
}

function todasRotinasTenant(rotas: AcervoRoutineRoutes): boolean {
  return (
    rotas.acervoManual === 'tenant' &&
    rotas.comprovanteDespesa === 'tenant' &&
    rotas.documentosGerados === 'tenant' &&
    rotas.modelosVersoes === 'tenant'
  )
}

/** Nome de arquivo da pasta legada: claro, com a data do arquivamento. */
export function acervoLegacyArchiveFolderName(
  envFolderName: string,
  agora: Date = new Date()
): string {
  const data = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora)
  return `${envFolderName} (legado arquivado ${data})`
}

function escolherNomeArquivoLegado(
  ctx: ContextoFinalizacao,
  legada: PastaAmbienteRef,
  nomesIrmaos: Set<string>,
  nomesEscolhidos: Set<string>,
  agora: Date
): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(agora)
  const parte = (tipo: string) =>
    partes.find((p) => p.type === tipo)?.value ?? '00'
  const data = `${parte('year')}-${parte('month')}-${parte('day')}`
  const hora = `${parte('hour')}-${parte('minute')}`
  const trechoId = legada.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 8)
  const candidatos = [
    `${ctx.envFolderName} (legado arquivado ${data})`,
    `${ctx.envFolderName} (legado arquivado ${data} ${hora})`,
    `${ctx.envFolderName} (legado arquivado ${data} ${hora} ${trechoId})`,
    `${ctx.envFolderName} (legado arquivado ${data} ${hora} ${legada.id.slice(0, 16)})`,
  ]
  for (const candidato of candidatos) {
    const chave = folderNameKey(candidato)
    if (!nomesIrmaos.has(chave) && !nomesEscolhidos.has(chave)) {
      nomesEscolhidos.add(chave)
      return candidato
    }
  }
  // Último desempate determinístico pelo id inteiro: único por pasta.
  const ultimo = `${ctx.envFolderName} (legado arquivado ${data} ${legada.id})`
  nomesEscolhidos.add(folderNameKey(ultimo))
  return ultimo
}

async function lerNomeOrganizacao(
  client: any,
  scope: GoogleTenantScope
): Promise<string> {
  const { data: org, error } = await client
    .from('organizations')
    .select('id, name')
    .eq('id', scope.organizationId)
    .maybeSingle()
  if (error || !org || String(org.id) !== scope.organizationId) {
    throw new GoogleConnectionError(
      'Organização não encontrada para finalizar a pasta do Acervo. Nada foi gravado.',
      'organization_not_found',
      404
    )
  }
  return String(org.name ?? '')
}

interface LinhaIndice {
  document_type: string | null
  module: string | null
  status: string
  client_id: number | string | null
}

/** Índice `files` do escopo exato por drive_file_id (todos os status). */
async function lerIndiceEscopo(
  client: any,
  scope: GoogleTenantScope
): Promise<Map<string, LinhaIndice>> {
  const indice = new Map<string, LinhaIndice>()
  const pagina = 1000
  for (let from = 0; ; from += pagina) {
    const { data, error } = await client
      .from('files')
      .select(
        'id, organization_id, environment, module, document_type, client_id, drive_file_id, status'
      )
      .eq('organization_id', scope.organizationId)
      .eq('environment', scope.environment)
      .order('created_at', { ascending: true })
      .range(from, from + pagina - 1)
    if (error) {
      throw new GoogleConnectionError(
        'Falha ao ler o índice de arquivos do Acervo.',
        'db_error',
        500
      )
    }
    const rows = (Array.isArray(data) ? data : []) as any[]
    for (const row of rows) {
      if (
        row.organization_id !== scope.organizationId ||
        row.environment !== scope.environment
      ) {
        continue
      }
      const driveFileId = String(row.drive_file_id ?? '').trim()
      if (driveFileId && !indice.has(driveFileId)) {
        indice.set(driveFileId, {
          document_type: row.document_type ?? null,
          module: row.module ?? null,
          status: String(row.status ?? ''),
          client_id: row.client_id ?? null,
        })
      }
    }
    if (rows.length < pagina) break
  }
  return indice
}

/**
 * Descobre a pasta canônica tenant SEM criar nada: cache de IDs
 * conferido e/ou listagem Acervo > organização > ambiente com o token
 * tenant. Pasta com o nome do ambiente marcada para outro escopo é
 * divergência (bloqueia), nunca canônica adotável.
 */
async function descobrirCanonica(
  ctx: ContextoFinalizacao,
  deps: AcervoMigrationDeps,
  status: GoogleConnectionPublic,
  tokenTenant: string
): Promise<{
  canonica: PastaAmbienteRef | null
  canonicaNome: string | null
  canonicaExiste: boolean
  canonicaMarcadorDivergente: boolean
}> {
  const metadata = deps.getFileMetadata ?? getFileMetadata
  const listChildren = deps.listDriveChildren ?? listDriveChildren
  const getCached =
    deps.getCachedFolder ??
    (async (scope, pathKey, fingerprint) => {
      const cached = await getCachedGoogleFolder(scope, pathKey, fingerprint)
      return cached ? { folderId: cached.folderId } : null
    })

  const cacheado = await getCached(
    ctx.scope,
    ctx.envMarker,
    status.googleAccountEmail
  ).catch(() => null)
  if (cacheado?.folderId) {
    const meta = await metadata(cacheado.folderId, tokenTenant).catch(
      () => null
    )
    if (
      meta &&
      !meta.trashed &&
      meta.mimeType === DRIVE_FOLDER_MIME_TYPE &&
      Array.isArray(meta.parents) &&
      meta.parents.length > 0
    ) {
      const marcador = meta.appProperties?.[FOLDER_MARKER_PROPERTY]
      const nome = String(meta.name ?? '')
      if (marcador && marcador !== ctx.envMarker) {
        return {
          canonica: null,
          canonicaNome: nome || null,
          canonicaExiste: true,
          canonicaMarcadorDivergente: true,
        }
      }
      if (
        marcador === ctx.envMarker ||
        folderNameKey(nome) === folderNameKey(ctx.envFolderName)
      ) {
        // Pai esperado: pasta da organização (marcada ou nome exato/
        // colisão). Cache apontando para outro lugar não é canônica.
        const parentId = String(meta.parents[0])
        const pai = await metadata(parentId, tokenTenant).catch(() => null)
        const paiEhOrganizacao = Boolean(
          pai &&
            !pai.trashed &&
            pai.mimeType === DRIVE_FOLDER_MIME_TYPE &&
            (pai.appProperties?.[ORGANIZATION_FOLDER_PROPERTY] ===
              ctx.scope.organizationId ||
              folderNameKey(String(pai.name ?? '')) ===
                folderNameKey(ctx.orgFolderName) ||
              folderNameKey(String(pai.name ?? '')).startsWith(
                `${folderNameKey(ctx.orgFolderName)} (`
              ))
        )
        if (paiEhOrganizacao) {
          return {
            canonica: { id: cacheado.folderId, parentId, name: nome },
            canonicaNome: nome || null,
            canonicaExiste: true,
            canonicaMarcadorDivergente: false,
          }
        }
      }
    }
  }

  if (!status.acervoFolderId) {
    return {
      canonica: null,
      canonicaNome: null,
      canonicaExiste: false,
      canonicaMarcadorDivergente: false,
    }
  }
  const filhasAcervo = (await listChildren(status.acervoFolderId, tokenTenant))
    .filter(ehPastaFilha)
  const chaveOrg = folderNameKey(ctx.orgFolderName)
  const orgCandidatas: DriveChild[] = []
  const vistas = new Set<string>()
  const adicionarOrg = (pasta: DriveChild) => {
    if (!vistas.has(pasta.id)) {
      vistas.add(pasta.id)
      orgCandidatas.push(pasta)
    }
  }
  for (const pasta of filhasAcervo) {
    if (
      pasta.appProperties?.[ORGANIZATION_FOLDER_PROPERTY] ===
      ctx.scope.organizationId
    ) {
      adicionarOrg(pasta)
    }
  }
  for (const pasta of filhasAcervo) {
    const dona = pasta.appProperties?.[ORGANIZATION_FOLDER_PROPERTY]
    if (
      folderNameKey(String(pasta.name ?? '')) === chaveOrg &&
      (!dona || dona === ctx.scope.organizationId)
    ) {
      adicionarOrg(pasta)
    }
  }
  for (const pasta of filhasAcervo) {
    const dona = pasta.appProperties?.[ORGANIZATION_FOLDER_PROPERTY]
    if (
      folderNameKey(String(pasta.name ?? '')).startsWith(`${chaveOrg} (`) &&
      (!dona || dona === ctx.scope.organizationId)
    ) {
      adicionarOrg(pasta)
    }
  }

  let utilizavel: PastaAmbienteRef | null = null
  let divergenteNome: string | null = null
  for (const org of orgCandidatas) {
    const filhas = (await listChildren(org.id, tokenTenant)).filter(ehPastaFilha)
    for (const pasta of filhas) {
      const marcador = pasta.appProperties?.[FOLDER_MARKER_PROPERTY]
      const nome = String(pasta.name ?? '')
      if (marcador === ctx.envMarker) {
        return {
          canonica: { id: pasta.id, parentId: org.id, name: nome },
          canonicaNome: nome || null,
          canonicaExiste: true,
          canonicaMarcadorDivergente: false,
        }
      }
      if (folderNameKey(nome) !== folderNameKey(ctx.envFolderName)) continue
      if (marcador) {
        divergenteNome = divergenteNome ?? nome
      } else if (!utilizavel) {
        utilizavel = { id: pasta.id, parentId: org.id, name: nome }
      }
    }
  }
  if (utilizavel) {
    return {
      canonica: utilizavel,
      canonicaNome: utilizavel.name || null,
      canonicaExiste: true,
      canonicaMarcadorDivergente: false,
    }
  }
  if (divergenteNome !== null) {
    return {
      canonica: null,
      canonicaNome: divergenteNome || null,
      canonicaExiste: true,
      canonicaMarcadorDivergente: true,
    }
  }
  return {
    canonica: null,
    canonicaNome: null,
    canonicaExiste: false,
    canonicaMarcadorDivergente: false,
  }
}

/**
 * Todas as pastas legadas de ambiente, com o token legado:
 * raiz legada > Acervo > organização (nome exato/normalizado) >
 * ambiente (exato/normalizado), excluindo a canônica tenant. Pais
 * duplicados (Acervo/organização) são todos percorridos. Pasta de
 * organização e Acervo nunca são renomeadas aqui.
 */
async function coletarPastasLegadas(
  ctx: ContextoFinalizacao,
  configLegado: DriveConfig,
  tokenLegado: string,
  excluirId: string | null,
  listChildren: NonNullable<AcervoMigrationDeps['listDriveChildren']>
): Promise<PastaAmbienteRef[]> {
  const legadas: PastaAmbienteRef[] = []
  const vistas = new Set<string>()
  const raiz = (await listChildren(configLegado.rootFolderId, tokenLegado))
    .filter(ehPastaFilha)
    .filter(
      (pasta) => folderNameKey(String(pasta.name ?? '')) === folderNameKey(STORAGE_FOLDER)
    )
  for (const acervo of raiz) {
    const organizacoes = (await listChildren(acervo.id, tokenLegado))
      .filter(ehPastaFilha)
      .filter(
        (pasta) =>
          folderNameKey(String(pasta.name ?? '')) ===
          folderNameKey(ctx.orgFolderName)
      )
    for (const organizacao of organizacoes) {
      const ambientes = (await listChildren(organizacao.id, tokenLegado))
        .filter(ehPastaFilha)
        .filter(
          (pasta) =>
            folderNameKey(String(pasta.name ?? '')) ===
            folderNameKey(ctx.envFolderName)
        )
      for (const ambiente of ambientes) {
        if (ambiente.id === excluirId || vistas.has(ambiente.id)) continue
        vistas.add(ambiente.id)
        legadas.push({
          id: ambiente.id,
          parentId: organizacao.id,
          name: String(ambiente.name ?? ''),
        })
      }
    }
  }
  return legadas
}

/**
 * Inventário recursivo dos arquivos dentro das pastas legadas,
 * classificados pelo índice do escopo. Teto de segurança: inventário
 * que não termina não autoriza renomear nada.
 */
async function inventariarLegadas(
  legadas: PastaAmbienteRef[],
  tokenLegado: string,
  listChildren: NonNullable<AcervoMigrationDeps['listDriveChildren']>,
  indice: Map<string, LinhaIndice>
): Promise<{
  arquivosRestantes: number
  arquivosSemIndice: number
  arquivosTenant: number
  arquivosCandidatoLegado: number
  arquivosRestanteIndexado: number
  inventarioCompleto: boolean
}> {
  const contagens = {
    arquivosRestantes: 0,
    arquivosSemIndice: 0,
    arquivosTenant: 0,
    arquivosCandidatoLegado: 0,
    arquivosRestanteIndexado: 0,
    inventarioCompleto: true,
  }
  const fila = legadas.map((pasta) => pasta.id)
  const visitadas = new Set<string>()
  while (fila.length) {
    const pastaId = fila.shift()!
    if (visitadas.has(pastaId)) continue
    visitadas.add(pastaId)
    if (visitadas.size > 10000 || contagens.arquivosRestantes > 100000) {
      contagens.inventarioCompleto = false
      return contagens
    }
    const filhos = await listChildren(pastaId, tokenLegado)
    for (const filho of filhos) {
      if (!filho.id || filho.trashed) continue
      if (filho.mimeType === DRIVE_FOLDER_MIME_TYPE) {
        fila.push(filho.id)
        continue
      }
      contagens.arquivosRestantes += 1
      const linha = indice.get(filho.id)
      if (!linha) {
        contagens.arquivosSemIndice += 1
      } else if (isGoogleTenantFileMarker(linha.document_type)) {
        contagens.arquivosTenant += 1
      } else if (
        linha.status === 'active' &&
        ehCandidato({
          document_type: linha.document_type,
          module: linha.module,
        } as FileRow)
      ) {
        contagens.arquivosCandidatoLegado += 1
      } else {
        contagens.arquivosRestanteIndexado += 1
      }
    }
  }
  return contagens
}

/** Inspeção somente leitura: canônica tenant + legadas + inventário. */
async function inspecionarFinalizacao(
  ctx: ContextoFinalizacao,
  deps: AcervoMigrationDeps,
  client: any
): Promise<InspecaoFinalizacao> {
  const inspecao: InspecaoFinalizacao = {
    status: null,
    configLegado: null,
    tokenLegado: null,
    tokenTenant: null,
    canonica: null,
    canonicaNome: null,
    canonicaExiste: false,
    canonicaMarcadorDivergente: false,
    legadas: [],
    arquivosRestantes: 0,
    arquivosSemIndice: 0,
    arquivosTenant: 0,
    arquivosCandidatoLegado: 0,
    arquivosRestanteIndexado: 0,
    inventarioCompleto: true,
    motivoInspecao: null,
  }
  const listChildren = deps.listDriveChildren ?? listDriveChildren

  inspecao.configLegado = (deps.driveConfig ?? driveConfigFromEnv)()
  if (!inspecao.configLegado) {
    inspecao.motivoInspecao = 'legado_nao_configurado'
  } else {
    try {
      inspecao.tokenLegado = await (deps.getLegacyToken ?? getAccessToken)(
        inspecao.configLegado
      )
    } catch {
      inspecao.motivoInspecao = 'falha_inspecao_drive'
    }
  }

  try {
    inspecao.status = await (deps.getStatus ?? getGoogleConnectionStatus)(
      ctx.scope
    )
  } catch {
    inspecao.motivoInspecao = inspecao.motivoInspecao ?? 'falha_inspecao_drive'
  }
  if (inspecao.status && !inspecao.status.connected) {
    inspecao.motivoInspecao = inspecao.motivoInspecao ?? 'sem_conexao_tenant'
  } else if (inspecao.status && !inspecao.status.acervoFolderId) {
    inspecao.motivoInspecao =
      inspecao.motivoInspecao ?? 'pasta_acervo_tenant_ausente'
  }
  if (inspecao.status?.connected) {
    try {
      inspecao.tokenTenant = await (deps.getTenantToken ?? getGoogleAccessToken)(
        ctx.scope
      )
    } catch {
      inspecao.motivoInspecao = inspecao.motivoInspecao ?? 'sem_conexao_tenant'
    }
  }
  if (inspecao.status?.connected && inspecao.tokenTenant) {
    try {
      const descoberta = await descobrirCanonica(
        ctx,
        deps,
        inspecao.status,
        inspecao.tokenTenant
      )
      inspecao.canonica = descoberta.canonica
      inspecao.canonicaNome = descoberta.canonicaNome
      inspecao.canonicaExiste = descoberta.canonicaExiste
      inspecao.canonicaMarcadorDivergente =
        descoberta.canonicaMarcadorDivergente
    } catch {
      inspecao.motivoInspecao = inspecao.motivoInspecao ?? 'falha_inspecao_drive'
    }
  }

  if (inspecao.configLegado && inspecao.tokenLegado) {
    try {
      inspecao.legadas = await coletarPastasLegadas(
        ctx,
        inspecao.configLegado,
        inspecao.tokenLegado,
        inspecao.canonica?.id ?? null,
        listChildren
      )
      if (inspecao.legadas.length) {
        const indice = await lerIndiceEscopo(client, ctx.scope)
        const inventario = await inventariarLegadas(
          inspecao.legadas,
          inspecao.tokenLegado,
          listChildren,
          indice
        )
        inspecao.arquivosRestantes = inventario.arquivosRestantes
        inspecao.arquivosSemIndice = inventario.arquivosSemIndice
        inspecao.arquivosTenant = inventario.arquivosTenant
        inspecao.arquivosCandidatoLegado =
          inventario.arquivosCandidatoLegado
        inspecao.arquivosRestanteIndexado =
          inventario.arquivosRestanteIndexado
        inspecao.inventarioCompleto = inventario.inventarioCompleto
      }
    } catch (error) {
      if (error instanceof GoogleConnectionError) throw error
      inspecao.motivoInspecao = inspecao.motivoInspecao ?? 'falha_inspecao_drive'
      inspecao.inventarioCompleto = false
    }
  }
  return inspecao
}

function motivoBloqueioFinalizacao(params: {
  inspecao: InspecaoFinalizacao
  rotinasTenant: boolean
  migracao: AcervoMigrationResult
  confirmArchiveRemaining: boolean
  preview: boolean
  envFolderName: string
}): AcervoFinalizacaoMotivo | null {
  const { inspecao, migracao } = params
  if (
    inspecao.motivoInspecao === 'legado_nao_configurado' ||
    inspecao.motivoInspecao === 'sem_conexao_tenant' ||
    inspecao.motivoInspecao === 'pasta_acervo_tenant_ausente'
  ) {
    return inspecao.motivoInspecao
  }
  if (!params.rotinasTenant) return 'rotinas_nao_tenant'
  if (migracao.restantes > 0 || migracao.migraveis > migracao.migrados + migracao.falhas.length) {
    // No preview, migráveis ainda não migrados são o restante.
    if (params.preview && migracao.migraveis > 0) return 'migracao_restante'
    if (!params.preview && migracao.restantes > 0) return 'migracao_restante'
  }
  if (
    migracao.totalCandidatos > 0 ||
    migracao.pulados.length > 0 ||
    migracao.falhas.length > 0
  ) {
    return params.preview && migracao.migraveis > 0 && migracao.pulados.length === 0
      ? 'migracao_restante'
      : 'migracao_incompleta'
  }
  if (inspecao.canonicaMarcadorDivergente) {
    return 'pasta_canonica_marcador_divergente'
  }
  if (inspecao.motivoInspecao === 'falha_inspecao_drive') {
    return 'falha_inspecao_drive'
  }
  if (!inspecao.inventarioCompleto) return 'inventario_incompleto'
  if (inspecao.arquivosTenant > 0) return 'arquivo_tenant_na_pasta_legada'
  if (inspecao.arquivosCandidatoLegado > 0) {
    return 'candidato_legado_na_pasta_legada'
  }
  if (
    (inspecao.arquivosSemIndice > 0 || inspecao.arquivosRestanteIndexado > 0) &&
    !params.confirmArchiveRemaining
  ) {
    return 'arquivos_restantes_sem_confirmacao'
  }
  if (params.preview) {
    if (!inspecao.canonicaExiste) return 'pasta_canonica_ausente'
    if (!nomeExatoIgual(inspecao.canonicaNome, params.envFolderName)) {
      return 'pasta_canonica_nome_variante'
    }
  }
  return null
}

function montarFinalizacao(params: {
  estado: AcervoFinalizacao['estado']
  motivo: AcervoFinalizacaoMotivo | null
  ctx: ContextoFinalizacao
  inspecao: InspecaoFinalizacao
  rotinasTenant: boolean
  renomeadas?: number
  nomeArquivoLegado?: string | null
  pastasLegadas?: number
  agora: Date
}): AcervoFinalizacao {
  const { inspecao } = params
  const pastasLegadas = params.pastasLegadas ?? inspecao.legadas.length
  return {
    estado: params.estado,
    ambientePasta: params.ctx.envFolderName,
    pastaCanonicaNome: inspecao.canonicaNome,
    pastaCanonicaExiste: inspecao.canonicaExiste,
    pastasLegadas,
    pastasLegadasRenomeadas: params.renomeadas ?? 0,
    arquivosLegadosRestantes: inspecao.arquivosRestantes,
    arquivosSemIndice: inspecao.arquivosSemIndice,
    arquivosTenantNaLegada: inspecao.arquivosTenant,
    rotinasTenant: params.rotinasTenant,
    motivo: params.motivo,
    nomeArquivoLegado:
      params.nomeArquivoLegado !== undefined
        ? params.nomeArquivoLegado
        : pastasLegadas > 0
          ? acervoLegacyArchiveFolderName(params.ctx.envFolderName, params.agora)
          : null,
  }
}

/**
 * Garante a canônica tenant (organização > ambiente exato) pela mesma
 * resolução dos uploads: marcador por escopo + cache conferido. Nome
 * variante é renomeado para o exato dentro de ensureFolderPath;
 * marcador de outro escopo falha fechado lá e vira motivo aqui.
 */
async function garantirCanonica(
  ctx: ContextoFinalizacao,
  input: AcervoMigrationInput,
  deps: AcervoMigrationDeps,
  inspecao: InspecaoFinalizacao
): Promise<
  | { canonica: PastaAmbienteRef; status: GoogleConnectionPublic; tokenTenant: string }
  | { motivo: AcervoFinalizacaoMotivo }
> {
  let status = inspecao.status
  if (!status?.connected) return { motivo: 'sem_conexao_tenant' }
  if (!status.acervoFolderId) {
    if (!input.actorId) return { motivo: 'pasta_acervo_tenant_ausente' }
    try {
      status = await (deps.ensureFolders ?? ensureDefaultGoogleFolders)(
        ctx.scope,
        input.actorId
      )
    } catch {
      return { motivo: 'pasta_acervo_tenant_ausente' }
    }
  }
  if (!status.acervoFolderId) return { motivo: 'pasta_acervo_tenant_ausente' }
  let tokenTenant = inspecao.tokenTenant
  if (!tokenTenant) {
    try {
      tokenTenant = await (deps.getTenantToken ?? getGoogleAccessToken)(ctx.scope)
    } catch {
      return { motivo: 'sem_conexao_tenant' }
    }
  }
  const fingerprint = status.googleAccountEmail
  const getCached =
    deps.getCachedFolder ??
    (async (scope, pathKey, fp) => {
      const cached = await getCachedGoogleFolder(scope, pathKey, fp)
      return cached ? { folderId: cached.folderId } : null
    })
  const putCached =
    deps.putCachedFolder ??
    (async (scope, pathKey, put) => {
      await putCachedGoogleFolder(scope, pathKey, {
        folderId: put.folderId,
        parentFolderId: put.parentFolderId,
        folderName: put.folderName,
        accountFingerprint: put.accountFingerprint,
      })
    })
  let garantida: Awaited<ReturnType<typeof ensureFolderPath>>
  try {
    garantida = await (deps.ensureFolderPath ?? ensureFolderPath)(
      { clientEmail: '', privateKey: '', rootFolderId: status.acervoFolderId },
      ctx.segments,
      tokenTenant,
      undefined,
      {
        organizationSegmentIndex: 0,
        organizationId: ctx.scope.organizationId,
        markerSeed: ctx.markerSeed,
        folderCache: {
          get: async (pathKey) =>
            (await getCached(ctx.scope, pathKey, fingerprint))?.folderId ?? null,
          put: async (pathKey, folderId, parentFolderId, folderName) => {
            await putCached(ctx.scope, pathKey, {
              folderId,
              parentFolderId,
              folderName,
              accountFingerprint: fingerprint,
            })
          },
        },
      }
    )
  } catch (error: any) {
    if (error?.code === 'folder_marker_conflict') {
      return { motivo: 'pasta_canonica_marcador_divergente' }
    }
    return { motivo: 'falha_garantir_pasta_canonica' }
  }
  const metadata = deps.getFileMetadata ?? getFileMetadata
  const meta = await metadata(garantida.folderId, tokenTenant).catch(() => null)
  const paiEsperado = garantida.folderIds?.[0]
  if (
    !meta ||
    meta.trashed ||
    (meta.mimeType && meta.mimeType !== DRIVE_FOLDER_MIME_TYPE) ||
    !nomeExatoIgual(meta.name, ctx.envFolderName) ||
    !Array.isArray(meta.parents) ||
    meta.parents.length === 0 ||
    (paiEsperado ? !meta.parents.includes(paiEsperado) : false)
  ) {
    const marcador = meta?.appProperties?.[FOLDER_MARKER_PROPERTY]
    if (marcador && marcador !== ctx.envMarker) {
      return { motivo: 'pasta_canonica_marcador_divergente' }
    }
    return { motivo: 'falha_garantir_pasta_canonica' }
  }
  return {
    canonica: {
      id: garantida.folderId,
      parentId: paiEsperado ?? String(meta.parents[0]),
      name: String(meta.name),
    },
    status,
    tokenTenant,
  }
}

async function finalizarPastaAmbiente(
  input: AcervoMigrationInput,
  deps: AcervoMigrationDeps
): Promise<AcervoMigrationResult> {
  const scope = assertEscopoLegado(input)
  const dryRun = input.dryRun !== false
  const client = await resolveClient(deps)
  const organizationName = await lerNomeOrganizacao(client, scope)
  const orgFolderName = organizationFolder(organizationName, scope.organizationId)
  const envFolderName = environmentFolder(scope.environment)
  const segments = [orgFolderName, envFolderName]
  const markerSeed = `tenant:${scope.environment}:${scope.organizationId}`
  const ctx: ContextoFinalizacao = {
    scope,
    organizationName,
    orgFolderName,
    envFolderName,
    segments,
    markerSeed,
    envMarker: folderPathMarker(markerSeed, segments, 1),
  }
  const rotinasTenant = todasRotinasTenant(rotasDasRotinas(scope, deps))
  const agora = (deps.now ?? (() => new Date()))()
  const confirmArchiveRemaining = input.confirmArchiveRemaining === true

  const snapshot = await executarMigracaoAcervo(
    { ...input, dryRun: true, trashOriginals: false },
    deps
  )

  if (dryRun) {
    const inspecao = await inspecionarFinalizacao(ctx, deps, client)
    const motivo = motivoBloqueioFinalizacao({
      inspecao,
      rotinasTenant,
      migracao: snapshot,
      confirmArchiveRemaining,
      preview: true,
      envFolderName,
    })
    return {
      ...snapshot,
      finalizacao: montarFinalizacao({
        estado: 'preview',
        motivo,
        ctx,
        inspecao,
        rotinasTenant,
        agora,
      }),
    }
  }

  if (input.confirmFinalize !== true) {
    const inspecao = await inspecionarFinalizacao(ctx, deps, client)
    return {
      ...snapshot,
      dryRun: false,
      restantes: snapshot.migraveis,
      finalizacao: montarFinalizacao({
        estado: 'bloqueada',
        motivo: 'confirmacao_finalizacao_ausente',
        ctx,
        inspecao,
        rotinasTenant,
        agora,
      }),
    }
  }

  // Um lote por chamada, originais para a lixeira só depois da cópia
  // verificada e do índice atualizado (regra da migração). Restante
  // volta pendente sem renomear; a tela repete até zerar.
  let resultado: AcervoMigrationResult
  let motivoLote: AcervoFinalizacaoMotivo | null = null
  try {
    resultado = await executarMigracaoAcervo(
      { ...input, dryRun: false, trashOriginals: true },
      deps
    )
  } catch (error) {
    if (
      error instanceof GoogleConnectionError &&
      (error.code === 'not_connected' || error.code === 'acervo_not_configured')
    ) {
      motivoLote =
        error.code === 'not_connected'
          ? 'sem_conexao_tenant'
          : 'legado_nao_configurado'
      resultado = {
        ...snapshot,
        dryRun: false,
        restantes: snapshot.migraveis,
        migrados: 0,
      }
    } else {
      throw error
    }
  }

  // Conferência fresca: renomear exige migração zerada AGORA, não no
  // retrato de antes do lote (arquivo legado novo no meio bloqueia).
  const fresca = motivoLote
    ? snapshot
    : await executarMigracaoAcervo(
        { ...input, dryRun: true, trashOriginals: false },
        deps
      )
  const inspecao = await inspecionarFinalizacao(ctx, deps, client)

  if (motivoLote) {
    return {
      ...resultado,
      finalizacao: montarFinalizacao({
        estado: 'bloqueada',
        motivo: motivoLote,
        ctx,
        inspecao,
        rotinasTenant,
        agora,
      }),
    }
  }
  if (resultado.restantes > 0 || fresca.migraveis > 0) {
    return {
      ...resultado,
      restantes: Math.max(resultado.restantes, fresca.migraveis),
      finalizacao: montarFinalizacao({
        estado: 'pendente',
        motivo: 'migracao_restante',
        ctx,
        inspecao,
        rotinasTenant,
        agora,
      }),
    }
  }
  const migracaoZerada =
    fresca.totalCandidatos === 0 &&
    fresca.migraveis === 0 &&
    fresca.restantes === 0 &&
    fresca.pulados.length === 0 &&
    fresca.falhas.length === 0
  if (!migracaoZerada) {
    return {
      ...resultado,
      finalizacao: montarFinalizacao({
        estado: 'bloqueada',
        motivo: 'migracao_incompleta',
        ctx,
        inspecao,
        rotinasTenant,
        agora,
      }),
    }
  }

  const motivoBloqueio = motivoBloqueioFinalizacao({
    inspecao,
    rotinasTenant,
    migracao: fresca,
    confirmArchiveRemaining,
    preview: false,
    envFolderName,
  })
  if (motivoBloqueio) {
    return {
      ...resultado,
      finalizacao: montarFinalizacao({
        estado: 'bloqueada',
        motivo: motivoBloqueio,
        ctx,
        inspecao,
        rotinasTenant,
        agora,
      }),
    }
  }

  const garantia = await garantirCanonica(ctx, input, deps, inspecao)
  if ('motivo' in garantia) {
    return {
      ...resultado,
      finalizacao: montarFinalizacao({
        estado: 'bloqueada',
        motivo: garantia.motivo,
        ctx,
        inspecao,
        rotinasTenant,
        agora,
      }),
    }
  }
  const canonica = garantia.canonica
  inspecao.canonica = canonica
  inspecao.canonicaNome = canonica.name
  inspecao.canonicaExiste = true
  inspecao.status = garantia.status
  inspecao.tokenTenant = garantia.tokenTenant

  // Re-traversal depois de garantir a canônica: ela pode ter nascido
  // dentro da árvore visível ao token legado e precisa ficar de fora;
  // legada nova que apareceu no meio entra no inventário de novo.
  const listChildren = deps.listDriveChildren ?? listDriveChildren
  const metadata = deps.getFileMetadata ?? getFileMetadata
  let legadas: PastaAmbienteRef[]
  try {
    legadas = await coletarPastasLegadas(
      ctx,
      inspecao.configLegado!,
      inspecao.tokenLegado!,
      canonica.id,
      listChildren
    )
    const indice = await lerIndiceEscopo(client, scope)
    const inventario = await inventariarLegadas(
      legadas,
      inspecao.tokenLegado!,
      listChildren,
      indice
    )
    inspecao.legadas = legadas
    inspecao.arquivosRestantes = inventario.arquivosRestantes
    inspecao.arquivosSemIndice = inventario.arquivosSemIndice
    inspecao.arquivosTenant = inventario.arquivosTenant
    inspecao.arquivosCandidatoLegado = inventario.arquivosCandidatoLegado
    inspecao.arquivosRestanteIndexado = inventario.arquivosRestanteIndexado
    inspecao.inventarioCompleto = inventario.inventarioCompleto
  } catch (error) {
    if (error instanceof GoogleConnectionError) throw error
    return {
      ...resultado,
      finalizacao: montarFinalizacao({
        estado: 'bloqueada',
        motivo: 'falha_inspecao_drive',
        ctx,
        inspecao,
        rotinasTenant,
        agora,
      }),
    }
  }
  const motivoPosGarantia = motivoBloqueioFinalizacao({
    inspecao,
    rotinasTenant,
    migracao: fresca,
    confirmArchiveRemaining,
    preview: false,
    envFolderName,
  })
  if (motivoPosGarantia) {
    return {
      ...resultado,
      finalizacao: montarFinalizacao({
        estado: 'bloqueada',
        motivo: motivoPosGarantia,
        ctx,
        inspecao,
        rotinasTenant,
        agora,
      }),
    }
  }

  // Renomear cada legada com o token legado, preservando tudo dentro.
  const rename = deps.renameDriveFile ?? renameDriveFile
  const nomesIrmaosPorPai = new Map<string, Set<string>>()
  const nomesEscolhidosPorPai = new Map<string, Set<string>>()
  let renomeadas = 0
  let nomeArquivoLegado: string | null = null
  for (const legada of legadas) {
    try {
      if (!nomesIrmaosPorPai.has(legada.parentId)) {
        const irmaos = await listChildren(legada.parentId, inspecao.tokenLegado!)
        nomesIrmaosPorPai.set(
          legada.parentId,
          new Set(irmaos.map((irmao) => folderNameKey(String(irmao.name ?? ''))))
        )
        nomesEscolhidosPorPai.set(legada.parentId, new Set())
      }
      const nomeArquivo = escolherNomeArquivoLegado(
        ctx,
        legada,
        nomesIrmaosPorPai.get(legada.parentId)!,
        nomesEscolhidosPorPai.get(legada.parentId)!,
        agora
      )
      await rename(legada.id, nomeArquivo, inspecao.tokenLegado!)
      const meta = await metadata(legada.id, inspecao.tokenLegado!)
      if (
        !meta ||
        meta.trashed ||
        (meta.mimeType && meta.mimeType !== DRIVE_FOLDER_MIME_TYPE) ||
        !nomeExatoIgual(meta.name, nomeArquivo)
      ) {
        throw new Error('renomeação não confirmada')
      }
      renomeadas += 1
      nomeArquivoLegado = nomeArquivoLegado ?? nomeArquivo
    } catch {
      return {
        ...resultado,
        finalizacao: montarFinalizacao({
          estado: 'bloqueada',
          motivo: 'renomeacao_falhou',
          ctx,
          inspecao,
          rotinasTenant,
          renomeadas,
          nomeArquivoLegado,
          pastasLegadas: legadas.length,
          agora,
        }),
      }
    }
  }

  // Verificação final: nenhuma pasta de ambiente exata/normalizada
  // além da canônica tenant, e a canônica com nome exato no pai certo.
  try {
    const restantesLegadas = await coletarPastasLegadas(
      ctx,
      inspecao.configLegado!,
      inspecao.tokenLegado!,
      canonica.id,
      listChildren
    )
    const metaCanonica = await metadata(canonica.id, garantia.tokenTenant)
    const canonicaOk = Boolean(
      metaCanonica &&
        !metaCanonica.trashed &&
        nomeExatoIgual(metaCanonica.name, envFolderName) &&
        Array.isArray(metaCanonica.parents) &&
        metaCanonica.parents.includes(canonica.parentId)
    )
    if (restantesLegadas.length > 0 || !canonicaOk) {
      return {
        ...resultado,
        finalizacao: montarFinalizacao({
          estado: 'bloqueada',
          motivo: 'verificacao_final_falhou',
          ctx,
          inspecao,
          rotinasTenant,
          renomeadas,
          nomeArquivoLegado,
          pastasLegadas: legadas.length,
          agora,
        }),
      }
    }
  } catch {
    return {
      ...resultado,
      finalizacao: montarFinalizacao({
        estado: 'bloqueada',
        motivo: 'verificacao_final_falhou',
        ctx,
        inspecao,
        rotinasTenant,
        renomeadas,
        nomeArquivoLegado,
        pastasLegadas: legadas.length,
        agora,
      }),
    }
  }

  return {
    ...resultado,
    finalizacao: montarFinalizacao({
      estado: 'concluida',
      motivo: null,
      ctx,
      inspecao,
      rotinasTenant,
      renomeadas,
      nomeArquivoLegado,
      pastasLegadas: legadas.length,
      agora,
    }),
  }
}

/**
 * Migração do Acervo legado para a conexão tenant, com finalização
 * opcional da pasta de ambiente (finalizeEnvironmentFolder). Sem a
 * finalização, o comportamento é exatamente o da migração em lotes.
 */
export async function migrateAcervoLegadoParaTenant(
  input: AcervoMigrationInput,
  deps: AcervoMigrationDeps = {}
): Promise<AcervoMigrationResult> {
  if (input.finalizeEnvironmentFolder === true) {
    return finalizarPastaAmbiente(input, deps)
  }
  return executarMigracaoAcervo(input, deps)
}
