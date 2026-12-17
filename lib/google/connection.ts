/**
 * Conexão Google por escritório (tenant) — SOMENTE servidor.
 *
 * Fundação dormente (fase 1 do plano OAuth Google tenant): esta biblioteca
 * e as rotas /api/integrations/google/* existem, mas NENHUMA rotina atual
 * (Backup, Acervo, Documentos) usa esta conexão ainda. O legado segue
 * exatamente como está até a migração rotina por rotina em homologação.
 *
 * Regras que não se negociam aqui:
 * - Escopo é sempre environment ('production' | 'test') + organization_id,
 *   resolvido da sessão. Sem fallback global, sem "qualquer linha", sem
 *   pegar a conta de outro escritório: sem conexão do escritório, a
 *   operação falha fechada com mensagem legível.
 * - O refresh token fica cifrado (AES-256-GCM, lib/google/crypto.ts) na
 *   tabela tenant_google_connections, cuja RLS é fechada: o navegador
 *   nunca lê a tabela. Token nunca vai para resposta de API nem para log.
 * - O access token vive só em memória do servidor (cache por
 *   organização+ambiente) e é renovado com o refresh token.
 * - Auditoria de conectar/trocar/desconectar/testar/pastas/falha, com
 *   quem/quando/organização/ambiente — sem token, sem código OAuth.
 */
import {
  aadDoRefreshToken,
  cifrarRefreshToken,
  decifrarRefreshToken,
  estadoChaveMestraIntegracoes,
  IntegracoesIndisponivelError,
} from './crypto'
import { createHash } from 'node:crypto'
import { ensureFolder, folderNameKey } from '@/lib/files/drive'
import {
  codigoDiagnosticoDoErroGoogle,
  googleOAuthSafeError,
  mensagemDiagnosticoGoogle,
  type GoogleOAuthDiagnosticCode,
} from './oauth-diagnostics'

export const GOOGLE_TENANT_TABLE = 'tenant_google_connections'
export const GOOGLE_READ_SLUG = 'integrations.google.read'
export const GOOGLE_CONNECT_SLUG = 'integrations.google.connect'

/** Escopos mínimos: só o que o app cria no Drive + identidade da conta. */
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'email',
  'profile',
] as const

export type GoogleEnvironment = 'production' | 'test'

export type GoogleTenantScope = {
  environment: GoogleEnvironment
  organizationId: string
}

export type GoogleConnectionStatusValue =
  | 'connected'
  | 'error'
  | 'revoked'
  | 'needs_reconnect'

/** Visão pública da conexão: nunca carrega token nem texto cifrado. */
export type GoogleConnectionPublic = {
  connected: boolean
  status: GoogleConnectionStatusValue | 'not_connected'
  environment: GoogleEnvironment
  organizationId: string
  googleAccountEmail: string | null
  googleAccountName: string | null
  googleAccountPicture: string | null
  scopes: string[]
  acervoFolderId: string | null
  acervoFolderName: string | null
  backupFolderId: string | null
  backupFolderName: string | null
  connectedBy: number | null
  connectedAt: string | null
  lastTestAt: string | null
  lastError: string | null
}

type GoogleConnectionRow = {
  id?: string
  organization_id: string
  environment: string
  google_account_email: string | null
  google_account_sub: string | null
  google_account_name: string | null
  google_account_picture: string | null
  scopes: string[] | null
  refresh_token_ciphertext: string | null
  refresh_token_iv: string | null
  refresh_token_tag: string | null
  acervo_folder_id: string | null
  acervo_folder_name: string | null
  backup_folder_id: string | null
  backup_folder_name: string | null
  status: string
  connected_by: number | null
  connected_at: string | null
  last_test_at: string | null
  last_error: string | null
}

/** Pasta na visão da tela: caminho, link do Drive e se é a padrão. */
export type GoogleFolderPublic = {
  id: string
  name: string
  path: string
  url: string
  isDefault: boolean
}

export function googleFolderPublic(
  id: string | null,
  name: string | null,
  kind: 'acervo' | 'backup'
): GoogleFolderPublic | null {
  if (!id) return null
  const padrao = kind === 'acervo' ? 'InoveJuris/Acervo' : 'InoveJuris/Backups'
  const rotulo = name || padrao
  return {
    id,
    name: rotulo,
    path: rotulo.includes('/') ? `Meu Drive › ${rotulo.replaceAll('/', ' › ')}` : rotulo,
    url: `https://drive.google.com/drive/folders/${id}`,
    isDefault: rotulo === padrao,
  }
}

/**
 * Payload público das rotas /api/integrations/google/*: mantém os campos
 * originais e acrescenta os que a tela lê (email/name, folders{acervo,
 * backup}, lastTestOk). Continua sem token nem texto cifrado.
 */
export function googleStatusPayload(status: GoogleConnectionPublic) {
  return {
    ...status,
    email: status.googleAccountEmail,
    name: status.googleAccountName,
    folders: {
      acervo: googleFolderPublic(status.acervoFolderId, status.acervoFolderName, 'acervo'),
      backup: googleFolderPublic(status.backupFolderId, status.backupFolderName, 'backup'),
    },
    lastTestOk: status.lastError ? false : status.lastTestAt ? true : null,
  }
}

