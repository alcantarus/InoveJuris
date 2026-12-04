/**
 * Rate limit simples em memória (best-effort por instância).
 * Em serverless cada instância tem seu próprio estado; ainda reduz abuso básico.
 * Para proteção forte, usar WAF/Upstash/Redis.
 */
type Entry = { count: number; resetAt: number }
const buckets = new Map<string, Entry>()

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; remaining: number; resetAt: number } {
  const now = Date.now()
  const entry = buckets.get(key)
  if (!entry || entry.resetAt <= now) {
    const next = { count: 1, resetAt: now + windowMs }
    buckets.set(key, next)
    return { ok: true, remaining: limit - 1, resetAt: next.resetAt }
  }
  if (entry.count >= limit) return { ok: false, remaining: 0, resetAt: entry.resetAt }
  entry.count += 1
  return { ok: true, remaining: Math.max(0, limit - entry.count), resetAt: entry.resetAt }
}

export function getClientIp(request: Request): string {
  const xf = request.headers.get('x-forwarded-for')
  if (xf) return xf.split(',')[0]?.trim() || 'unknown'
  return request.headers.get('x-real-ip') || 'unknown'
}
