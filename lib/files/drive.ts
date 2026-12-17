// Conector mínimo do Google Drive (API REST v3) para o Acervo.
// Sem SDK: token via JWT da conta de serviço (RS256, crypto nativo) e chamadas
// com fetch. Tudo roda no servidor; nenhuma credencial vai ao navegador.

import { createHash, createSign } from 'node:crypto'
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
  parents?: string[]
  trashed?: boolean
  mimeType?: string
}

export const FOLDER_MARKER_PROPERTY = 'inovejurisFolderKey'

/**
 * Chave de comparação de nome de pasta: acento, caixa, forma Unicode
 * (NFC/NFD) e espaços não podem fazer nascer uma segunda pasta
 * "Produção"/"Producao"/"PRODUÇÃO" sob o mesmo pai. A busca antiga era
 * `name = 'Produção'` exata no índice do Drive: qualquer variante (ou
 * atraso de indexação) devolvia vazio e o código criava outra pasta.
 */
export function folderNameKey(name: string): string {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export const DRIVE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder'

/** Filho direto de uma pasta, com os metadados que a resolução usa. */
export interface DriveChild {
  id: string
  name?: string
  mimeType?: string
  parents?: string[]
  trashed?: boolean
  appProperties?: Record<string, string>
  createdTime?: string
  size?: string
}

/**
 * Lista TODOS os filhos diretos visíveis ao token (pastas e arquivos),
 * paginado, sem filtrar por nome. É a base do inventário recursivo da
 * finalização da pasta de ambiente e da resolução de pastas abaixo.
 * Com o escopo drive.file o Google só devolve o que o próprio app criou
 * (ou o que foi aberto com ele): pasta criada pelo cliente OAuth legado
 * ou à mão no Drive simplesmente não aparece aqui — é a causa da
 * "Produção (1)" de 17/12/2026. Por isso a resolução abaixo é
 * determinística sobre o que é visível (marcador > nome exato > nome
 * normalizado > mais antiga) e o cache de IDs por escopo
 * (lib/google/folder-cache.ts) evita depender desta busca a cada upload.
 */
export async function listDriveChildren(
  parentId: string,
  token: string,
  d?: Partial<DriveDeps>
): Promise<DriveChild[]> {
  const { fetch: f, apiUrl } = deps(d)
  const q = [
    `'${escapeQueryValue(parentId)}' in parents`,
    'trashed = false',
  ].join(' and ')
  const out: DriveChild[] = []
  let pageToken = ''
  do {
    const url =
      `${apiUrl}/files?q=${encodeURIComponent(q)}` +
      `&fields=nextPageToken,files(id,name,createdTime,appProperties,parents,trashed,mimeType,size)` +
      `&spaces=drive&pageSize=1000&orderBy=createdTime` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '')
    const found = await driveJson(url, token, f)
    if (Array.isArray(found?.files)) out.push(...found.files)
    pageToken = typeof found?.nextPageToken === 'string' ? found.nextPageToken : ''
  } while (pageToken)
  return out.filter((filho) => filho.id && !filho.trashed)
}

/** Só as pastas filhas visíveis ao token, sem filtrar por nome. */
async function listChildFolders(
  parentId: string,
  token: string,
  d?: Partial<DriveDeps>
): Promise<DriveFolderRef[]> {
  const filhos = await listDriveChildren(parentId, token, d)
  // A API real sempre devolve mimeType (campo pedido); ausente só em
  // resposta parcial, tratada como pasta para não duplicar a existente.
  return filhos.filter(
    (filho) => !filho.mimeType || filho.mimeType === DRIVE_FOLDER_MIME_TYPE
  )
}

/**
 * Renomeia um arquivo/pasta e confere o nome devolvido pelo Drive.
 * Nome que não volta exatamente como pedido (NFC) é falha, nunca
 * sucesso silencioso: a pasta de ambiente tem de se chamar exatamente
 * Produção/Homologação (ou o nome de arquivo legado, na finalização).
 */
