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
  ACERVO_MANUAL_DOC_TYPE_LEGADO,
  ACERVO_MANUAL_DOC_TYPE_TENANT,
  COMPROVANTE_DESPESA_DOC_TYPE_LEGADO,
  COMPROVANTE_DESPESA_DOC_TYPE_TENANT,
  DOCUMENTO_GERADO_DOC_TYPE_LEGADO,
  DOCUMENTO_GERADO_DOC_TYPE_TENANT,
  isGoogleTenantFileMarker,
  isLegacyGoogleRoutineFile,
  LEGADO_GOOGLE_ORGS,
  MODELO_DOC_TYPE_LEGADO,
  MODELO_DOC_TYPE_TENANT,
  MODELO_VERSAO_DOC_TYPE_LEGADO,
  MODELO_VERSAO_DOC_TYPE_TENANT,
  type GoogleRoutineEnvironment,
} from './routine-switch'
import {
  downloadFromDrive,
  driveConfigFromEnv,
  ensureFolderPath,
  getAccessToken,
  getFileMetadata,
  trashOnDrive,
  uploadToDrive,
  type DriveConfig,
} from '@/lib/files/drive'
import { tenantAcervoSegments } from '@/lib/files/path'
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

export async function migrateAcervoLegadoParaTenant(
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