/** Rótulo em linguagem de gente para o histórico (só administrador). */
export function rotuloEventoGoogle(action: string, meta?: Record<string, unknown> | null): string {
  switch (action) {
    case 'GOOGLE_TENANT_CONNECT': return 'Conta Google conectada'
    case 'GOOGLE_TENANT_SWITCH': return 'Conta Google trocada'
    case 'GOOGLE_TENANT_CONNECT_FAILED': return 'Tentativa de conexão não concluída'
    case 'GOOGLE_TENANT_TEST': return 'Teste de conexão aprovado'
    case 'GOOGLE_TENANT_TEST_FAILED': return 'Teste de conexão falhou'
    case 'GOOGLE_TENANT_DISCONNECT':
      return meta?.revogadoNoGoogle === false
        ? 'Conta desconectada (revogação no Google não confirmada)'
        : 'Conta desconectada e acesso revogado no Google'
    case 'GOOGLE_TENANT_FOLDERS':
      return meta?.padrao === true ? 'Pastas padrão InoveJuris definidas' : 'Pasta alterada'
    default: return 'Evento da conexão Google'
  }
}

/** Aceita id puro ou link do Drive colado (…/folders/<id>, ?id=<id>). */
export function extrairIdPastaDrive(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const texto = valor.trim()
  if (!texto) return null
  const deUrl = texto.match(/\/folders\/([A-Za-z0-9_-]{10,128})/) || texto.match(/[?&]id=([A-Za-z0-9_-]{10,128})/)
  if (deUrl) return deUrl[1]
  return /^[A-Za-z0-9_-]{10,128}$/.test(texto) ? texto : null
}

export class GoogleConnectionError extends Error {
  status: number
  code: string
  /** Enum fechado do erro do Google, quando houver; nunca texto livre. */
  googleError?: ReturnType<typeof googleOAuthSafeError>
  constructor(
    message: string,
    code: string,
    status = 409,
    googleError?: unknown
  ) {
    super(message)
    this.name = 'GoogleConnectionError'
    this.code = code
    this.status = status
    if (googleError !== undefined) {
      this.googleError = googleOAuthSafeError(googleError)
    }
  }
}

export const MSG_SEM_CONEXAO =
  'A conta Google deste escritório ainda não está conectada. ' +
  'Conecte em Configurações › Integrações › Google para continuar.'
export const MSG_PRECISA_RECONECTAR =
  'A autorização da conta Google deste escritório foi revogada ou expirou. ' +
  'Reconecte em Configurações › Integrações › Google para continuar.'

type AuditFn = (input: {
  action: string
  resource: string
  resourceId?: string | null
  actorId?: string | number | null
  environment?: string | null
  organizationId?: string | null
  ok: boolean
  meta?: Record<string, unknown>
}) => Promise<void>

export type GoogleConnectionDeps = {
  /** Cliente Supabase service_role (injetável para teste). */
  client?: any
  fetchFn?: typeof fetch
  env?: NodeJS.ProcessEnv
  audit?: AuditFn
  now?: () => number
}

async function resolveClient(deps: GoogleConnectionDeps): Promise<any> {
  if (deps.client) return deps.client
  const mod = await import('../supabase-service')
  return mod.createServiceRoleClient()
}

async function audit(
  deps: GoogleConnectionDeps,
  input: Parameters<AuditFn>[0]
): Promise<void> {
  try {
    if (deps.audit) {
      await deps.audit(input)
      return
    }
    const mod = await import('../access-audit')
    await mod.logAccessAudit(input)
  } catch {
    // Auditoria é best-effort: nunca bloqueia nem mascara a operação.
  }
}

/**
 * Resolve o escopo a partir do contexto de sessão já validado no servidor
 * (requireSessionContext). Sem organização ou com ambiente inválido,
 * falha fechada — nunca presume produção nem organização global.
 */
export function scopeFromSessionContext(ctx: {
  environment?: unknown
  organizationId?: unknown
}): GoogleTenantScope {
  const environment = ctx?.environment
  const organizationId =
    typeof ctx?.organizationId === 'string' ? ctx.organizationId.trim() : ''
  if (environment !== 'production' && environment !== 'test') {
    throw new GoogleConnectionError(
      'Ambiente da sessão inválido para a integração Google.',
      'invalid_environment',
      400
    )
  }
  if (!organizationId) {
    throw new GoogleConnectionError(
      'Sessão sem escritório definido: a integração Google exige organização + ambiente.',
      'missing_organization',
      400
    )
  }
  return { environment, organizationId }
}

function assertScope(scope: GoogleTenantScope): GoogleTenantScope {
  return scopeFromSessionContext(scope)
}

