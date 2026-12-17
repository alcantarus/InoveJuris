import type { createServiceRoleClient } from './supabase-service'
import {
  ensureDefaultGoogleFolders,
  getGoogleAccessToken,
  getGoogleConnectionStatus,
  GoogleConnectionError,
  type GoogleConnectionPublic,
  type GoogleTenantScope,
} from './google/connection'
import {
  backupRoute,
  LEGADO_GOOGLE_ORGS,
  MSG_BACKUP_SEM_CONEXAO,
  type GoogleRoutineEnvironment,
  type GoogleRoutineRoute,
} from './google/routine-switch'

/**
 * Upload de backups para o Google Drive.
 *
 * Usa `fetch` nativo (sem dependencia `googleapis`) e o escopo `drive.file`:
 * o app so enxerga arquivos/pastas que ele mesmo criou.
 *
 * Migração OAuth por escritório atrás da chave GOOGLE_TENANT_BACKUP:
 * tenant listado usa somente tenant_google_connections (refresh token
 * criptografado no servidor, pasta Backups da conta dele); tenant não
 * listado só usa o legado system_settings/backup_google_drive se for uma
 * das organizações do Al, em escopo exato environment+organization_id.
 * Não há fallback global nem para qualquer outro tenant.
 */

type Supabase = ReturnType<typeof createServiceRoleClient>

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const DRIVE_API = 'https://www.googleapis.com/drive/v3'
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
const MULTIPART_LIMIT = 5 * 1024 * 1024
const DEFAULT_FOLDER_PATH = 'InoveJuris/Backups'
const DEFAULT_RETENTION_DAYS = 30
const DRIVE_FIELDS = 'id,name,size,webViewLink,createdTime,md5Checksum'

export type DriveErrorCode =
  | 'not_connected'
  | 'missing_server_config'
  | 'invalid_grant'
  | 'token_refresh_failed'
  | 'folder_failed'
  | 'upload_failed'
  | 'cleanup_failed'

export class DriveError extends Error {
  code: DriveErrorCode

  constructor(code: DriveErrorCode, message: string) {
    super(message)
    this.name = 'DriveError'
    this.code = code
  }
}

export type DriveUploadResult = {
  uploaded: boolean
  skipped: boolean
  file_id?: string
  link?: string
  size?: number
  deleted_old?: number
  cleanup_errors?: string[]
  error?: string
  route?: GoogleRoutineRoute
}

export type DriveConnectionStatus = {
  connected: boolean
  email: string | null
  connected_at: string | null
  folder: string
  folder_id?: string | null
  needsReconnect: boolean
  error?: string
  route?: GoogleRoutineRoute
}

type DriveCredentials = {
  refresh_token?: string
  access_token?: string
  expiry_date?: number
  email?: string
  connected_at?: string
  refreshed_at?: string
  revoked?: boolean
  revoked_at?: string
  /**
   * Cache dos IDs das pastas criadas pelo app (ex.: { "InoveJuris": "id",
   * "InoveJuris/Backups": "id" }). Evita que duas chamadas concorrentes criem
   * "InoveJuris (1)", "InoveJuris (2)" etc.
   */
  folders?: Record<string, string>
}

type DriveFolderRef = {
  id: string
  name: string
  createdTime?: string
  mimeType?: string
}

type SettingRow = {
  value: unknown
  environment: string
  organization_id: string | null
}

type UploadInput = {
  name: string
  buffer: Buffer
  mimeType: string
  folderId: string
}

function parseSettingValue(value: unknown): Record<string, any> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return {}
    }
  }
  return typeof value === 'object' ? (value as Record<string, any>) : {}
}

function escapeQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function folderPath(): string {
  return process.env.GOOGLE_DRIVE_BACKUP_FOLDER || DEFAULT_FOLDER_PATH
}

/** Legado: somente a linha exata environment+organization_id. Sem fallback. */
async function findDriveRow(
  supabase: Supabase,
  environment: string,
  organizationId: string | null
): Promise<SettingRow | null> {
  if (!organizationId) return null
  const { data, error } = await supabase
    .from('system_settings')
    .select('value, environment, organization_id')
    .eq('key', 'backup_google_drive')
    .eq('environment', environment)
    .eq('organization_id', organizationId)
    .order('updated_at', { ascending: false })
    .limit(1)
  if (!error && data?.[0]) return data[0] as SettingRow
  return null
}

async function updateDriveRow(
  supabase: Supabase,
  row: SettingRow,
  value: Record<string, any>
): Promise<void> {
  let query: any = supabase
    .from('system_settings')
    .update({ value, updated_at: new Date().toISOString() })
    .eq('key', 'backup_google_drive')
    .eq('environment', row.environment)
  query = row.organization_id
    ? query.eq('organization_id', row.organization_id)
    : query.is('organization_id', null)
  await query
}