export async function renameDriveFile(
  fileId: string,
  name: string,
  token: string,
  d?: Partial<DriveDeps>
): Promise<DriveChild> {
  const { fetch: f, apiUrl } = deps(d)
  const nomeExato = name.normalize('NFC')
  const atualizado = await driveJson(
    `${apiUrl}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,parents,trashed,appProperties`,
    token,
    f,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nomeExato }),
    }
  )
  if (
    !atualizado?.id ||
    String(atualizado.id) !== fileId ||
    String(atualizado.name ?? '').normalize('NFC') !== nomeExato ||
    atualizado.trashed
  ) {
    throw new Error(
      'Drive: a renomeação não foi confirmada com o nome exato esperado.'
    )
  }
  return atualizado as DriveChild
}

/**
 * Pasta visível com o nome esperado, mas marcada para OUTRO escopo
 * (outro ambiente/organização/rotina). Adotar essa pasta misturaria
 * escopos; criar outra com o mesmo nome faria nascer a duplicada
 * "Produção (1)". A única saída segura é falhar fechado e deixar a
 * finalização/diagnóstico resolver — nunca gravar no escuro.
 */
export class DriveFolderMarkerConflictError extends Error {
  code = 'folder_marker_conflict'
  constructor(folderName: string) {
    super(
      `Acervo: já existe uma pasta "${folderName}" neste local, mas ela ` +
        'pertence a outro ambiente/organização. Nada foi gravado nela ' +
        'nem uma segunda pasta com o mesmo nome foi criada.'
    )
    this.name = 'DriveFolderMarkerConflictError'
  }
}

function ordenarPastas(pastas: DriveFolderRef[]): DriveFolderRef[] {
  return [...pastas].sort((a, b) => {
    const ta = a.createdTime || ''
    const tb = b.createdTime || ''
    if (ta !== tb) return ta < tb ? -1 : 1
    return String(a.id) < String(b.id) ? -1 : 1
  })
}

/**
 * Escolha determinística entre pastas visíveis sob o mesmo pai:
 * 1) marcador appProperties exato (sobrevive a renomear);
 * 2) nome exato em NFC; 3) nome normalizado (acento/caixa).
 * Dentro de cada nível, a mais antiga (createdTime, depois id) — duas
 * instâncias resolvendo ao mesmo tempo convergem para a mesma pasta.
 */
export function chooseFolder(
  pastas: DriveFolderRef[],
  name: string,
  markerValue?: string
): DriveFolderRef | null {
  const vivas = pastas.filter((p) => p.id && !p.trashed)
  if (markerValue) {
    const marcada = ordenarPastas(
      vivas.filter((p) => p.appProperties?.[FOLDER_MARKER_PROPERTY] === markerValue)
    )
    if (marcada.length) return marcada[0]
  }
  const exato = name.normalize('NFC')
  const exatas = ordenarPastas(
    vivas.filter((p) => String(p.name ?? '').normalize('NFC') === exato)
  )
  if (exatas.length) return exatas[0]
  const chave = folderNameKey(name)
  const normalizadas = ordenarPastas(
    vivas.filter((p) => folderNameKey(String(p.name ?? '')) === chave)
  )
  return normalizadas[0] ?? null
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
      name: name.normalize('NFC'),
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
      ...(appProperties ? { appProperties } : {}),
    }),
  })
  return String(created.id)
}

async function marcarPasta(
  folderId: string,
  appProperties: Record<string, string>,
  token: string,
  d?: Partial<DriveDeps>
): Promise<void> {
  const { fetch: f, apiUrl } = deps(d)
  await driveJson(`${apiUrl}/files/${encodeURIComponent(folderId)}?fields=id`, token, f, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appProperties }),
  }).catch(() => undefined)
}

// Trava em processo: dois uploads simultâneos na mesma instância não
// criam a mesma pasta duas vezes. Entre instâncias, a convergência é a
// re-listagem pós-criação em ensureFolder (a mais antiga vence e a
// duplicada recém-criada, ainda vazia, vai para a lixeira).
const folderLocks = new Map<string, Promise<unknown>>()