function publicFromRow(
  scope: GoogleTenantScope,
  row: GoogleConnectionRow | null
): GoogleConnectionPublic {
  if (!row) {
    return {
      connected: false,
      status: 'not_connected',
      environment: scope.environment,
      organizationId: scope.organizationId,
      googleAccountEmail: null,
      googleAccountName: null,
      googleAccountPicture: null,
      scopes: [],
      acervoFolderId: null,
      acervoFolderName: null,
      backupFolderId: null,
      backupFolderName: null,
      connectedBy: null,
      connectedAt: null,
      lastTestAt: null,
      lastError: null,
    }
  }
  const status = (
    ['connected', 'error', 'revoked', 'needs_reconnect'].includes(row.status)
      ? row.status
      : 'error'
  ) as GoogleConnectionStatusValue
  return {
    connected: status === 'connected' && Boolean(row.refresh_token_ciphertext),
    status,
    environment: scope.environment,
    organizationId: scope.organizationId,
    googleAccountEmail: row.google_account_email,
    googleAccountName: row.google_account_name,
    googleAccountPicture: row.google_account_picture,
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    acervoFolderId: row.acervo_folder_id,
    acervoFolderName: row.acervo_folder_name,
    backupFolderId: row.backup_folder_id,
    backupFolderName: row.backup_folder_name,
    connectedBy: row.connected_by,
    connectedAt: row.connected_at,
    lastTestAt: row.last_test_at,
    lastError: row.last_error,
  }
}

/** Leitura escopada exata: organization_id + environment, sem fallback. */
async function readRow(
  scope: GoogleTenantScope,
  deps: GoogleConnectionDeps
): Promise<GoogleConnectionRow | null> {
  const client = await resolveClient(deps)
  const { data, error } = await client
    .from(GOOGLE_TENANT_TABLE)
    .select('*')
    .eq('organization_id', scope.organizationId)
    .eq('environment', scope.environment)
    .maybeSingle()
  if (error) {
    throw new GoogleConnectionError(
      'Falha ao consultar a conexão Google do escritório.',
      'db_error',
      500
    )
  }
  return (data as GoogleConnectionRow | null) ?? null
}

async function updateRow(
  scope: GoogleTenantScope,
  patch: Record<string, unknown>,
  deps: GoogleConnectionDeps
): Promise<void> {
  const client = await resolveClient(deps)
  const { error } = await client
    .from(GOOGLE_TENANT_TABLE)
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('organization_id', scope.organizationId)
    .eq('environment', scope.environment)
  if (error) {
    throw new GoogleConnectionError(
      'Falha ao gravar a conexão Google do escritório.',
      'db_error',
      500
    )
  }
}

export async function getGoogleConnectionStatus(
  scopeInput: GoogleTenantScope,
  deps: GoogleConnectionDeps = {}
): Promise<GoogleConnectionPublic> {
  const scope = assertScope(scopeInput)
  return publicFromRow(scope, await readRow(scope, deps))
}

function erroConfiguracao(code: GoogleOAuthDiagnosticCode): GoogleConnectionError {
  return new GoogleConnectionError(mensagemDiagnosticoGoogle(code), code, 503)
}

function erroChaveMestra(env: NodeJS.ProcessEnv): GoogleConnectionError {
  return erroConfiguracao(
    estadoChaveMestraIntegracoes(env) === 'missing'
      ? 'config_master_key_missing'
      : 'config_master_key_invalid'
  )
}

function googleClientConfig(env: NodeJS.ProcessEnv): {
  clientId: string
  clientSecret: string
} {
  const clientId = String(env.GOOGLE_CLIENT_ID || '').trim()
  if (!clientId) throw erroConfiguracao('config_client_id_missing')
  if (/\s/.test(clientId) || !clientId.endsWith('.apps.googleusercontent.com')) {
    throw erroConfiguracao('config_client_id_invalid')
  }
  const clientSecret = String(env.GOOGLE_CLIENT_SECRET || '').trim()
  if (!clientSecret || /\s/.test(clientSecret)) {
    throw erroConfiguracao('config_client_secret_missing')
  }
  return { clientId, clientSecret }
}

const GOOGLE_CALLBACK_PATH = '/api/integrations/google/callback'