/** backup_config somente no escopo exato; nunca herda de outro tenant. */
export async function loadBackupConfig(
  supabase: Supabase,
  environment: string,
  organizationId: string | null
): Promise<Record<string, any>> {
  if (!organizationId) return {}
  const { data, error } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', 'backup_config')
    .eq('environment', environment)
    .eq('organization_id', organizationId)
    .limit(1)
  if (!error && data?.[0]?.value) return parseSettingValue(data[0].value)
  return {}
}

/**
 * Mescla flags em backup_config no escopo do admin. Se a linha nao existir
 * naquele escopo, cria. Nunca toca em destinations: a escolha do usuario
 * (ativar/desativar o Drive) e soberana.
 */
export async function mergeBackupConfig(
  supabase: Supabase,
  environment: string,
  organizationId: string | null,
  patch: Record<string, any>
): Promise<Record<string, any>> {
  const current = await loadBackupConfig(supabase, environment, organizationId)
  const next = { ...current, ...patch }

  let updateQuery: any = supabase
    .from('system_settings')
    .update({ value: next, updated_at: new Date().toISOString() })
    .eq('key', 'backup_config')
    .eq('environment', environment)
  updateQuery = organizationId
    ? updateQuery.eq('organization_id', organizationId)
    : updateQuery.is('organization_id', null)

  const { data, error } = await updateQuery.select('key')
  if (!error && data && data.length > 0) return next

  const { error: insertError } = await supabase.from('system_settings').insert({
    key: 'backup_config',
    value: next,
    environment,
    organization_id: organizationId,
    updated_at: new Date().toISOString(),
  })
  if (insertError) {
    // Nao falha a verificacao por causa da escrita do flag; o status ainda e
    // valido para a UI.
    console.warn('[google-drive] Falha ao gravar backup_config:', insertError.message)
  }
  return next
}

export async function getDriveAccessToken(
  supabase: Supabase,
  environment: string,
  organizationId: string | null
): Promise<{ token: string; credentials: DriveCredentials; row: SettingRow }> {
  const row = await findDriveRow(supabase, environment, organizationId)
  if (!row) {
    throw new DriveError(
      'not_connected',
      'Google Drive nao conectado. Conecte em Configuracoes > Gestao de Dados & Backup > Destinos.'
    )
  }

  const credentials = parseSettingValue(row.value) as DriveCredentials
  if (credentials.revoked) {
    throw new DriveError(
      'invalid_grant',
      'Google Drive desconectado (token revogado). Reconecte em Configuracoes > Backup > Destinos.'
    )
  }

  if (
    credentials.access_token &&
    Number(credentials.expiry_date) > Date.now() + 60_000
  ) {
    return { token: credentials.access_token, credentials, row }
  }

  if (!credentials.refresh_token) {
    throw new DriveError(
      'invalid_grant',
      'Refresh token do Google Drive ausente. Reconecte em Configuracoes > Backup > Destinos.'
    )
  }

  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    throw new DriveError(
      'missing_server_config',
      'GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET nao configurados no servidor.'
    )
  }

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: credentials.refresh_token,
      grant_type: 'refresh_token',
    }),
  })
  const data = await res.json().catch(() => ({}))

  if (!res.ok) {
    if (data?.error === 'invalid_grant') {
      await updateDriveRow(supabase, row, {
        ...credentials,
        revoked: true,
        revoked_at: new Date().toISOString(),
      })
      throw new DriveError(
        'invalid_grant',
        'Token do Google Drive expirado ou revogado. Reconecte em Configuracoes > Backup > Destinos.'
      )
    }
    throw new DriveError(
      'token_refresh_failed',
      data?.error_description || data?.error || `Falha ao renovar token (HTTP ${res.status}).`
    )
  }
  if (!data?.access_token) {
    throw new DriveError('token_refresh_failed', 'Google nao retornou access_token.')
  }

  const next: DriveCredentials = {
    ...credentials,
    access_token: data.access_token,
    expiry_date: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    refreshed_at: new Date().toISOString(),
    revoked: false,
  }
  await updateDriveRow(supabase, row, next as Record<string, any>)

  return { token: String(data.access_token), credentials: next, row }
}

export interface BackupDriveDeps {
  env?: NodeJS.ProcessEnv
  getStatus?: (scope: GoogleTenantScope) => Promise<GoogleConnectionPublic>
  ensureFolders?: (
    scope: GoogleTenantScope,
    actorId: number
  ) => Promise<GoogleConnectionPublic>
  getTenantToken?: (scope: GoogleTenantScope) => Promise<string>
}

export interface ResolvedBackupDrive {
  route: 'tenant' | 'legado'
  environment: GoogleRoutineEnvironment
  organizationId: string
  token: string
  email: string | null
  connectedAt: string | null
  folder: string
  folderId: string
  /** Cache legado a persistir quando a consolidação trocar a canônica. */
  persistLegacyFolders?: (folders: Record<string, string>) => Promise<void>
  legacyCredentials?: DriveCredentials
}

/**
 * Resolução única do Backup (web e agente local via broker no servidor).
 * `allowLegacyGlobal` existe só para o agente DR histórico sem organização
 * na agenda: ele é mapeado explicitamente para a organização do Al daquele
 * ambiente — nunca para "qualquer linha" nem outro escritório. Tenant de
 * outro escritório precisa informar a própria organização.
 */