async function comTravaDePasta<T>(chave: string, fn: () => Promise<T>): Promise<T> {
  const anterior = folderLocks.get(chave) ?? Promise.resolve()
  let liberar!: () => void
  const minha = new Promise<void>((resolve) => { liberar = resolve })
  folderLocks.set(chave, anterior.then(() => minha))
  await anterior.catch(() => undefined)
  try {
    return await fn()
  } finally {
    liberar()
    if (folderLocks.get(chave) === minha) folderLocks.delete(chave)
  }
}

export interface EnsureFolderOptions {
  /** Valor determinístico do marcador appProperties desta pasta. */
  markerValue?: string
  /**
   * Pasta estrutural dentro de uma árvore já resolvida (Acervo,
   * Produção/Homologação, Marketing...): o pai já define o escopo, e o
   * nome exato sob esse pai É a pasta certa — mesmo marcada antes por
   * outra rota (legado × conexão do escritório) ou pelo outro ambiente
   * (a pasta Acervo é compartilhada). Adota e remarca, em vez de falhar
   * fechado ou criar duplicada. Sem esta opção, marcador de outro
   * escopo continua falhando fechado.
   */
  adoptExistingName?: boolean
}

/**
 * Pasta escolhida com nome variante (acento/caixa/Unicode/espaço) é
 * renomeada para o nome exato e conferida antes do uso: no Drive da
 * pessoa tem de aparecer exatamente Produção/Homologação, nunca
 * "Producao". Nome sem relação com o esperado (pasta renomeada à mão,
 * achada pelo marcador) fica como está — renomear à força apagaria uma
 * escolha visível de quem usa o Drive. Falha ao renomear a variante
 * falha fechado, em vez de gravar numa pasta com nome errado.
 */
async function garantirNomeExato(
  pasta: DriveFolderRef,
  name: string,
  token: string,
  d?: Partial<DriveDeps>
): Promise<void> {
  const atual = String(pasta.name ?? '')
  if (atual.normalize('NFC') === name.normalize('NFC')) return
  if (folderNameKey(atual) !== folderNameKey(name)) return
  await renameDriveFile(String(pasta.id), name, token, d)
  const meta = await getFileMetadata(String(pasta.id), token, d)
  if (
    !meta ||
    meta.trashed ||
    String(meta.name ?? '').normalize('NFC') !== name.normalize('NFC')
  ) {
    throw new Error(
      `Drive: a pasta "${name}" não ficou com o nome exato esperado. ` +
        'Nada foi gravado nela.'
    )
  }
}

/**
 * Reaproveita a pasta visível sob o pai (marcador/nome normalizado) ou
 * cria uma só. Nunca cria segunda pasta com o mesmo nome normalizado
 * quando uma visível já existe — inclusive variante de acento/caixa,
 * que é renomeada para o nome exato. Se a pasta com esse nome está
 * marcada para outro escopo e nenhuma tem o marcador esperado, falha
 * fechado (DriveFolderMarkerConflictError) em vez de adotar a pasta
 * alheia ou criar a duplicada.
 */