function validarRedirectUri(valor: string, origemEsperada?: string): string {
  let url: URL
  try {
    url = new URL(valor)
  } catch {
    throw erroConfiguracao('config_redirect_uri_invalid')
  }
  const localhost =
    url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (
    (url.protocol !== 'https:' && !(localhost && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.pathname !== GOOGLE_CALLBACK_PATH ||
    url.search ||
    url.hash ||
    (origemEsperada && url.origin !== origemEsperada)
  ) {
    throw erroConfiguracao('config_redirect_uri_invalid')
  }
  return url.toString()
}

export function googleRedirectUri(
  requestUrl: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  let origem: string
  try {
    origem = new URL(requestUrl).origin
  } catch {
    throw erroConfiguracao('config_redirect_uri_invalid')
  }
  const configured = String(env.GOOGLE_INTEGRATIONS_REDIRECT_URI || '').trim()
  if (configured) return validarRedirectUri(configured, origem)
  return validarRedirectUri(`${origem}${GOOGLE_CALLBACK_PATH}`, origem)
}

/**
 * Preflight do início do OAuth: tudo que o callback vai precisar é
 * conferido ANTES de mandar a pessoa ao Google — chave mestra válida,
 * Client ID, Client Secret e redirect deste domínio. Sem isso, a pessoa
 * autorizava no Google e só descobria a falha no retorno genérico.
 * Nunca devolve segredo: só Client ID (público) e redirect.
 */
export function preflightGoogleOAuth(
  requestUrl: string,
  env: NodeJS.ProcessEnv = process.env
): { clientId: string; redirectUri: string } {
  const estadoChave = estadoChaveMestraIntegracoes(env)
  if (estadoChave === 'missing') {
    throw erroConfiguracao('config_master_key_missing')
  }
  if (estadoChave === 'invalid') {
    throw erroConfiguracao('config_master_key_invalid')
  }
  const { clientId } = googleClientConfig(env)
  return { clientId, redirectUri: googleRedirectUri(requestUrl, env) }
}

/** Mesmo preflight no callback, com o redirect já resolvido da requisição. */
function assertGoogleOAuthConfig(
  redirectUri: string,
  env: NodeJS.ProcessEnv
): { clientId: string; clientSecret: string; redirectUri: string } {
  const estadoChave = estadoChaveMestraIntegracoes(env)
  if (estadoChave === 'missing') {
    throw erroConfiguracao('config_master_key_missing')
  }
  if (estadoChave === 'invalid') {
    throw erroConfiguracao('config_master_key_invalid')
  }
  const config = googleClientConfig(env)
  return { ...config, redirectUri: validarRedirectUri(redirectUri) }
}

/** URL de autorização: offline + consent garante refresh token novo. */
export function buildGoogleAuthUrl(input: {
  clientId: string
  redirectUri: string
  state: string
}): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state: input.state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
}

// Cache de access token SOMENTE em memória, por organização+ambiente.
const accessTokenCache = new Map<
  string,
  { token: string; expiresAt: number }
>()

export function clearGoogleAccessTokenCache(scope?: GoogleTenantScope): void {
  if (!scope) {
    accessTokenCache.clear()
    return
  }
  accessTokenCache.delete(`${scope.environment}:${scope.organizationId}`)
}

function decryptRowToken(
  scope: GoogleTenantScope,
  row: GoogleConnectionRow,
  env: NodeJS.ProcessEnv
): string {
  if (
    !row.refresh_token_ciphertext ||
    !row.refresh_token_iv ||
    !row.refresh_token_tag
  ) {
    throw new GoogleConnectionError(MSG_SEM_CONEXAO, 'not_connected')
  }
  try {
    return decifrarRefreshToken(
      {
        ciphertext: row.refresh_token_ciphertext,
        iv: row.refresh_token_iv,
        tag: row.refresh_token_tag,
      },
      aadDoRefreshToken(scope),
      env
    )
  } catch (err) {
    if (err instanceof IntegracoesIndisponivelError) {
      throw erroChaveMestra(env)
    }
    throw new GoogleConnectionError(
      'Não foi possível abrir a autorização guardada deste escritório. Reconecte a conta Google em Configurações › Integrações › Google.',
      'decrypt_failed'
    )
  }
}

/**
 * Access token válido para o escopo exato, renovando em memória quando
 * preciso. Sem conexão ou com token revogado: erro legível, sem fallback
 * para outra conta/ambiente/organização.
 */
export async function getGoogleAccessToken(
  scopeInput: GoogleTenantScope,
  deps: GoogleConnectionDeps & { forceRefresh?: boolean } = {}
): Promise<string> {
  const scope = assertScope(scopeInput)
  const env = deps.env ?? process.env
  const fetchFn = deps.fetchFn ?? fetch
  const now = deps.now ?? Date.now
  const cacheKey = `${scope.environment}:${scope.organizationId}`

  if (!deps.forceRefresh) {
    const cached = accessTokenCache.get(cacheKey)
    if (cached && cached.expiresAt - 60_000 > now()) return cached.token
  }

  const row = await readRow(scope, deps)
  if (!row || !row.refresh_token_ciphertext || row.status === 'revoked') {
    accessTokenCache.delete(cacheKey)
    throw new GoogleConnectionError(MSG_SEM_CONEXAO, 'not_connected')
  }

  const refreshToken = decryptRowToken(scope, row, env)
  const { clientId, clientSecret } = googleClientConfig(env)

  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  })
  const data: any = await res.json().catch(() => ({}))

  if (!res.ok || !data?.access_token) {
    accessTokenCache.delete(cacheKey)
    if (data?.error === 'invalid_grant') {
      await updateRow(
        scope,
        { status: 'needs_reconnect', last_error: MSG_PRECISA_RECONECTAR },
        deps
      ).catch(() => undefined)
      throw new GoogleConnectionError(MSG_PRECISA_RECONECTAR, 'needs_reconnect', 409, data?.error)
    }
    const codigo = codigoDiagnosticoDoErroGoogle(data?.error)
    throw new GoogleConnectionError(
      mensagemDiagnosticoGoogle(codigo),
      codigo,
      502,
      data?.error
    )
  }

  const expiresInMs = (Number(data.expires_in) || 3600) * 1000
  accessTokenCache.set(cacheKey, {
    token: String(data.access_token),
    expiresAt: now() + expiresInMs,
  })
  return String(data.access_token)
}

/**
 * Troca o código OAuth, identifica a conta e grava a conexão cifrada.
 * Trocar de conta limpa pastas cacheadas na mesma gravação (upsert único
 * por organização+ambiente): pasta da conta antiga nunca convive com
 * token da nova. Reconectar a mesma conta preserva as pastas.
 */
