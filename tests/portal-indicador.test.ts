import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PORTAL_RATE_LIMIT, generatePortalToken, hashPortalToken, isMissingTokenHashColumn,
  isPortalLinkExpired, isValidPortalTokenFormat, portalRateLimitKeys,
} from '@/lib/portal-indicador'
import { activeFixedToken, portalTokenStatus } from '@/components/parceiros/parceiros-logic'

const state = vi.hoisted(() => ({
  rows: [] as any[],
  updates: [] as any[],
  hashColumn: true,
  selectError: null as any,
}))

vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => ({
    from(table: string) {
      const query: any = {
        table, op: 'select', payload: null as any, filters: [] as [string, any][],
        select() { return query },
        eq(column: string, value: any) { query.filters.push([column, value]); return query },
        update(payload: any) { query.op = 'update'; query.payload = payload; return query },
        maybeSingle() {
          if (state.selectError) return Promise.resolve({ data: null, error: state.selectError })
          const byHash = query.filters.some(([column]: [string, any]) => column === 'token_hash')
          if (byHash && !state.hashColumn) {
            return Promise.resolve({
              data: null,
              error: { code: '42703', message: 'column indicator_tokens.token_hash does not exist' },
            })
          }
          const row = state.rows.find((candidate) =>
            query.filters.every(([column, value]: [string, any]) => candidate[column] === value))
          return Promise.resolve({ data: row ? { ...row } : null, error: null })
        },
        then(resolve: (value: any) => void) {
          if (query.op === 'update') {
            state.updates.push({ table, payload: query.payload, filters: query.filters })
            resolve({ data: null, error: null })
          } else {
            resolve({ data: [], error: null })
          }
        },
      }
      return query
    },
  }),
}))

import { POST } from '@/app/api/public/indicator-portal/route'

let ipCounter = 0
function callPortal(token: string, ip = `10.0.0.${++ipCounter}`) {
  return POST(new Request('http://localhost/api/public/indicator-portal', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://localhost',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify({ token }),
  }))
}

async function linkRow(overrides: Record<string, unknown> = {}) {
  const token = 'token-de-teste-do-portal-1234567890'
  return {
    token,
    row: {
      id: 'link-1', indicator_id: 9, token: null, token_hash: await hashPortalToken(token),
      is_active: true, expires_at: null, environment: 'production', organization_id: 'org-1',
      indicators: { name: 'Maria Indicadora', organization_id: 'org-1', environment: 'production' },
      ...overrides,
    },
  }
}

