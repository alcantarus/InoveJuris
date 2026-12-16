/**
 * Rate limit simples em memória (best-effort por instância).
 * Em serverless cada instância tem seu próprio estado; ainda reduz abuso básico.
 * Para proteção forte, usar WAF/Upstash/Redis.
 *
 * M4 (auditoria 16/12/2026):
 * - TTL com expurgo: buckets vencidos são removidos (varredura periódica e
 *   teto de tamanho), o mapa não cresce para sempre por IP/token.
 * - IP da plataforma: nunca o primeiro `x-forwarded-for` (valor que o
 *   cliente pode forjar para trocar de bucket a cada requisição). Ordem:
 *   `x-vercel-forwarded-for` (gravado pela Vercel), `x-real-ip` (proxy da
 *   plataforma) e, por último, o ÚLTIMO salto do `x-forwarded-for` (o que o
 *   proxy mais próximo acrescentou). Valor fora do formato de IP vira
 *   'unknown' — header gigante/forjado não vira chave de mapa.
 */
type Entry = { count: number; resetAt: number }
const buckets = new Map<string, Entry>()

/** Teto de buckets vivos; acima disso expurga vencidos e os mais antigos. */
export const RATE_LIMIT_MAX_BUCKETS = 10_000
const SWEEP_EVERY_CALLS = 256
let callsSinceSweep = 0

/** Remove buckets vencidos. Retorna quantos saíram. */
export function pruneRateLimitBuckets(now = Date.now()): number {
  let removed = 0
  for (const [key, entry] of buckets) {
    if (entry.resetAt <= now) {
      buckets.delete(key)
      removed += 1
    }
  }
  return removed
}

function enforceBucketCap(now: number) {
  if (buckets.size <= RATE_LIMIT_MAX_BUCKETS) return
  pruneRateLimitBuckets(now)
  // Ainda acima do teto: despeja os mais antigos (Map preserva inserção).
  while (buckets.size > RATE_LIMIT_MAX_BUCKETS) {
    const oldest = buckets.keys().next().value
    if (oldest === undefined) break
    buckets.delete(oldest)
  }
}

/** Só para teste/diagnóstico: quantos buckets vivos existem. */
export function rateLimitBucketCount(): number {
  return buckets.size
}

/** Só para teste: zera o estado em memória. */
export function resetRateLimitBuckets(): void {
  buckets.clear()
  callsSinceSweep = 0
}

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now()
): { ok: boolean; remaining: number; resetAt: number } {
  callsSinceSweep += 1
  if (callsSinceSweep >= SWEEP_EVERY_CALLS) {
    callsSinceSweep = 0
    pruneRateLimitBuckets(now)
  }
  const entry = buckets.get(key)
  if (!entry || entry.resetAt <= now) {
    const next = { count: 1, resetAt: now + windowMs }
    // Reinsere no fim: a ordem do Map vira ordem de uso recente p/ despejo.
    buckets.delete(key)
    buckets.set(key, next)
    enforceBucketCap(now)
    return { ok: true, remaining: limit - 1, resetAt: next.resetAt }
  }
  if (entry.count >= limit) return { ok: false, remaining: 0, resetAt: entry.resetAt }
  entry.count += 1
  return { ok: true, remaining: Math.max(0, limit - entry.count), resetAt: entry.resetAt }
}

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/
const IPV6_RE = /^[0-9a-fA-F:]{2,45}$/

function cleanIp(value: string | null | undefined): string | null {
  const ip = String(value ?? '').trim().replace(/^\[|\]$/g, '')
  if (!ip || ip.length > 45) return null
  if (IPV4_RE.test(ip)) {
    return ip.split('.').every((part) => Number(part) <= 255) ? ip : null
  }
  if (ip.includes(':') && IPV6_RE.test(ip)) return ip.toLowerCase()
  return null
}

function lastForwardedIp(header: string | null): string | null {
  if (!header) return null
  const parts = header.split(',')
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const ip = cleanIp(parts[i])
    if (ip) return ip
  }
  return null
}

export function getClientIp(request: Request): string {
  // Header que a plataforma grava (Vercel): o cliente não controla.
  const platform = lastForwardedIp(request.headers.get('x-vercel-forwarded-for'))
  if (platform) return platform
  const realIp = cleanIp(request.headers.get('x-real-ip'))
  if (realIp) return realIp
  // Último salto do XFF = quem o proxy mais próximo viu; o primeiro é
  // texto livre do cliente e servia para escapar do limite trocando o IP.
  return lastForwardedIp(request.headers.get('x-forwarded-for')) ?? 'unknown'
}