export async function exchangeGoogleCodeAndSave(
  scopeInput: GoogleTenantScope,
  input: { code: string; redirectUri: string; actorId: number },
  deps: GoogleConnectionDeps = {}
): Promise<{ status: GoogleConnectionPublic; trocouConta: boolean }> {
  const scope = assertScope(scopeInput)
  const env = deps.env ?? process.env
  const fetchFn = deps.fetchFn ?? fetch
  // Preflight também no callback: configuração quebrada falha com código
  // acionável antes de consumir o código OAuth no Google.
  const { clientId, clientSecret, redirectUri } = assertGoogleOAuthConfig(
    input.redirectUri,
    env
  )

  const tokenRes = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: input.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  })
  const tokenData: any = await tokenRes.json().catch(() => ({}))
  if (!tokenRes.ok || !tokenData?.access_token) {
    await audit(deps, {
      action: 'GOOGLE_TENANT_CONNECT_FAILED',
      resource: GOOGLE_TENANT_TABLE,
      actorId: input.actorId,
      environment: scope.environment,
      organizationId: scope.organizationId,
      ok: false,
      meta: {
        etapa: 'troca_codigo',
        // Enum fechado: nunca error_description, código OAuth ou token.
        googleError: googleOAuthSafeError(tokenData?.error),
        httpStatus: tokenRes.status,
      },
    })
    const codigo = codigoDiagnosticoDoErroGoogle(tokenData?.error)
    throw new GoogleConnectionError(
      mensagemDiagnosticoGoogle(codigo),
      codigo,
      502,
      tokenData?.error
    )
  }
  if (!tokenData.refresh_token) {
    // Sem refresh token não há conexão durável. Não reaproveitamos token
    // antigo aqui: ele pode ser de outra conta (troca de conta).
    await audit(deps, {
      action: 'GOOGLE_TENANT_CONNECT_FAILED',
      resource: GOOGLE_TENANT_TABLE,
      actorId: input.actorId,
      environment: scope.environment,
      organizationId: scope.organizationId,
      ok: false,
      meta: { etapa: 'sem_refresh_token', googleError: 'unknown' },
    })
    throw new GoogleConnectionError(
      'O Google não entregou a autorização permanente. Tente conectar de novo e aprove o acesso solicitado.',
      'missing_refresh_token',
      502
    )
  }

  const uiRes = await fetchFn('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  })
  const ui: any = await uiRes.json().catch(() => ({}))
  const email = typeof ui?.email === 'string' ? ui.email : ''
  const sub = typeof ui?.id === 'string' ? ui.id : ''
  if (!uiRes.ok || !email || !sub) {
    await audit(deps, {
      action: 'GOOGLE_TENANT_CONNECT_FAILED',
      resource: GOOGLE_TENANT_TABLE,
      actorId: input.actorId,
      environment: scope.environment,
      organizationId: scope.organizationId,
      ok: false,
      meta: {
        etapa: 'identificacao_conta',
        googleError: googleOAuthSafeError(ui?.error),
        httpStatus: uiRes.status,
      },
    })
    throw new GoogleConnectionError(
      'Não foi possível identificar a conta Google autorizada. Tente conectar de novo.',
      'google_error',
      502
    )
  }

  const existing = await readRow(scope, deps)
  const mesmaConta = Boolean(
    existing &&
      existing.google_account_sub &&
      existing.google_account_sub === sub &&
      existing.refresh_token_ciphertext
  )
  const trocouConta = Boolean(existing?.google_account_sub && !mesmaConta)

  let cifrado
  try {
    cifrado = cifrarRefreshToken(
      String(tokenData.refresh_token),
      aadDoRefreshToken(scope),
      env
    )
  } catch (err) {
    if (err instanceof IntegracoesIndisponivelError) {
      throw erroChaveMestra(env)
    }
    throw err
  }

  const grantedScopes =
    typeof tokenData.scope === 'string' && tokenData.scope.trim()
      ? tokenData.scope.trim().split(/\s+/)
      : [...GOOGLE_SCOPES]

  const client = await resolveClient(deps)
  const { error } = await client.from(GOOGLE_TENANT_TABLE).upsert(
    {
      organization_id: scope.organizationId,
      environment: scope.environment,
      google_account_email: email,
      google_account_sub: sub,
      google_account_name: typeof ui?.name === 'string' ? ui.name : null,
      google_account_picture:
        typeof ui?.picture === 'string' ? ui.picture : null,
      scopes: grantedScopes,
      refresh_token_ciphertext: cifrado.ciphertext,
      refresh_token_iv: cifrado.iv,
      refresh_token_tag: cifrado.tag,
      // Mesma conta: preserva pastas. Conta nova: limpa na mesma gravação.
      acervo_folder_id: mesmaConta ? existing!.acervo_folder_id : null,
      acervo_folder_name: mesmaConta ? existing!.acervo_folder_name : null,
      backup_folder_id: mesmaConta ? existing!.backup_folder_id : null,
      backup_folder_name: mesmaConta ? existing!.backup_folder_name : null,
      status: 'connected',
      connected_by: input.actorId,
      connected_at: new Date().toISOString(),
      disconnected_by: null,
      disconnected_at: null,
      last_error: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'organization_id,environment' }
  )
  if (error) {
    throw new GoogleConnectionError(
      'Falha ao gravar a conexão Google do escritório.',
      'db_error',
      500
    )
  }

  clearGoogleAccessTokenCache(scope)
  await audit(deps, {
    action: trocouConta ? 'GOOGLE_TENANT_SWITCH' : 'GOOGLE_TENANT_CONNECT',
    resource: GOOGLE_TENANT_TABLE,
    actorId: input.actorId,
    environment: scope.environment,
    organizationId: scope.organizationId,
    ok: true,
    meta: { hasEmail: true, trocouConta, mesmaConta },
  })

  return {
    status: await getGoogleConnectionStatus(scope, deps),
    trocouConta,
  }
}