export async function resolveBackupDriveAccess(
  supabase: Supabase,
  environmentInput: string,
  organizationIdInput: string | null,
  actorId = 0,
  options: { allowLegacyGlobal?: boolean; deps?: BackupDriveDeps } = {}
): Promise<ResolvedBackupDrive> {
  const environment: GoogleRoutineEnvironment =
    environmentInput === 'test' ? 'test' : 'production'
  const organizationId =
    organizationIdInput ||
    (options.allowLegacyGlobal ? LEGADO_GOOGLE_ORGS[environment] : null)
  if (!organizationId) {
    throw new DriveError('not_connected', MSG_BACKUP_SEM_CONEXAO)
  }
  const scope = { environment, organizationId }
  const route = backupRoute(scope, options.deps?.env ?? process.env)
  if (route === 'bloqueado') {
    throw new DriveError('not_connected', MSG_BACKUP_SEM_CONEXAO)
  }

  if (route === 'tenant') {
    const getStatus = options.deps?.getStatus ?? getGoogleConnectionStatus
    const ensureFolders =
      options.deps?.ensureFolders ??
      ((sc: GoogleTenantScope, actor: number) =>
        ensureDefaultGoogleFolders(sc, actor, {}, 'backup'))
    const getTenantToken = options.deps?.getTenantToken ?? getGoogleAccessToken
    try {
      let status = await getStatus(scope)
      if (!status.connected) {
        throw new DriveError('not_connected', MSG_BACKUP_SEM_CONEXAO)
      }
      if (!status.backupFolderId || status.backupFolderName === 'InoveJuris/Backup') {
        status = await ensureFolders(scope, actorId)
      }
      if (!status.backupFolderId) {
        throw new DriveError('not_connected', MSG_BACKUP_SEM_CONEXAO)
      }
      return {
        route,
        environment,
        organizationId,
        token: await getTenantToken(scope),
        email: status.googleAccountEmail,
        connectedAt: status.connectedAt,
        folder: status.backupFolderName || DEFAULT_FOLDER_PATH,
        folderId: status.backupFolderId,
      }
    } catch (error) {
      if (error instanceof DriveError) throw error
      if (error instanceof GoogleConnectionError) {
        throw new DriveError(
          error.code === 'not_connected' || error.code === 'needs_reconnect'
            ? 'not_connected'
            : 'token_refresh_failed',
          error.message
        )
      }
      throw error
    }
  }

  const access = await getDriveAccessToken(supabase, environment, organizationId)
  const { folderId, folders } = await ensureBackupFolderCached(
    access.token,
    access.credentials,
    folderPath()
  )
  const credentials = { ...access.credentials, folders }
  if (JSON.stringify(folders) !== JSON.stringify(access.credentials.folders || {})) {
    await updateDriveRow(supabase, access.row, credentials)
  }
  return {
    route,
    environment,
    organizationId,
    token: access.token,
    email: access.credentials.email || null,
    connectedAt: access.credentials.connected_at || null,
    folder: folderPath(),
    folderId,
    legacyCredentials: credentials,
    persistLegacyFolders: async (nextFolders) => {
      await updateDriveRow(supabase, access.row, {
        ...credentials,
        folders: nextFolders,
      })
    },
  }
}


async function driveJson(
  token: string,
  url: string,
  init?: RequestInit
): Promise<any> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new DriveError(
      'folder_failed',
      data?.error?.message || `Falha no Google Drive (HTTP ${res.status}).`
    )
  }
  return data
}

/**
 * Lista TODAS as pastas com o mesmo nome no pai informado, da mais antiga para
 * a mais nova. Antes usavamos pageSize=1 sem ordenacao, o que escolhia uma
 * pasta diferente a cada chamada quando existiam duplicatas.
 */
async function listFolders(
  token: string,
  name: string,
  parentId?: string
): Promise<DriveFolderRef[]> {
  const parts = [
    `name='${escapeQuery(name)}'`,
    `mimeType='${FOLDER_MIME}'`,
    'trashed=false',
    parentId ? `'${escapeQuery(parentId)}' in parents` : `'root' in parents`,
  ]

  const url = new URL(`${DRIVE_API}/files`)
  url.searchParams.set('q', parts.join(' and '))
  url.searchParams.set('spaces', 'drive')
  url.searchParams.set('pageSize', '100')
  url.searchParams.set('orderBy', 'createdTime')
  url.searchParams.set('fields', 'files(id,name,createdTime,mimeType)')
  url.searchParams.set('supportsAllDrives', 'true')
  url.searchParams.set('includeItemsFromAllDrives', 'true')

  const data = await driveJson(token, url.toString())
  return Array.isArray(data?.files) ? (data.files as DriveFolderRef[]) : []
}

