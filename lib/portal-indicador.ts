// Portal do indicador: regras puras do link público (token).
//
// Segurança do token:
// - O token em claro só existe no link do indicador e, na ficha, no
//   momento da geração. No banco ele deve ficar como hash SHA-256
//   (coluna indicator_tokens.token_hash, ver SQL-PORTAL-INDICADOR-*).
// - Transição sem quebrar links existentes: enquanto houver linha legada
//   com o token em claro (antes do SQL, ou inserida por tela antiga), a
//   rota pública aceita o legado e migra a linha no uso (grava o hash e
//   limpa o claro). Depois do SQL, o trigger faz o mesmo em qualquer
//   insert/update que ainda traga token em claro.
// - Nunca registrar o token em claro em log nem em chave de rate-limit:
//   as chaves usam o hash.

/** Formato aceito do token apresentado (mesma regra histórica da rota). */
export function isValidPortalTokenFormat(token: unknown): token is string {
  return typeof token === 'string' && token.length >= 16 && token.length <= 256 && !/\s/.test(token)
}

/** Hash SHA-256 (hex) do token — é isto que fica gravado no banco. */
export async function hashPortalToken(token: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Novo token do portal: 32 bytes aleatórios em base64url (43 caracteres). */
export function generatePortalToken(): string {
  const bytes = new Uint8Array(32)
  globalThis.crypto.getRandomValues(bytes)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Limites da rota pública por janela. O portal faz 1 chamada por abertura;
 * 20 aberturas em 5 min por IP+token é folgado para uso legítimo (recargas
 * inclusive) e corta força bruta/abuso. O teto por IP protege contra
 * varredura de muitos tokens a partir da mesma origem.
 */
export const PORTAL_RATE_LIMIT = {
  windowMs: 5 * 60_000,
  perIpAndToken: 20,
  perIp: 60,
} as const

/** Chaves de rate-limit sem expor o token em claro (só o hash). */
export function portalRateLimitKeys(ip: string, tokenHash: string): { perIp: string; perIpAndToken: string } {
  const safeIp = String(ip || 'unknown').slice(0, 64)
  return {
    perIp: `portal-indicador:ip:${safeIp}`,
    perIpAndToken: `portal-indicador:ip-token:${safeIp}:${tokenHash}`,
  }
}

/**
 * Link expirado? Sem expires_at = sem expiração (link fixo). Data inválida
 * gravada conta como expirado (fail-closed: não abre portal com validade
 * ilegível).
 */
export function isPortalLinkExpired(expiresAt: string | null | undefined, now = Date.now()): boolean {
  if (!expiresAt) return false
  const expiry = new Date(expiresAt).getTime()
  return !Number.isFinite(expiry) || expiry <= now
}

/**
 * O erro do PostgREST/Postgres indica que a coluna token_hash ainda não
 * existe (SQL do portal não executado)? Só nesse caso o código degrada
 * para o caminho legado; qualquer outro erro é falha de verdade.
 */
export function isMissingTokenHashColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  const message = String(error.message || '')
  if (!/token_hash/i.test(message)) return false
  return error.code === '42703' || error.code === 'PGRST204' || /does not exist|schema cache|could not find/i.test(message)
}