/** Testa de verdade: renova o token e confere a identidade da conta. */
export async function testGoogleConnection(
  scopeInput: GoogleTenantScope,
  actorId: number,
  deps: GoogleConnectionDeps = {}
): Promise<GoogleConnectionPublic> {
  const scope = assertScope(scopeInput)
  const fetchFn = deps.fetchFn ?? fetch
  try {
    const accessToken = await getGoogleAccessToken(scope, {
      ...deps,
      forceRefresh: true,
    })
    const uiRes = await fetchFn(
      'https://www.googleapis.com/oauth2/v2/userinfo',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    )
    const ui: any = await uiRes.json().catch(() => ({}))
    if (!uiRes.ok || typeof ui?.email !== 'string' || !ui.email) {
      throw new GoogleConnectionError(
        'O Google não confirmou a conta conectada. Reconecte em Configurações › Integrações › Google.',
        'google_error',
        502
      )
    }
    const row = await readRow(scope, deps)
    if (
      row?.google_account_sub &&
      typeof ui?.id === 'string' &&
      ui.id !== row.google_account_sub
    ) {
      throw new GoogleConnectionError(
        'A conta que respondeu no Google não é a conta guardada para este escritório. Reconecte a conta certa em Configurações › Integrações › Google.',
        'account_mismatch'
      )
    }
    await updateRow(
      scope,
      {
        status: 'connected',
        last_test_at: new Date().toISOString(),
        last_error: null,
      },
      deps
    )
    await audit(deps, {
      action: 'GOOGLE_TENANT_TEST',
      resource: GOOGLE_TENANT_TABLE,
      actorId,
      environment: scope.environment,
      organizationId: scope.organizationId,
      ok: true,
      meta: { hasEmail: true },
    })
    return getGoogleConnectionStatus(scope, deps)
  } catch (err) {
    const message =
      err instanceof GoogleConnectionError
        ? err.message
        : 'Falha ao testar a conexão Google do escritório.'
    if (
      err instanceof GoogleConnectionError &&
      err.code !== 'needs_reconnect' &&
      err.code !== 'not_connected'
    ) {
      await updateRow(
        scope,
        { status: 'error', last_error: message.slice(0, 500) },
        deps
      ).catch(() => undefined)
    }
    await audit(deps, {
      action: 'GOOGLE_TENANT_TEST_FAILED',
      resource: GOOGLE_TENANT_TABLE,
      actorId,
      environment: scope.environment,
      organizationId: scope.organizationId,
      ok: false,
      meta: {
        code: err instanceof GoogleConnectionError ? err.code : 'unknown',
        googleError:
          err instanceof GoogleConnectionError
            ? (err.googleError ?? 'unknown')
            : 'unknown',
      },
    })
    throw err
  }
}

/**
 * Desconecta: revoga no Google (melhor esforço, registrado), apaga o
 * texto cifrado e as pastas cacheadas e marca revoked. Arquivos já no
 * Drive do escritório permanecem; as rotinas passam a pedir reconexão.
 */
export async function disconnectGoogleConnection(
  scopeInput: GoogleTenantScope,
  actorId: number,
  deps: GoogleConnectionDeps = {}
): Promise<{ status: GoogleConnectionPublic; revogadoNoGoogle: boolean }> {
  const scope = assertScope(scopeInput)
  const env = deps.env ?? process.env
  const fetchFn = deps.fetchFn ?? fetch
  const row = await readRow(scope, deps)
  if (!row || !row.refresh_token_ciphertext) {
    return {
      status: publicFromRow(scope, row),
      revogadoNoGoogle: false,
    }
  }

  let revogadoNoGoogle = false
  try {
    const refreshToken = decryptRowToken(scope, row, env)
    const res = await fetchFn('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken }),
    })
    revogadoNoGoogle = res.ok
  } catch {
    revogadoNoGoogle = false
  }

  await updateRow(
    scope,
    {
      refresh_token_ciphertext: null,
      refresh_token_iv: null,
      refresh_token_tag: null,
      scopes: [],
      acervo_folder_id: null,
      acervo_folder_name: null,
      backup_folder_id: null,
      backup_folder_name: null,
      status: 'revoked',
      disconnected_by: actorId,
      disconnected_at: new Date().toISOString(),
      last_error: null,
    },
    deps
  )
  clearGoogleAccessTokenCache(scope)
  await audit(deps, {
    action: 'GOOGLE_TENANT_DISCONNECT',
    resource: GOOGLE_TENANT_TABLE,
    actorId,
    environment: scope.environment,
    organizationId: scope.organizationId,
    ok: true,
    meta: { revogadoNoGoogle, hasEmail: Boolean(row.google_account_email) },
  })
  return {
    status: await getGoogleConnectionStatus(scope, deps),
    revogadoNoGoogle,
  }
}