async function verifyFolder(token: string, id: string): Promise<boolean> {
  try {
    const url = new URL(`${DRIVE_API}/files/${encodeURIComponent(id)}`)
    url.searchParams.set('fields', 'id,name,mimeType,trashed')
    url.searchParams.set('supportsAllDrives', 'true')
    const data = await driveJson(token, url.toString())
    return data?.id === id && data?.mimeType === FOLDER_MIME && !data?.trashed
  } catch {
    return false
  }
}

async function createFolder(
  token: string,
  name: string,
  parentId?: string
): Promise<string> {
  const url = new URL(`${DRIVE_API}/files`)
  url.searchParams.set('fields', 'id,name')
  url.searchParams.set('supportsAllDrives', 'true')

  const data = await driveJson(token, url.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      name,
      mimeType: FOLDER_MIME,
      ...(parentId ? { parents: [parentId] } : {}),
      appProperties: { inovejuris: 'backup-folder' },
    }),
  })
  if (!data?.id) {
    throw new DriveError('folder_failed', `Falha ao criar a pasta ${name}.`)
  }
  return String(data.id)
}

/**
 * Resolve uma pasta: usa o ID em cache se ainda for valido; senao procura a
 * mais antiga com o mesmo nome/pai; senao cria. Apos criar, reconsulta para
 * escolher a mais antiga caso outra instancia tenha criado junto.
 */
async function resolveFolder(
  token: string,
  name: string,
  parentId: string | undefined,
  cachedId: string | undefined
): Promise<string> {
  if (cachedId && (await verifyFolder(token, cachedId))) return cachedId

  const folders = await listFolders(token, name, parentId)
  if (folders.length > 0) return String(folders[0].id)

  const created = await createFolder(token, name, parentId)
  const after = await listFolders(token, name, parentId)
  return after.length > 0 ? String(after[0].id) : created
}

/**
 * Garante a arvore de pastas usando o cache de IDs em `backup_google_drive`.
 * Devolve tambem o mapa atualizado para ser persistido.
 */
export async function ensureBackupFolderCached(
  token: string,
  credentials: DriveCredentials,
  pathString = folderPath()
): Promise<{ folderId: string; folders: Record<string, string> }> {
  const segments = pathString
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean)

  if (segments.length === 0) {
    throw new DriveError('folder_failed', 'GOOGLE_DRIVE_BACKUP_FOLDER vazio.')
  }

  const folders = { ...(credentials.folders || {}) }
  let parentId: string | undefined
  let key = ''

  for (const segment of segments) {
    key = key ? `${key}/${segment}` : segment
    const resolved = await resolveFolder(token, segment, parentId, folders[key])
    folders[key] = resolved
    parentId = resolved
  }

  return { folderId: parentId as string, folders }
}

/** Compatibilidade: garante a arvore sem persistir o cache. */
export async function ensureBackupFolder(
  token: string,
  pathString = folderPath()
): Promise<string> {
  const { folderId } = await ensureBackupFolderCached(token, {}, pathString)
  return folderId
}

async function listChildren(
  token: string,
  parentId: string
): Promise<DriveFolderRef[]> {
  const out: DriveFolderRef[] = []
  let pageToken: string | undefined

  for (let page = 0; page < 20; page++) {
    const url = new URL(`${DRIVE_API}/files`)
    url.searchParams.set(
      'q',
      `'${escapeQuery(parentId)}' in parents and trashed=false`
    )
    url.searchParams.set('pageSize', '100')
    url.searchParams.set('fields', 'files(id,name,mimeType),nextPageToken')
    url.searchParams.set('supportsAllDrives', 'true')
    if (pageToken) url.searchParams.set('pageToken', pageToken)

    const data = await driveJson(token, url.toString())
    out.push(...((data?.files || []) as DriveFolderRef[]))
    pageToken = data?.nextPageToken
    if (!pageToken) break
  }

  return out
}

async function moveDriveItem(
  token: string,
  fileId: string,
  addParents: string,
  removeParents: string
): Promise<void> {
  const url = new URL(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`)
  url.searchParams.set('addParents', addParents)
  url.searchParams.set('removeParents', removeParents)
  url.searchParams.set('fields', 'id,parents')
  url.searchParams.set('supportsAllDrives', 'true')
  await driveJson(token, url.toString(), { method: 'PATCH' })
}

async function trashDriveItem(token: string, fileId: string): Promise<void> {
  const url = new URL(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`)
  url.searchParams.set('supportsAllDrives', 'true')
  await driveJson(token, url.toString(), { method: 'DELETE' })
}

export type DriveFolderRepairResult = {
  repaired: boolean
  mergedFiles: number
  trashedFolders: number
  canonicalFolderId: string
  errors: string[]
  route?: GoogleRoutineRoute
}

/**
 * Consolida pastas duplicadas: escolhe a `InoveJuris` mais antiga, move os
 * arquivos das `Backups` duplicadas para a canonica e remove as duplicatas
 * vazias. Operacao best-effort: devolve os erros sem lancar.
 */
