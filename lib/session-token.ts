// Token de sessão do Supabase (F4b-2b / Fase A).
//
// O token NUNCA é persistido: vive apenas em memória. No recarregamento da
// página ele é reemitido por /api/auth/session (ação `validate`/`heartbeat`),
// e as consultas aguardam o bootstrap terminar (`awaitSessionReady`) para não
// saírem como `anon`. Persistir em sessionStorage expunha o JWT a qualquer XSS.

// Chave usada por versões anteriores; só existe para limpar resíduo no boot.
const LEGACY_STORAGE_KEY = 'inovejuris_session_token'

let currentToken: string | null = null
let portalAccessToken: string | null = null

let readyResolved = false
let resolveReady: (() => void) | null = null
const readyPromise = new Promise<void>((resolve) => {
  resolveReady = resolve
})

if (typeof window !== 'undefined') {
  try {
    window.sessionStorage.removeItem(LEGACY_STORAGE_KEY)
  } catch {
    // storage bloqueado: nada a limpar.
  }
}

/**
 * Libera as consultas que aguardam o bootstrap da sessão. Idempotente.
 * Chamado pelo AuthProvider quando termina de validar (com ou sem usuário).
 */
export function markSessionReady(): void {
  if (readyResolved) return
  readyResolved = true
  resolveReady?.()
  resolveReady = null
}

export function isSessionReady(): boolean {
  return readyResolved
}

/**
 * Espera o bootstrap da sessão, com timeout de segurança: se a validação
 * travar, as consultas seguem como antes em vez de congelar a tela.
 */
export async function awaitSessionReady(timeoutMs = 8000): Promise<void> {
  if (readyResolved) return

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      readyPromise,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Token de link público (onboarding/portal). Nunca persistido. */
export function setAccessToken(token: string | null | undefined) {
  portalAccessToken = typeof token === 'string' && token.trim() ? token : null
}

export function getAccessToken(): string | null {
  return portalAccessToken
}

export function setSessionToken(token: string | null | undefined) {
  currentToken = typeof token === 'string' && token.trim() ? token : null
}

export function getSessionToken(): string | null {
  return currentToken
}

/** organization_id assinado no JWT de sessao; nunca vem de origem do cliente. */
export function getSessionOrganizationId(): string | null {
  const token = getSessionToken()
  if (!token) return null

  try {
    const parts = token.split('.')
    if (parts.length < 2) return null

    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const payload = JSON.parse(atob(padded))
    const value = payload?.organization_id

    return typeof value === 'string' && value.trim() !== '' ? value : null
  } catch {
    return null
  }
}