async function driveJson(
  scope: GoogleTenantScope,
  path: string,
  init: RequestInit,
  deps: GoogleConnectionDeps
): Promise<any> {
  const fetchFn = deps.fetchFn ?? fetch
  const accessToken = await getGoogleAccessToken(scope, deps)
  const res = await fetchFn(`https://www.googleapis.com/drive/v3${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  })
  const data: any = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new GoogleConnectionError(
      'O Google Drive recusou a operação de pastas deste escritório. Confira a conexão em Configurações › Integrações › Google.',
      'google_error',
      502
    )
  }
  return data
}

const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder'

async function findOrCreateFolder(
  scope: GoogleTenantScope,
  name: string,
  parentId: string | null,
  deps: GoogleConnectionDeps
): Promise<{ id: string; name: string }> {
  // Mesma resolução determinística do Acervo (lib/files/drive.ts):
  // lista as filhas visíveis ao drive.file, compara nome normalizado
  // (acento/caixa), marcador appProperties por escopo, trava contra
  // criação simultânea e convergência para a mais antiga. A busca
  // antiga por `name = '...'` exato duplicava pasta quando a existente
  // era invisível ao app (criada pelo cliente OAuth legado) ou tinha
  // variante de nome — caso "Produção (1)" de 17/12/2026.
  const token = await getGoogleAccessToken(scope, deps)
  // InoveJuris/Acervo/Backups são pastas estruturais compartilhadas na
  // conta: marcador sem ambiente/organização e adoção pelo nome exato,
  // para produção e homologação (e o caminho legado) convergirem na
  // mesma pasta em vez de se bloquearem por marcador.
  const markerValue = createHash('sha256')
    .update(
      `inovejuris:pasta-padrao:` +
      `${parentId || 'root'}/${folderNameKey(name)}`
    )
    .digest('hex')
    .slice(0, 40)
  try {
    const id = await ensureFolder(
      parentId || 'root',
      name,
      token,
      deps.fetchFn ? { fetch: deps.fetchFn } : undefined,
      { markerValue, adoptExistingName: true }
    )
    return { id, name }
  } catch {
    throw new GoogleConnectionError(
      'O Google Drive recusou a operação de pastas deste escritório. Confira a conexão em Configurações › Integrações › Google.',
      'google_error',
      502
    )
  }
}

/** Pasta padrão cacheada ainda existe e é visível a este app? */
async function pastaPadraoValida(
  scope: GoogleTenantScope,
  folderId: string,
  deps: GoogleConnectionDeps
): Promise<boolean> {
  try {
    const meta = await driveJson(
      scope,
      `/files/${encodeURIComponent(folderId)}?fields=id,mimeType,trashed`,
      { method: 'GET' },
      deps
    )
    return meta?.mimeType === DRIVE_FOLDER_MIME && !meta?.trashed
  } catch {
    return false
  }
}

/**
 * Pastas padrão criadas pelo app na conta do escritório:
 * InoveJuris/Acervo e InoveJuris/Backups (plural, o nome histórico da
 * pasta de backup; escopo drive.file enxerga o que o próprio app criou).
 * Idempotente: reaproveita as que já existem — inclusive uma Backups já
 * existente na conta. Pasta escolhida pelo escritório é preservada: sem
 * `onlyKind`, só preenche o que falta (e migra o antigo padrão singular
 * InoveJuris/Backup para Backups, sem apagar a pasta antiga); com
 * `onlyKind`, só aquela pasta volta ao padrão e a outra não é tocada.
 */
export async function ensureDefaultGoogleFolders(
  scopeInput: GoogleTenantScope,
  actorId: number,
  deps: GoogleConnectionDeps = {},
  onlyKind?: 'acervo' | 'backup'
): Promise<GoogleConnectionPublic> {
  const scope = assertScope(scopeInput)
  const atual = await getGoogleConnectionStatus(scope, deps)
  const padroes = {
    acervo: { nome: 'Acervo', caminho: 'InoveJuris/Acervo' },
    backup: { nome: 'Backups', caminho: 'InoveJuris/Backups' },
  } as const
  const escolhidas = {
    acervo: { id: atual.acervoFolderId, name: atual.acervoFolderName },
    backup: { id: atual.backupFolderId, name: atual.backupFolderName },
  }
  const alvos: Array<'acervo' | 'backup'> = []
  for (const kind of ['acervo', 'backup'] as const) {
    if (onlyKind) {
      if (kind === onlyKind) alvos.push(kind)
      continue
    }
    const escolhida = escolhidas[kind]
    if (!escolhida.id) {
      alvos.push(kind)
      continue
    }
    // Antigo padrão singular: aponta para Backups.
    if (kind === 'backup' && escolhida.name === 'InoveJuris/Backup') {
      alvos.push(kind)
      continue
    }
    // ID cacheado da pasta PADRÃO é conferido: apagada, na lixeira ou
    // invisível a este app (drive.file), resolve de novo em vez de
    // gravar num destino morto. Pasta escolhida pelo escritório fica
    // exatamente como está.
    if (
      escolhida.name === padroes[kind].caminho &&
      !(await pastaPadraoValida(scope, escolhida.id, deps))
    ) {
      alvos.push(kind)
    }
  }
  if (alvos.length === 0) return atual
  const root = await findOrCreateFolder(scope, 'InoveJuris', null, deps)
  const patch: Record<string, unknown> = {}
  for (const kind of alvos) {
    const pasta = await findOrCreateFolder(scope, padroes[kind].nome, root.id, deps)
    patch[`${kind}_folder_id`] = pasta.id
    patch[`${kind}_folder_name`] = padroes[kind].caminho
  }
  await updateRow(scope, patch, deps)
  await audit(deps, {
    action: 'GOOGLE_TENANT_FOLDERS',
    resource: GOOGLE_TENANT_TABLE,
    actorId,
    environment: scope.environment,
    organizationId: scope.organizationId,
    ok: true,
    meta: { padrao: true, kinds: alvos },
  })
  return getGoogleConnectionStatus(scope, deps)
}

const DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,128}$/

/**
 * Aponta pastas existentes (conferidas no Drive da conta conectada:
 * precisam existir e ser pastas visíveis ao app).
 */
export async function setGoogleFolders(
  scopeInput: GoogleTenantScope,
  input: { acervoFolderId?: string; backupFolderId?: string },
  actorId: number,
  deps: GoogleConnectionDeps = {}
): Promise<GoogleConnectionPublic> {
  const scope = assertScope(scopeInput)
  const patch: Record<string, unknown> = {}

  async function conferir(
    folderId: string | undefined,
    campoId: string,
    campoNome: string
  ) {
    if (folderId === undefined) return
    if (!DRIVE_ID_RE.test(folderId)) {
      throw new GoogleConnectionError(
        'Identificador de pasta do Google Drive inválido.',
        'invalid_folder',
        400
      )
    }
    let meta: any
    try {
      meta = await driveJson(
        scope,
        `/files/${encodeURIComponent(folderId)}?fields=id,name,mimeType`,
        { method: 'GET' },
        deps
      )
    } catch (err) {
      // drive.file: o app só enxerga o que ele mesmo criou. Pasta antiga
      // criada à mão no Drive não é conferível — dizer isso, não "erro".
      if (err instanceof GoogleConnectionError && err.code === 'google_error') {
        throw new GoogleConnectionError(
          'Não foi possível conferir essa pasta na conta conectada. Por segurança, o InoveJuris só enxerga pastas criadas por ele no Drive; use a pasta padrão ou uma pasta criada pelo sistema.',
          'invalid_folder',
          400
        )
      }
      throw err
    }
    if (meta?.mimeType !== DRIVE_FOLDER_MIME) {
      throw new GoogleConnectionError(
        'O item escolhido no Google Drive não é uma pasta.',
        'invalid_folder',
        400
      )
    }
    patch[campoId] = folderId
    patch[campoNome] =
      typeof meta?.name === 'string' && meta.name ? meta.name : folderId
  }

  await conferir(
    input.acervoFolderId === undefined ? undefined : extrairIdPastaDrive(input.acervoFolderId) ?? input.acervoFolderId,
    'acervo_folder_id',
    'acervo_folder_name'
  )
  await conferir(
    input.backupFolderId === undefined ? undefined : extrairIdPastaDrive(input.backupFolderId) ?? input.backupFolderId,
    'backup_folder_id',
    'backup_folder_name'
  )
  if (Object.keys(patch).length === 0) {
    throw new GoogleConnectionError(
      'Nenhuma pasta informada para atualizar.',
      'invalid_folder',
      400
    )
  }
  await updateRow(scope, patch, deps)
  await audit(deps, {
    action: 'GOOGLE_TENANT_FOLDERS',
    resource: GOOGLE_TENANT_TABLE,
    actorId,
    environment: scope.environment,
    organizationId: scope.organizationId,
    ok: true,
    meta: { padrao: false, campos: Object.keys(patch) },
  })
  return getGoogleConnectionStatus(scope, deps)
}

/**
 * Pastas visíveis ao app na conta conectada (drive.file: só as criadas
 * pelo InoveJuris), para a tela oferecer escolha sem digitar id.
 */
export async function listGoogleFolders(
  scopeInput: GoogleTenantScope,
  deps: GoogleConnectionDeps = {}
): Promise<Array<{ id: string; name: string; url: string }>> {
  const scope = assertScope(scopeInput)
  const q = encodeURIComponent(
    `mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`
  )
  const data = await driveJson(
    scope,
    `/files?q=${q}&fields=files(id,name)&orderBy=name&pageSize=100`,
    { method: 'GET' },
    deps
  )
  const files = Array.isArray(data?.files) ? data.files : []
  return files
    .filter((item: any) => typeof item?.id === 'string' && item.id)
    .map((item: any) => ({
      id: String(item.id),
      name: typeof item.name === 'string' && item.name ? item.name : String(item.id),
      url: `https://drive.google.com/drive/folders/${item.id}`,
    }))
}