export async function ensureFolder(
  parentId: string,
  name: string,
  token: string,
  d?: Partial<DriveDeps>,
  options?: EnsureFolderOptions
): Promise<string> {
  const markerValue = options?.markerValue
  const trava = `${parentId}:${markerValue || folderNameKey(name)}`
  return comTravaDePasta(trava, async () => {
    const existentes = await listChildFolders(parentId, token, d)
    if (markerValue && !options?.adoptExistingName) {
      const marcada = chooseFolder(existentes, name, markerValue)
      const temMarcadorEsperado =
        marcada?.appProperties?.[FOLDER_MARKER_PROPERTY] === markerValue
      if (!temMarcadorEsperado) {
        const chave = folderNameKey(name)
        const deOutroEscopo = existentes.some(
          (pasta) =>
            !pasta.trashed &&
            folderNameKey(String(pasta.name ?? '')) === chave &&
            pasta.appProperties?.[FOLDER_MARKER_PROPERTY] &&
            pasta.appProperties[FOLDER_MARKER_PROPERTY] !== markerValue
        )
        if (deOutroEscopo) throw new DriveFolderMarkerConflictError(name)
      }
    }
    const escolhida = chooseFolder(existentes, name, markerValue)
    if (escolhida) {
      if (
        markerValue &&
        escolhida.appProperties?.[FOLDER_MARKER_PROPERTY] !== markerValue
      ) {
        await marcarPasta(String(escolhida.id), { [FOLDER_MARKER_PROPERTY]: markerValue }, token, d)
      }
      await garantirNomeExato(escolhida, name, token, d)
      return String(escolhida.id)
    }
    const criada = await createFolder(
      parentId, name, token, d,
      markerValue ? { [FOLDER_MARKER_PROPERTY]: markerValue } : undefined
    )
    // Convergência entre instâncias: se outra criou a mesma pasta no
    // intervalo, a mais antiga é a canônica; a nossa, vazia, sai de cena.
    const depois = await listChildFolders(parentId, token, d).catch(() => null)
    if (depois) {
      const canonica = chooseFolder(depois, name, markerValue)
      if (canonica && String(canonica.id) !== criada) {
        await trashOnDrive(criada, token, d).catch(() => undefined)
        await garantirNomeExato(canonica, name, token, d)
        return String(canonica.id)
      }
    }
    return criada
  })
}

export const ORGANIZATION_FOLDER_PROPERTY = 'inovejurisOrganizationId'

/**
 * Resolve a pasta da organização sem duplicar nome no Drive.
 *
 * 1. Pasta visível marcada para esta organização: reaproveita (mesmo se
 *    renomeada).
 * 2. Pasta visível com nome exato/normalizado ainda sem marca (a que já
 *    existia, ex.: `InoveJuris Demonstração`): reaproveita e marca com o
 *    organization_id em appProperties, para a colisão futura ser
 *    comprovável. Variante de acento/caixa também é adotada, sem criar
 *    uma segunda pasta visualmente igual.
 * 3. Sem pasta visível com esse nome: cria com o nome exato, já marcada.
 *    Atenção ao drive.file: pasta criada por outro cliente OAuth (legado)
 *    ou à mão não é visível a este token, então "não existe" aqui quer
 *    dizer "não existe para este app" — a árvore canônica do escritório
 *    é a criada pela conexão dele, e o arquivo legado é migrado por
 *    cópia (lib/google/acervo-migration.ts), nunca por chute de nome.
 * 4. Sufixo com trecho do id SOMENTE se toda pasta com o nome estiver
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
  return comTravaDePasta(`${parentId}:org:${organizationId}`, async () => {
    const filhas = await listChildFolders(parentId, token, d)
    const own = ordenarPastas(filhas.filter(
      (folder) => folder.appProperties?.[ORGANIZATION_FOLDER_PROPERTY] === organizationId
    ))[0]
    if (own) {
      return {
        folderId: String(own.id),
        folderName: String(own.name || organizationName),
        collision: folderNameKey(String(own.name || '')) !== folderNameKey(organizationName),
      }
    }

    const chave = folderNameKey(organizationName)
    const mesmoNome = ordenarPastas(
      filhas.filter((folder) => folderNameKey(String(folder.name ?? '')) === chave)
    )
    const unmarked = mesmoNome.find(
      (folder) => !folder.appProperties?.[ORGANIZATION_FOLDER_PROPERTY]
    )
    if (unmarked) {
      // Adota a pasta existente. Marcar é o que prova a posse nas próximas
      // gravações; se o Drive recusar a marcação (ex.: pasta fora do alcance
      // de escrita do escopo), a pasta continua sendo reaproveitada — nunca
      // nasce uma segunda com sufixo por causa disso.
      await marcarPasta(String(unmarked.id), marker, token, d)
      return {
        folderId: String(unmarked.id),
        folderName: String(unmarked.name || organizationName),
        collision: false,
      }
    }

    if (!mesmoNome.length) {
      const folderId = await createFolder(parentId, organizationName, token, d, marker)
      return { folderId, folderName: organizationName, collision: false }
    }

    // Colisão comprovada: o nome pertence a outra organização.
    for (const idLength of [8, 12, 32]) {
      const collisionName = organizationFolderCollision(organizationName, organizationId, idLength)
      const chaveColisao = folderNameKey(collisionName)
      const candidates = ordenarPastas(
        filhas.filter((folder) => folderNameKey(String(folder.name ?? '')) === chaveColisao)
      )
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
        await marcarPasta(String(freeCollision.id), marker, token, d)
        return { folderId: String(freeCollision.id), folderName: collisionName, collision: true }
      }
      if (!candidates.length) {
        const folderId = await createFolder(parentId, collisionName, token, d, marker)
        return { folderId, folderName: collisionName, collision: true }
      }
    }
    throw new Error('Acervo: não foi possível separar a pasta da organização no Drive.')
  })
}

export interface FolderIdCache {
  get: (pathKey: string) => Promise<string | null>
  put: (pathKey: string, folderId: string, parentFolderId: string, folderName: string) => Promise<void>
}

export interface EnsureFolderPathOptions {
  /** Índice do segmento que é a pasta da organização dentro de `segments`. */
  organizationSegmentIndex?: number
  organizationId?: string
  /**
   * Semente do marcador determinístico por segmento (ex.:
   * `tenant:production:<organization_id>`). Sem semente, o marcador usa
   * a própria árvore; com semente, produção e homologação da mesma conta
   * nunca confundem pastas de mesmo nome em pais diferentes.
   */
  markerSeed?: string
  /**
   * Cache persistente de IDs por caminho (tenant_google_folders). ID
   * cacheado só é usado depois de conferido no Drive (existe, é pasta,
   * não está na lixeira e o pai é o esperado); inválido, resolve de novo
   * e atualiza o cache. Falha do cache nunca bloqueia o upload.
   */
  folderCache?: FolderIdCache
}