describe('portal do indicador: regras puras do token', () => {
  it('hash SHA-256 confere com vetor conhecido e não contém o token', async () => {
    expect(await hashPortalToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })

  it('token gerado tem formato válido e não se repete', () => {
    const a = generatePortalToken()
    const b = generatePortalToken()
    expect(a).toHaveLength(43)
    expect(isValidPortalTokenFormat(a)).toBe(true)
    expect(a).not.toBe(b)
    expect(isValidPortalTokenFormat('curto')).toBe(false)
    expect(isValidPortalTokenFormat('com espaco no meio do token inteiro')).toBe(false)
    expect(isValidPortalTokenFormat(123)).toBe(false)
  })

  it('expiração: sem validade não expira, vencida/inválida expira', () => {
    const now = new Date('2026-12-16T12:00:00Z').getTime()
    expect(isPortalLinkExpired(null, now)).toBe(false)
    expect(isPortalLinkExpired('2026-12-17T12:00:00Z', now)).toBe(false)
    expect(isPortalLinkExpired('2026-12-15T12:00:00Z', now)).toBe(true)
    expect(isPortalLinkExpired('data-ilegivel', now)).toBe(true)
  })

  it('chaves de rate-limit usam o hash, nunca o token em claro', async () => {
    const token = generatePortalToken()
    const keys = portalRateLimitKeys('203.0.113.7', await hashPortalToken(token))
    expect(keys.perIp).toContain('203.0.113.7')
    expect(keys.perIpAndToken).not.toContain(token)
  })

  it('ficha: link fixo com validade vencida aparece expirado e não é o ativo', () => {
    const now = new Date('2026-12-16T12:00:00Z')
    const expiredFixed = { id: '1', type: 'fixed', is_active: true, expires_at: '2026-12-15T12:00:00Z' }
    expect(portalTokenStatus(expiredFixed, now).label).toBe('Expirado')
    expect(activeFixedToken([expiredFixed], now)).toBeNull()
    expect(activeFixedToken([{ id: '2', type: 'fixed', is_active: true }], now)?.id).toBe('2')
  })

  it('só erro de coluna token_hash ausente degrada para o legado', () => {
    expect(isMissingTokenHashColumn({ code: '42703', message: 'column indicator_tokens.token_hash does not exist' })).toBe(true)
    expect(isMissingTokenHashColumn({ code: 'PGRST204', message: "Could not find the 'token_hash' column" })).toBe(true)
    expect(isMissingTokenHashColumn({ code: '42501', message: 'permission denied for table indicator_tokens' })).toBe(false)
    expect(isMissingTokenHashColumn(null)).toBe(false)
  })
})

describe('rota pública do portal do indicador', () => {
  beforeEach(() => {
    state.rows = []
    state.updates = []
    state.hashColumn = true
    state.selectError = null
  })

  it('link com hash abre o portal', async () => {
    const { token, row } = await linkRow()
    state.rows = [row]
    const response = await callPortal(token)
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body).toMatchObject({ success: true, indicator_name: 'Maria Indicadora', processes: [] })
  })

  it('link legado em claro continua abrindo e migra para hash no uso', async () => {
    const { token, row } = await linkRow()
    state.rows = [{ ...row, token, token_hash: null }]
    const response = await callPortal(token)
    expect(response.status).toBe(200)
    const migration = state.updates.find((update) => update.payload.token_hash)
    expect(migration).toBeTruthy()
    expect(migration.payload).toEqual({ token_hash: await hashPortalToken(token), token: null })
    expect(migration.filters).toContainEqual(['id', 'link-1'])
    expect(migration.filters).toContainEqual(['organization_id', 'org-1'])
    expect(migration.filters).toContainEqual(['environment', 'production'])
  })

  it('antes do SQL (sem coluna token_hash) o link legado abre sem migrar', async () => {
    const { token, row } = await linkRow()
    state.hashColumn = false
    state.rows = [{ ...row, token, token_hash: null }]
    const response = await callPortal(token)
    expect(response.status).toBe(200)
    expect(state.updates.some((update) => update.payload.token_hash)).toBe(false)
  })

  it('link expirado recebe mensagem clara de expiração', async () => {
    const { token, row } = await linkRow({ expires_at: '2020-01-01T00:00:00Z' })
    state.rows = [row]
    const response = await callPortal(token)
    const body = await response.json()
    expect(response.status).toBe(410)
    expect(body.error).toContain('expirou')
    expect(body.error).toContain('Peça um novo link')
  })

  it('token inexistente e revogado têm a mesma resposta (não vaza existência)', async () => {
    const { token, row } = await linkRow({ is_active: false })
    state.rows = [row]
    const revoked = await callPortal(token)
    const missing = await callPortal('token-que-nao-existe-1234567890ab')
    expect(revoked.status).toBe(404)
    expect(missing.status).toBe(404)
    expect((await revoked.json()).error).toBe((await missing.json()).error)
  })

  it('erro de banco vira 503 genérico, não "link inválido"', async () => {
    state.selectError = { code: '08006', message: 'connection failure' }
    const response = await callPortal('token-qualquer-1234567890abcdef')
    expect(response.status).toBe(503)
    expect((await response.json()).error).not.toContain('inválido')
  })

  it('rate-limit por IP+token corta tentativas repetidas com 429 claro', async () => {
    const ip = '198.51.100.23'
    const token = 'token-de-forca-bruta-1234567890ab'
    let last: Response | null = null
    for (let attempt = 0; attempt <= PORTAL_RATE_LIMIT.perIpAndToken; attempt++) {
      last = await callPortal(token, ip)
    }
    expect(last!.status).toBe(429)
    expect(last!.headers.get('Retry-After')).toBeTruthy()
    const body = await last!.json()
    expect(body.error).toContain('Muitas tentativas')
    expect(body.error).not.toContain('inválido')
  })
})
