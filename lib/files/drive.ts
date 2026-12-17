// Conector mínimo do Google Drive (API REST v3) para o Acervo.
// Sem SDK: token via JWT da conta de serviço (RS256, crypto nativo) e chamadas
// com fetch. Tudo roda no servidor; nenhuma credencial vai ao navegador.

import { createSign } from 'node:crypto'
import { organizationFolderCollision } from './path'

export interface DriveConfig {
  clientEmail: string
  privateKey: string
  rootFolderId: string
}

export interface DriveDeps {
  fetch: typeof fetch
  tokenUrl?: string
  apiUrl?: string
  uploadUrl?: string
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const API_URL = 'https://www.googleapis.com/drive/v3'
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3'
// Escopo completo do Drive: necessário para enxergar a pasta compartilhada
// já existente. A conta de serviço tem acesso somente a essa pasta.
const SCOPE = 'https://www.googleapis.com/auth/drive'

const deps = (d?: Partial<DriveDeps>): DriveDeps => ({
  fetch: d?.fetch ?? fetch,
  tokenUrl: d?.tokenUrl ?? TOKEN_URL,
  apiUrl: d?.apiUrl ?? API_URL,
  uploadUrl: d?.uploadUrl ?? UPLOAD_URL,
})

/** Lê as credenciais das variáveis do servidor. Sem elas, o recurso fica desligado. */
export function driveConfigFromEnv(env: NodeJS.ProcessEnv = process.env): DriveConfig | null {
  const clientEmail = env.GOOGLE_SERVICE_ACCOUNT_EMAIL
  const rootFolderId = env.GOOGLE_DRIVE_ROOT_FOLDER_ID
  const privateKey = (env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n')
  // Com OAuth de usuário, basta a pasta raiz: a conta de serviço não é necessária.
  if (oauthConfigFromEnv(env)) {
    return rootFolderId ? { clientEmail: '', privateKey: '', rootFolderId } : null
  }
  if (!clientEmail || !privateKey || !rootFolderId) return null
  return { clientEmail, privateKey: privateKey.trim(), rootFolderId }
}

export function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** JWT da conta de serviço (sem cache: o token OAuth é que é cacheado). */
export function buildAssertion(config: DriveConfig, nowMs: number = Date.now()): string {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const iat = Math.floor(nowMs / 1000)
  const claims = base64url(JSON.stringify({
    iss: config.clientEmail,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat,
    exp: iat + 3600,
  }))
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${claims}`)
  return `${header}.${claims}.${base64url(signer.sign(config.privateKey))}`
}

export interface OAuthConfig {
  clientId: string
  clientSecret: string
  refreshToken: string
}

/** OAuth de usuário real: necessário para gravar, pois conta de serviço não tem cota. */
export function oauthConfigFromEnv(env: NodeJS.ProcessEnv = process.env): OAuthConfig | null {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET
  const refreshToken = env.GOOGLE_REFRESH_TOKEN
  if (!clientId || !clientSecret || !refreshToken) return null
  return { clientId, clientSecret, refreshToken }
}

let tokenCache: { key: string; token: string; expiresAt: number } | null = null

export async function getAccessToken(
  config: DriveConfig,
  d?: Partial<DriveDeps>,
  nowMs: number = Date.now(),
  oauth: OAuthConfig | null = oauthConfigFromEnv()
): Promise<string> {
  const cacheKey = oauth ? `oauth:${oauth.clientId}` : `${config.clientEmail}:${config.rootFolderId}`
  if (tokenCache && tokenCache.key === cacheKey && tokenCache.expiresAt > nowMs + 60_000) {
    return tokenCache.token
  }
  const { fetch: f, tokenUrl } = deps(d)
  const body = oauth
    ? new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: oauth.clientId,
        client_secret: oauth.clientSecret,
        refresh_token: oauth.refreshToken,
      })
    : new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: buildAssertion(config, nowMs),
      })
  const res = await f(tokenUrl!, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok || !json?.access_token) {
    throw new Error('Falha ao autenticar no Google Drive.')
  }
  const expiresIn = Number(json.expires_in) || 3600
  tokenCache = { key: cacheKey, token: json.access_token, expiresAt: nowMs + expiresIn * 1000 }
  return json.access_token
}

/** Escapa um nome para a sintaxe de consulta do Drive (`q`). */
export function escapeQueryValue(value: string): string {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

async function driveJson(url: string, token: string, f: typeof fetch, init: RequestInit = {}): Promise<any> {
  const res = await f(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(json?.error?.message ? `Drive: ${json.error.message}` : 'Falha ao falar com o Google Drive.')
  }
  return json
}

interface DriveFolderRef {
  id: string
  name?: string
  createdTime?: string
  appProperties?: Record<string, string>
}

async function listFoldersByName(
  parentId: string,
  name: string,
  token: string,
  d?: Partial<DriveDeps>
): Promise<DriveFolderRef[]> {
  const { fetch: f, apiUrl } = deps(d)
  const q = [
    "mimeType = 'application/vnd.google-apps.folder'",
    `name = '${escapeQueryValue(name)}'`,
    `'${escapeQueryValue(parentId)}' in parents`,
    'trashed = false',
  ].join(' and ')
  const found = await driveJson(
    `${apiUrl}/files?q=${encodeURIComponent(q)}&fields=files(id,name,createdTime,appProperties)&spaces=drive&pageSize=100&orderBy=createdTime`,
    token, f
  )
  return Array.isArray(found?.files) ? found.files : []
}

async function createFolder(
  parentId: string,
  name: string,
  token: string,
  d?: Partial<DriveDeps>,
  appProperties?: Record<string, string>
): Promise<string> {
  const { fetch: f, apiUrl } = deps(d)
  const created = await driveJson(`${apiUrl}/files?fields=id`, token, f, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
      ...(appProperties ? { appProperties } : {}),
    }),
  })
  return String(created.id)
}

/** Reaproveita a pasta se já existir com o mesmo nome sob o pai; senão cria. */
export async function ensureFolder(
  parentId: string,
  name: string,
  token: string,
  d?: Partial<DriveDeps>
): Promise<string> {
  const found = await listFoldersByName(parentId, name, token, d)
  if (found.length) return String(found[0].id)
  return createFolder(parentId, name, token, d)
}

export const ORGANIZATION_FOLDER_PROPERTY = 'inovejurisOrganizationId'

/**
 * Resolve a pasta da organização sem duplicar nome no Drive.
 *
 * 1. Pasta com o nome exato marcada para esta organização: reaproveita.
 * 2. Pasta com o nome exato ainda sem marca (a que já existia, ex.:
 *    `InoveJuris Demonstração`): reaproveita e marca com o organization_id
 *    em appProperties, para a colisão futura ser comprovável.
 * 3. Sem pasta com o nome exato: cria com o nome exato, já marcada.
 * 4. Sufixo com trecho do id SOMENTE se toda pasta com o nome exato estiver
 *    marcada como de outra organização na mesma conta.
 *
 * Arquivo já gravado numa pasta com sufixo de uma rodada anterior não é
 * movido nem apagado: continua baixável pelo índice `files`
 * (drive_file_id/drive_folder_id), não pelo caminho.
 */
export async function ensureOrganizationFolder(
  parentId: string,
  organizationName: string,
  organizationId: string,
  token: string,
  d?: Partial<DriveDeps>
): Promise<{ folderId: string; folderName: string; collision: boolean }> {
  const marker = { [ORGANIZATION_FOLDER_PROPERTY]: organizationId }
  const exact = await listFoldersByName(parentId, organizationName, token, d)
  const own = exact.find(
    (folder) => folder.appProperties?.[ORGANIZATION_FOLDER_PROPERTY] === organizationId
  )
  if (own) return { folderId: String(own.id), folderName: organizationName, collision: false }

  const unmarked = exact.find(
    (folder) => !folder.appProperties?.[ORGANIZATION_FOLDER_PROPERTY]
  )
  if (unmarked) {
    // Adota a pasta existente. Marcar é o que prova a posse nas próximas
    // gravações; se o Drive recusar a marcação (ex.: pasta fora do alcance
    // de escrita do escopo), a pasta continua sendo reaproveitada — nunca
    // nasce uma segunda com sufixo por causa disso.
    const { fetch: f, apiUrl } = deps(d)
    await driveJson(`${apiUrl}/files/${encodeURIComponent(String(unmarked.id))}?fields=id`, token, f, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appProperties: marker }),
    }).catch(() => undefined)
    return { folderId: String(unmarked.id), folderName: organizationName, collision: false }
  }

  if (!exact.length) {
    const folderId = await createFolder(parentId, organizationName, token, d, marker)
    return { folderId, folderName: organizationName, collision: false }
  }

  // Colisão comprovada: o nome exato pertence a outra organização.
  for (const idLength of [8, 12, 32]) {
    const collisionName = organizationFolderCollision(organizationName, organizationId, idLength)
    const candidates = await listFoldersByName(parentId, collisionName, token, d)
    const ownCollision = candidates.find(
      (folder) => folder.appProperties?.[ORGANIZATION_FOLDER_PROPERTY] === organizationId
    )
    if (ownCollision) {
      return { folderId: String(ownCollision.id), folderName: collisionName, collision: true }
    }
    const freeCollision = candidates.find(
      (folder) => !folder.appProperties?.[ORGANIZATION_FOLDER_PROPERTY]
    )
    if (freeCollision) {
      return { folderId: String(freeCollision.id), folderName: collisionName, collision: true }
    }
    if (!candidates.length) {
      const folderId = await createFolder(parentId, collisionName, token, d, marker)
      return { folderId, folderName: collisionName, collision: true }
    }
  }
  throw new Error('Acervo: não foi possível separar a pasta da organização no Drive.')
}

export interface EnsureFolderPathOptions {
  /** Índice do segmento que é a pasta da organização dentro de `segments`. */
  organizationSegmentIndex?: number
  organizationId?: string
}

/** Garante a árvore inteira e devolve a pasta final. */
export async function ensureFolderPath(
  config: DriveConfig,
  segments: string[],
  token: string,
  d?: Partial<DriveDeps>,
  options?: EnsureFolderPathOptions
): Promise<{ folderId: string; path: string }> {
  let parent = config.rootFolderId
  const resolved: string[] = []
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]
    if (options?.organizationId && options.organizationSegmentIndex === index) {
      const organization = await ensureOrganizationFolder(
        parent, segment, options.organizationId, token, d
      )
      parent = organization.folderId
      resolved.push(organization.folderName)
    } else {
      parent = await ensureFolder(parent, segment, token, d)
      resolved.push(segment)
    }
  }
  return { folderId: parent, path: resolved.join('/') }
}

/**
 * Cria a sessão de upload resumível. O navegador envia o arquivo direto ao
 * Google usando a URL devolvida; o servidor nunca transporta os bytes.
 */
export async function createResumableSession(
  input: { folderId: string; name: string; mime: string; size: number; origin?: string },
  token: string,
  d?: Partial<DriveDeps>
): Promise<string> {
  const { fetch: f, uploadUrl } = deps(d)
  const res = await f(`${uploadUrl}/files?uploadType=resumable&fields=id,name,size,md5Checksum`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': input.mime,
      'X-Upload-Content-Length': String(input.size),
      // Sem Origin na abertura da sessão, o navegador não consegue o PUT
      // direto para o Drive (CORS); com Origin, a sessão aceita a origem.
      ...(input.origin ? { Origin: input.origin } : {}),
    },
    body: JSON.stringify({ name: input.name, mimeType: input.mime, parents: [input.folderId] }),
  })
  if (!res.ok) throw new Error('Falha ao iniciar o envio para o Drive.')
  const location = res.headers.get('location')
  if (!location) throw new Error('O Drive não devolveu a sessão de envio.')
  return location
}

/** Lê o arquivo do Drive (com suporte a Range para PDF e vídeo). */
export async function downloadFromDrive(
  fileId: string,
  token: string,
  range?: string,
  d?: Partial<DriveDeps>
): Promise<Response> {
  const { fetch: f, apiUrl } = deps(d)
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  if (range) headers.Range = range
  const res = await f(`${apiUrl}/files/${encodeURIComponent(fileId)}?alt=media`, { headers })
  if (!res.ok && res.status !== 206) throw new Error('Falha ao baixar o arquivo do Drive.')
  return res
}

/** Metadados do arquivo (usados para conferir o que o cliente diz ter enviado). */
export async function getFileMetadata(
  fileId: string,
  token: string,
  d?: Partial<DriveDeps>
): Promise<{ id: string; name?: string; size?: string; mimeType?: string; md5Checksum?: string; parents?: string[]; trashed?: boolean; webViewLink?: string }> {
  const { fetch: f, apiUrl } = deps(d)
  return driveJson(
    `${apiUrl}/files/${encodeURIComponent(fileId)}?fields=id,name,size,mimeType,md5Checksum,parents,trashed,webViewLink`,
    token,
    f
  )
}

/** Envia para a lixeira (exclusão reversível por 30 dias). */
export async function trashOnDrive(fileId: string, token: string, d?: Partial<DriveDeps>): Promise<void> {
  const { fetch: f, apiUrl } = deps(d)
  await driveJson(`${apiUrl}/files/${encodeURIComponent(fileId)}`, token, f, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  })
}

/**
 * Upload direto pelo servidor (multipart): usado quando o servidor ja tem os
 * bytes (documento gerado). Para arquivos grandes do navegador continua o
 * fluxo resumivel (createResumableSession), que nao transporta bytes aqui.
 */
export async function uploadToDrive(
  input: { folderId: string; name: string; mime: string; buffer: Buffer },
  token: string,
  d?: Partial<DriveDeps>
): Promise<{ id: string; name?: string; size?: string; mimeType?: string; webViewLink?: string }> {
  const { fetch: f, uploadUrl } = deps(d)
  const boundary = `inovejuris-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  const metadata = JSON.stringify({ name: input.name, mimeType: input.mime, parents: [input.folderId] })
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: ${input.mime}\r\n\r\n`,
    'utf8'
  )
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
  const body = Buffer.concat([head, input.buffer, tail])

  const res = await f(`${uploadUrl}/files?uploadType=multipart&fields=id,name,size,mimeType,webViewLink`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
      'Content-Length': String(body.length),
    },
    body: new Uint8Array(body),
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok || !json?.id) {
    throw new Error(json?.error?.message ? `Drive: ${json.error.message}` : 'Falha ao enviar o arquivo para o Drive.')
  }
  return json
}