export async function repairDriveFolders(
  supabase: Supabase,
  environment: string,
  organizationId: string | null,
  actorId = 0,
  options: { allowLegacyGlobal?: boolean; deps?: BackupDriveDeps } = {}
): Promise<DriveFolderRepairResult> {
  const result: DriveFolderRepairResult = {
    repaired: false,
    mergedFiles: 0,
    trashedFolders: 0,
    canonicalFolderId: '',
    errors: [],
  }

  try {
    const access = await resolveBackupDriveAccess(
      supabase,
      environment,
      organizationId,
      actorId,
      options
    )
    result.route = access.route
    const { token } = access
    // Pasta escolhida pelo escritório fora do padrão não é consolidada.
    if (access.route === 'tenant' && access.folder !== DEFAULT_FOLDER_PATH) {
      result.canonicalFolderId = access.folderId
      result.repaired = await verifyFolder(token, access.folderId)
      if (!result.repaired) result.errors.push('Pasta de backup escolhida não foi encontrada na conta conectada.')
      return result
    }
    const roots = await listFolders(token, 'InoveJuris')

    if (roots.length === 0) {
      result.canonicalFolderId = access.folderId
      result.repaired = true
      return result
    }

    const isBackupName = (name: string) =>
      name === 'Backups' || /^Backups \(\d+\)$/.test(name)

    // Coleta todas as pastas de backup em todas as raizes InoveJuris, incluindo
    // duplicatas nomeadas como "Backups (1)".
    const allBackups: Array<{ root: DriveFolderRef; folder: DriveFolderRef }> = []
    for (const root of roots) {
      const children = await listChildren(token, root.id)
      for (const child of children) {
        if (child.mimeType === FOLDER_MIME && isBackupName(String(child.name || ''))) {
          allBackups.push({ root, folder: child })
        }
      }
    }

    // Canonica: prefere a mais antiga chamada exatamente "Backups"; senao a
    // mais antiga entre as variantes.
    let canonical = roots[0]
    let canonicalBackups: string | undefined
    const exact = allBackups.filter((b) => b.folder.name === 'Backups')
    const pick =
      allBackups.find((b) => String(b.folder.id) === access.folderId) ||
      (exact.length > 0 ? exact : allBackups)[0]
    if (pick) {
      canonical = pick.root
      canonicalBackups = String(pick.folder.id)
    }

    if (!canonicalBackups) {
      canonicalBackups = await createFolder(token, 'Backups', canonical.id)
    }

    for (const { root, folder } of allBackups) {
      if (folder.id === canonicalBackups) continue

      const children = await listChildren(token, folder.id)
      for (const child of children) {
        try {
          await moveDriveItem(token, child.id, canonicalBackups, folder.id)
          result.mergedFiles += 1
        } catch (moveError) {
          result.errors.push(
            `${child.name || child.id}: ${
              moveError instanceof Error ? moveError.message : 'falha ao mover'
            }`
          )
        }
      }

      const remaining = await listChildren(token, folder.id)
      if (remaining.length === 0) {
        try {
          await trashDriveItem(token, folder.id)
          result.trashedFolders += 1
        } catch (trashError) {
          result.errors.push(
            trashError instanceof Error ? trashError.message : 'falha ao remover Backups'
          )
        }
      }
    }

    // Remove raizes InoveJuris vazias (exceto a canonica).
    for (const root of roots) {
      if (root.id === canonical.id) continue
      const rootChildren = await listChildren(token, root.id)
      if (rootChildren.length === 0) {
        try {
          await trashDriveItem(token, root.id)
          result.trashedFolders += 1
        } catch (trashError) {
          result.errors.push(
            trashError instanceof Error ? trashError.message : 'falha ao remover InoveJuris'
          )
        }
      }
    }

    if (access.route === 'legado' && access.persistLegacyFolders) {
      const folders = { ...(access.legacyCredentials?.folders || {}) }
      const segments = folderPath()
        .split('/')
        .map((segment) => segment.trim())
        .filter(Boolean)
      folders[segments[0]] = canonical.id
      folders[segments.join('/')] = canonicalBackups
      await access.persistLegacyFolders(folders)
    }

    result.canonicalFolderId = canonicalBackups
    result.repaired = true
    return result
  } catch (error) {
    result.errors.push(
      error instanceof Error ? error.message : 'Falha ao reparar as pastas do Drive.'
    )
    return result
  }
}

/**
 * Verificacao real da conexao pela rota da chave: tenant confere a conta
 * do escritório e a pasta Backups dela; legado confere a linha exata.
 * Nunca lanca: devolve o estado para a UI.
 */