/**
 * Marcador determinístico (appProperties) e chave de cache do segmento
 * `index` do caminho. Exportado para a finalização da pasta de ambiente
 * reconhecer a pasta canônica tenant sem criar nada no preview.
 */
export function folderPathMarker(
  seed: string,
  segments: string[],
  index: number
): string {
  // A rota (legado × conexão do escritório) não faz parte da identidade
  // da pasta: nas organizações do Al as duas gravam na MESMA árvore da
  // mesma conta, e marcador diferente por rota fazia a pasta Acervo/
  // Produção parecer "de outro escopo" e bloquear o upload (Marketing,
  // 17/12/2026). Ambiente + organização + caminho definem a pasta.
  const semente = seed.replace(/^(tenant|legado):/, '')
  const caminho = segments.slice(0, index + 1).map(folderNameKey).join('/')
  return createHash('sha256').update(`${semente}/${caminho}`).digest('hex').slice(0, 40)
}

const marcadorDoSegmento = folderPathMarker

/**
 * ID cacheado só vale conferido no Drive: existe, é pasta, fora da
 * lixeira, pai esperado, marcador (quando presente) do escopo certo e
 * nome exato — variante de acento/caixa é renomeada para o nome exato
 * e conferida antes do uso, para a pasta visível ser exatamente
 * Produção/Homologação. O segmento da organização é a exceção: nome
 * com sufixo de colisão comprovada (ou renomeado) é preservado, só a
 * posse (marcador de organização, quando presente) é conferida.
 * Nome sem relação com o segmento invalida o cache e a resolução
 * normal decide de novo.
 */
