import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { isSameOriginRequest, requireSameOrigin } from '@/lib/same-origin'
import {
  getClientIp,
  pruneRateLimitBuckets,
  rateLimit,
  rateLimitBucketCount,
  resetRateLimitBuckets,
} from '@/lib/rate-limit'

const req = (headers: Record<string, string> = {}) =>
  new Request('https://app.exemplo.com/api/organization/unified', {
    method: 'POST',
    headers,
  })

describe('M3 requireSameOrigin', () => {
  it('aceita Origin da própria origem', () => {
    expect(isSameOriginRequest(req({ origin: 'https://app.exemplo.com' }))).toBe(true)
    expect(requireSameOrigin(req({ origin: 'https://app.exemplo.com' }))).toBeNull()
  })

  it('recusa Origin cross-site, Origin null e Sec-Fetch-Site cross-site', () => {
    expect(isSameOriginRequest(req({ origin: 'https://evil.example' }))).toBe(false)
    expect(isSameOriginRequest(req({ origin: 'null' }))).toBe(false)
    expect(isSameOriginRequest(req({ 'sec-fetch-site': 'cross-site' }))).toBe(false)
    expect(requireSameOrigin(req({ origin: 'https://evil.example' }))?.status).toBe(403)
  })

  it('sem Origin: Referer de outra origem recusa; sem nenhum dos dois passa (não-navegador)', () => {
    expect(isSameOriginRequest(req({ referer: 'https://evil.example/form' }))).toBe(false)
    expect(isSameOriginRequest(req({ referer: 'https://app.exemplo.com/organizacao' }))).toBe(true)
    expect(isSameOriginRequest(req())).toBe(true)
  })

  it('está aplicado nas mutações de organização/multiarea/parceiros/backup/lawyers/djen', () => {
    const root = path.resolve(__dirname, '../..')
    const files = [
      'app/api/organization/unified/route.ts',
      'app/api/organization/invites/route.ts',
      'app/api/organization/members/route.ts',
      'app/api/multiarea/acesso-usuario/route.ts',
      'app/api/multiarea/catalogo/route.ts',
      'app/api/multiarea/organizacao-areas/route.ts',
      'app/api/parceiros/_shared.ts',
      'app/api/backup/generate/route.ts',
      'app/api/backup/restore/route.ts',
      'app/api/backup/request/route.ts',
      'app/api/lawyers/route.ts',
      'app/api/djen-sync/route.ts',
    ]
    for (const file of files) {
      const source = readFileSync(path.join(root, file), 'utf8')
      expect(source, file).toMatch(/requireSameOrigin|isSameOriginRequest/)
    }
    // Parceiros: toda mutação lê corpo via _shared.readBody (onde a
    // checagem mora); nenhuma rota de mutação pode pular o readBody.
    const mutationRoutes = [
      'app/api/parceiros/route.ts',
      'app/api/parceiros/campos-area/route.ts',
      'app/api/parceiros/contas-a-pagar/route.ts',
      'app/api/parceiros/guarda/route.ts',
      'app/api/parceiros/responsavel-rapido/route.ts',
      'app/api/parceiros/[id]/dados-area/route.ts',
      'app/api/parceiros/[id]/fornecedor/route.ts',
      'app/api/parceiros/[id]/roles/route.ts',
    ]
    for (const file of mutationRoutes) {
      expect(readFileSync(path.join(root, file), 'utf8'), file).toContain('readBody(request)')
    }
  })
})

describe('M4 rate-limit TTL e IP da plataforma', () => {
  beforeEach(() => resetRateLimitBuckets())

  it('bucket vencido é expurgado (mapa não cresce para sempre)', () => {
    const t0 = 1_000_000
    rateLimit('a', 5, 1000, t0)
    rateLimit('b', 5, 1000, t0)
    expect(rateLimitBucketCount()).toBe(2)
    expect(pruneRateLimitBuckets(t0 + 1001)).toBe(2)
    expect(rateLimitBucketCount()).toBe(0)
  })

  it('janela vencida reabre o limite', () => {
    const t0 = 2_000_000
    expect(rateLimit('k', 1, 1000, t0).ok).toBe(true)
    expect(rateLimit('k', 1, 1000, t0 + 10).ok).toBe(false)
    expect(rateLimit('k', 1, 1000, t0 + 1001).ok).toBe(true)
  })

  it('IP: header da plataforma vence; primeiro XFF forjado não troca o bucket', () => {
    expect(
      getClientIp(req({ 'x-vercel-forwarded-for': '203.0.113.9', 'x-forwarded-for': '1.2.3.4' }))
    ).toBe('203.0.113.9')
    expect(getClientIp(req({ 'x-real-ip': '203.0.113.10', 'x-forwarded-for': '1.2.3.4' }))).toBe(
      '203.0.113.10'
    )
    // Só XFF: vale o último salto (proxy mais próximo), não o primeiro.
    expect(getClientIp(req({ 'x-forwarded-for': '1.2.3.4, 203.0.113.11' }))).toBe('203.0.113.11')
    expect(getClientIp(req({ 'x-forwarded-for': 'nao-e-ip' }))).toBe('unknown')
    expect(getClientIp(req())).toBe('unknown')
  })
})