export async function getDriveConnectionStatus(
  supabase: Supabase,
  environment: string,
  organizationId: string | null,
  actorId = 0,
  deps: BackupDriveDeps = {}
): Promise<DriveConnectionStatus> {
  const env: GoogleRoutineEnvironment =
    environment === 'test' ? 'test' : 'production'
  const route = organizationId
    ? backupRoute({ environment: env, organizationId }, deps.env ?? process.env)
    : 'bloqueado'
  try {
    const access = await resolveBackupDriveAccess(
      supabase,
      environment,
      organizationId,
      actorId,
      { deps }
    )
    const folderOk = await verifyFolder(access.token, access.folderId)
    return {
      connected: folderOk,
      email: access.email,
      connected_at: access.connectedAt,
      folder: access.folder,
      folder_id: access.folderId,
      needsReconnect: !folderOk,
      error: folderOk
        ? undefined
        : 'Pasta de backup não encontrada na conta conectada.',
      route: access.route,
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Falha ao verificar o Google Drive.'
    return {
      connected: false,
      email: null,
      connected_at: null,
      folder: DEFAULT_FOLDER_PATH,
      needsReconnect: true,
      error: message,
      route,
    }
  }
}

export async function uploadToDrive(
  token: string,
  input: UploadInput
): Promise<{ id: string; link?: string; size: number; md5Checksum?: string }> {
  const metadata = { name: input.name, parents: [input.folderId] }

  if (input.buffer.length <= MULTIPART_LIMIT) {
    const boundary = `inovejuris-${Date.now()}-${Math.random().toString(16).slice(2)}`
    const head = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\nContent-Type: ${input.mimeType}\r\n\r\n`,
      'utf8'
    )
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
    const body = Buffer.concat([head, input.buffer, tail])

    const res = await fetch(
      `${DRIVE_UPLOAD}/files?uploadType=multipart&fields=${encodeURIComponent(DRIVE_FIELDS)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: body as any,
      }
    )
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data?.id) {
      throw new DriveError(
        'upload_failed',
        data?.error?.message || `Falha no upload ao Drive (HTTP ${res.status}).`
      )
    }
    return {
      id: String(data.id),
      link: data.webViewLink,
      size: Number(data.size) || input.buffer.length,
      md5Checksum: data.md5Checksum,
    }
  }

  const initRes = await fetch(
    `${DRIVE_UPLOAD}/files?uploadType=resumable&fields=${encodeURIComponent(DRIVE_FIELDS)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': input.mimeType,
        'X-Upload-Content-Length': String(input.buffer.length),
      },
      body: JSON.stringify(metadata),
    }
  )
  const initData = await initRes.json().catch(() => ({}))
  if (!initRes.ok) {
    throw new DriveError(
      'upload_failed',
      initData?.error?.message || `Falha ao iniciar upload resumable (HTTP ${initRes.status}).`
    )
  }

  const location = initRes.headers.get('location')
  if (!location) {
    throw new DriveError('upload_failed', 'Google Drive nao retornou a URL de upload resumable.')
  }

  const res = await fetch(location, {
    method: 'PUT',
    headers: {
      'Content-Type': input.mimeType,
      'Content-Length': String(input.buffer.length),
    },
    body: input.buffer as any,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.id) {
    throw new DriveError(
      'upload_failed',
      data?.error?.message || `Falha no upload resumable (HTTP ${res.status}).`
    )
  }
  return {
    id: String(data.id),
    link: data.webViewLink,
    size: Number(data.size) || input.buffer.length,
    md5Checksum: data.md5Checksum,
  }
}

export type DriveTestResult = {
  ok: boolean
  folder: string
  folder_id?: string
  email?: string | null
  file_id?: string
  link?: string
  deleted?: boolean
  error?: string
  code?: string
  route?: GoogleRoutineRoute
}

/**
 * Teste real de escrita no Drive: sobe um arquivo pequeno, confere que ele
 * existe e o remove em seguida. Nao mexe nos backups existentes.
 */
export async function testDriveUpload(
  supabase: Supabase,
  environment: string,
  organizationId: string | null,
  actorId = 0,
  deps: BackupDriveDeps = {}
): Promise<DriveTestResult> {
  try {
    const access = await resolveBackupDriveAccess(
      supabase,
      environment,
      organizationId,
      actorId,
      { deps }
    )
    const { token, folderId } = access

    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const uploaded = await uploadToDrive(token, {
      name: `teste-conexao-${stamp}.txt`,
      buffer: Buffer.from(
        `InoveJuris backup test\n${new Date().toISOString()}\n`,
        'utf8'
      ),
      mimeType: 'text/plain',
      folderId,
    })

    let deleted = false
    try {
      const del = await fetch(
        `${DRIVE_API}/files/${encodeURIComponent(uploaded.id)}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
      )
      deleted = del.ok
    } catch {
      deleted = false
    }

    return {
      ok: true,
      folder: access.folder,
      folder_id: folderId,
      email: access.email,
      file_id: uploaded.id,
      link: uploaded.link,
      deleted,
      route: access.route,
    }
  } catch (error) {
    if (error instanceof DriveError) {
      return { ok: false, folder: DEFAULT_FOLDER_PATH, error: error.message, code: error.code }
    }
    return {
      ok: false,
      folder: DEFAULT_FOLDER_PATH,
      error: error instanceof Error ? error.message : 'Falha no teste do Google Drive.',
    }
  }
}

/**
 * Remove backups antigos da pasta. Usa `createdTime` e apenas arquivos com
 * prefixo `backup-` (o escopo drive.file ja limita ao que o app criou).
 */