async function pastaCacheadaValida(
  folderId: string,
  parentId: string,
  segment: string,
  ehSegmentoOrganizacao: boolean,
  organizationId: string | undefined,
  markerValue: string,
  token: string,
  d?: Partial<DriveDeps>
): Promise<boolean> {
  try {
    const meta = await getFileMetadata(folderId, token, d)
    if (
      !meta ||
      meta.trashed ||
      meta.mimeType !== DRIVE_FOLDER_MIME_TYPE ||
      !Array.isArray(meta.parents) ||
      !meta.parents.includes(parentId)
    ) {
      return false
    }
    if (ehSegmentoOrganizacao) {
      const dona = meta.appProperties?.[ORGANIZATION_FOLDER_PROPERTY]
      return !dona || !organizationId || dona === organizationId
    }
    const marcador = meta.appProperties?.[FOLDER_MARKER_PROPERTY]
    if (marcador && marcador !== markerValue) return false
    const nomeAtual = String(meta.name ?? '')
    if (nomeAtual.normalize('NFC') === segment.normalize('NFC')) return true
    if (folderNameKey(nomeAtual) !== folderNameKey(segment)) return false
    await garantirNomeExato(
      { id: folderId, name: nomeAtual },
      segment,
      token,
      d
    )
    return true
  } catch {
    return false
  }
}

/**
 * Garante a árvore inteira e devolve a pasta final, com o ID de cada
 * segmento (folderIds, na mesma ordem) para quem precisa conferir o
 * pai exato da pasta final — ex.: a finalização da pasta de ambiente.
 */
export async function ensureFolderPath(
  config: DriveConfig,
  segments: string[],
  token: string,
  d?: Partial<DriveDeps>,
  options?: EnsureFolderPathOptions
): Promise<{ folderId: string; path: string; folderIds: string[] }> {
  const seed =
    options?.markerSeed ||
    `acervo:${options?.organizationId || 'sem-organizacao'}:${config.rootFolderId}`
  let parent = config.rootFolderId
  const resolved: string[] = []
  const folderIds: string[] = []
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]
    // Segmentos antes da organização (ex.: Acervo) são compartilhados
    // entre ambientes e organizações na mesma conta: marcador próprio,
    // sem ambiente/organização, para produção e homologação não se
    // bloquearem na mesma pasta.
    const compartilhado =
      options?.organizationSegmentIndex !== undefined &&
      index < options.organizationSegmentIndex
    const pathKey = compartilhado
      ? marcadorDoSegmento('inovejuris:compartilhado', segments, index)
      : marcadorDoSegmento(seed, segments, index)
    const ehOrganizacao = Boolean(
      options?.organizationId && options.organizationSegmentIndex === index
    )
    const cacheado = options?.folderCache
      ? await options.folderCache.get(pathKey).catch(() => null)
      : null
    if (
      cacheado &&
      (await pastaCacheadaValida(
        cacheado, parent, segment, ehOrganizacao,
        options?.organizationId, pathKey, token, d
      ))
    ) {
      parent = cacheado
      resolved.push(segment)
      folderIds.push(cacheado)
      continue
    }
    let folderId: string
    let folderName = segment
    if (options?.organizationId && options.organizationSegmentIndex === index) {
      const organization = await ensureOrganizationFolder(
        parent, segment, options.organizationId, token, d
      )
      folderId = organization.folderId
      folderName = organization.folderName
    } else {
      folderId = await ensureFolder(parent, segment, token, d, {
        markerValue: pathKey,
        // Árvore com organização identificada: cada pai já está no
        // escopo certo (compartilhado antes da organização, da
        // organização/ambiente depois dela), então a pasta de nome
        // exato sob esse pai é adotada e remarcada — nunca bloqueia
        // nem duplica por marcador de rota/ambiente anterior.
        adoptExistingName: options?.organizationSegmentIndex !== undefined,
      })
    }
    if (options?.folderCache) {
      await options.folderCache
        .put(pathKey, folderId, parent, folderName)
        .catch(() => undefined)
    }
    parent = folderId
    resolved.push(folderName)
    folderIds.push(folderId)
  }
  return { folderId: parent, path: resolved.join('/'), folderIds }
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
): Promise<{ id: string; name?: string; size?: string; mimeType?: string; md5Checksum?: string; parents?: string[]; trashed?: boolean; webViewLink?: string; appProperties?: Record<string, string> }> {
  const { fetch: f, apiUrl } = deps(d)
  return driveJson(
    `${apiUrl}/files/${encodeURIComponent(fileId)}?fields=id,name,size,mimeType,md5Checksum,parents,trashed,webViewLink,appProperties`,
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