export async function cleanupOldDriveBackups(
  token: string,
  folderId: string,
  retentionDays: number
): Promise<{ deleted: number; errors: string[] }> {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
    return { deleted: 0, errors: [] }
  }

  const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString()
  const query = [
    `'${escapeQuery(folderId)}' in parents`,
    'trashed=false',
    `name contains 'backup-'`,
    `createdTime < '${cutoff}'`,
  ].join(' and ')

  const errors: string[] = []
  let deleted = 0
  let pageToken: string | undefined

  for (let page = 0; page < 20; page++) {
    const url = new URL(`${DRIVE_API}/files`)
    url.searchParams.set('q', query)
    url.searchParams.set('fields', 'files(id,name,createdTime),nextPageToken')
    url.searchParams.set('pageSize', '100')
    if (pageToken) url.searchParams.set('pageToken', pageToken)

    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      errors.push(data?.error?.message || `Falha ao listar backups antigos (HTTP ${res.status}).`)
      break
    }

    for (const file of data?.files || []) {
      if (!file?.id) continue
      const del = await fetch(`${DRIVE_API}/files/${encodeURIComponent(file.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (del.ok) {
        deleted += 1
      } else {
        const err = await del.json().catch(() => ({}))
        errors.push(`${file.name || file.id}: ${err?.error?.message || `HTTP ${del.status}`}`)
      }
    }

    pageToken = data?.nextPageToken
    if (!pageToken) break
  }

  return { deleted, errors }
}

export type UploadBackupOptions = {
  environment: string
  organizationId: string | null
  fileName: string
  buffer: Buffer
  contentType: string
  retentionDays?: number
  /** Ignorado na rota tenant: a pasta é a Backups da conexão do escritório. */
  folderPath?: string
  actorId?: number
  allowLegacyGlobal?: boolean
  deps?: BackupDriveDeps
}

/** Orquestra token -> pastas -> upload -> limpeza. Nunca lanca: devolve o resultado. */
export async function uploadBackupToDrive(
  supabase: Supabase,
  options: UploadBackupOptions
): Promise<DriveUploadResult> {
  try {
    const access = await resolveBackupDriveAccess(
      supabase,
      options.environment,
      options.organizationId,
      options.actorId ?? 0,
      { allowLegacyGlobal: options.allowLegacyGlobal, deps: options.deps }
    )
    const { token, folderId } = access
    const uploaded = await uploadToDrive(token, {
      name: options.fileName,
      buffer: options.buffer,
      mimeType: options.contentType,
      folderId,
    })

    let deleted = 0
    const cleanupErrors: string[] = []
    const retentionDays = options.retentionDays ?? DEFAULT_RETENTION_DAYS
    if (retentionDays > 0) {
      // A limpeza e best-effort: se falhar, o upload continua valido.
      try {
        const cleanup = await cleanupOldDriveBackups(token, folderId, retentionDays)
        deleted = cleanup.deleted
        cleanupErrors.push(...cleanup.errors)
      } catch (cleanupError) {
        cleanupErrors.push(
          cleanupError instanceof Error ? cleanupError.message : 'falha na limpeza do Drive'
        )
      }
    }

    return {
      uploaded: true,
      skipped: false,
      file_id: uploaded.id,
      link: uploaded.link,
      size: uploaded.size,
      deleted_old: deleted,
      cleanup_errors: cleanupErrors,
      route: access.route,
    }
  } catch (error) {
    if (error instanceof DriveError) {
      return {
        uploaded: false,
        skipped: error.code === 'not_connected',
        error: error.message,
      }
    }
    return {
      uploaded: false,
      skipped: false,
      error: error instanceof Error ? error.message : 'Falha desconhecida no Google Drive.',
    }
  }
}

/** Sufixo estavel em backup_logs (a tabela nao tem colunas de Drive). */
export function driveLogSuffix(result: DriveUploadResult): string {
  if (result.uploaded) {
    const cleanup = result.deleted_old ? ` | drive_removed=${result.deleted_old}` : ''
    return ` | drive=ok | drive_url=${result.link || ''}${cleanup}`
  }
  if (result.skipped) return ' | drive=skipped'
  return ` | drive=failed ${result.error || ''}`.trimEnd()
}

export interface BackupDriveFileRef {
  id: string
  name: string
  size: number | null
  md5Checksum: string | null
  createdTime: string | null
  webViewLink: string | null
}

/** Lista arquivos da pasta Backups resolvida (reconciliação do agente). */
export async function listBackupDriveFiles(
  token: string,
  folderId: string
): Promise<BackupDriveFileRef[]> {
  const out: BackupDriveFileRef[] = []
  let pageToken: string | undefined
  for (let page = 0; page < 20; page++) {
    const url = new URL(`${DRIVE_API}/files`)
    url.searchParams.set(
      'q',
      `'${escapeQuery(folderId)}' in parents and trashed=false`
    )
    url.searchParams.set('pageSize', '100')
    url.searchParams.set(
      'fields',
      'files(id,name,size,md5Checksum,createdTime,webViewLink),nextPageToken'
    )
    url.searchParams.set('supportsAllDrives', 'true')
    if (pageToken) url.searchParams.set('pageToken', pageToken)
    const data = await driveJson(token, url.toString())
    for (const file of data?.files || []) {
      if (!file?.id || !file?.name) continue
      out.push({
        id: String(file.id),
        name: String(file.name),
        size: file.size == null ? null : Number(file.size),
        md5Checksum: file.md5Checksum ? String(file.md5Checksum) : null,
        createdTime: file.createdTime ? String(file.createdTime) : null,
        webViewLink: file.webViewLink ? String(file.webViewLink) : null,
      })
    }
    pageToken = data?.nextPageToken
    if (!pageToken) break
  }
  return out
}

/**
 * Sessão resumível por arquivo para o agente local: o servidor resolve a
 * conta/pasta e devolve só a URL-capability; refresh/access token nunca
 * chegam ao agente. O PUT dos bytes vai direto ao Google.
 */
export async function createBackupUploadSession(
  token: string,
  input: { name: string; size: number; mimeType: string; folderId: string }
): Promise<string> {
  const url = new URL(`${DRIVE_UPLOAD}/files`)
  url.searchParams.set('uploadType', 'resumable')
  url.searchParams.set('fields', DRIVE_FIELDS)
  url.searchParams.set('supportsAllDrives', 'true')
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': input.mimeType,
      'X-Upload-Content-Length': String(input.size),
    },
    body: JSON.stringify({
      name: input.name,
      parents: [input.folderId],
      appProperties: { inovejuris: 'backup-agent' },
    }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new DriveError(
      'upload_failed',
      data?.error?.message || `Falha ao criar sessão de upload (HTTP ${res.status}).`
    )
  }
  const location = res.headers.get('location')
  if (!location) {
    throw new DriveError('upload_failed', 'Google Drive não retornou a URL de upload.')
  }
  return location
}

function carimboBackup(nome: string): string | null {
  const match = String(nome).match(
    /^backup-(\d{2}-\d{2}-\d{4}-\d{2}-\d{2})-/
  )
  return match ? match[1] : null
}

function dataCarimboBackup(carimbo: string): Date | null {
  const match = carimbo.match(/^(\d{2})-(\d{2})-(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const [, dd, mm, yyyy, hh, min] = match
  return new Date(`${yyyy}-${mm}-${dd}T${hh}:${min}:00-03:00`)
}

/**
 * Retenção executada pelo servidor (agente não apaga no Drive):
 * GFS 7 diários/4 semanais/12 mensais por carimbo, ou por dias.
 * Conjunto mais recente sempre preservado.
 */
export async function cleanupBackupDriveRetention(
  token: string,
  folderId: string,
  input: { mode: 'gfs' | 'days'; retentionDays?: number }
): Promise<{ deleted: number; errors: string[]; kept?: number; groups?: number }> {
  if (input.mode === 'days') {
    return cleanupOldDriveBackups(token, folderId, input.retentionDays ?? 30)
  }
  const arquivos = await listBackupDriveFiles(token, folderId)
  const grupos = new Map<string, { carimbo: string; data: Date; arquivos: BackupDriveFileRef[] }>()
  for (const arquivo of arquivos) {
    const carimbo = carimboBackup(arquivo.name)
    if (!carimbo) continue
    const data = dataCarimboBackup(carimbo)
    if (!data) continue
    if (!grupos.has(carimbo)) grupos.set(carimbo, { carimbo, data, arquivos: [] })
    grupos.get(carimbo)!.arquivos.push(arquivo)
  }
  const ordenados = [...grupos.values()].sort(
    (a, b) => b.data.getTime() - a.data.getTime()
  )
  const manter = new Set<string>()
  if (ordenados[0]) manter.add(ordenados[0].carimbo)
  const semana = new Set<string>()
  const mes = new Set<string>()
  ordenados.forEach((grupo, indice) => {
    if (indice < 7) manter.add(grupo.carimbo)
    const anoSemana = `${grupo.data.getFullYear()}-W${Math.ceil(
      (grupo.data.getTime() - new Date(grupo.data.getFullYear(), 0, 1).getTime()) /
        (7 * 86_400_000)
    )}`
    if (semana.size < 4 && !semana.has(anoSemana)) {
      semana.add(anoSemana)
      manter.add(grupo.carimbo)
    }
    const anoMes = `${grupo.data.getFullYear()}-${grupo.data.getMonth()}`
    if (mes.size < 12 && !mes.has(anoMes)) {
      mes.add(anoMes)
      manter.add(grupo.carimbo)
    }
  })
  let deleted = 0
  const errors: string[] = []
  for (const grupo of ordenados) {
    if (manter.has(grupo.carimbo)) continue
    for (const arquivo of grupo.arquivos) {
      try {
        await trashDriveItem(token, arquivo.id)
        deleted += 1
      } catch (error) {
        errors.push(
          `${arquivo.name}: ${error instanceof Error ? error.message : 'falha ao remover'}`
        )
      }
    }
  }
  return { deleted, errors, kept: manter.size, groups: ordenados.length }
}
