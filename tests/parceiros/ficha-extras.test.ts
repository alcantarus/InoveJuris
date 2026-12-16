import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hashPortalToken, isValidPortalTokenFormat } from '@/lib/portal-indicador'

const state = vi.hoisted(() => ({
  selects: [] as { table: string; columns: string }[],
  inserts: [] as { table: string; payload: any }[],
  insertError: null as any,
  insertErrorOnce: null as any,
  legacyToken: 'token-legado-gerado-pelo-banco-1234',
}))

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from(table: string) {
      const query: any = {
        table, op: 'select', payload: null as any, filters: [] as [string, any][],
        select(columns: string) {
          if (query.op === 'select') state.selects.push({ table, columns })
          return query
        },
        eq(column: string, value: any) { query.filters.push([column, value]); return query },
        is() { return query },
        in() { return query },
        order() { return query },
        limit() { return query },
        insert(payload: any) {
          query.op = 'insert'
          query.payload = payload
          state.inserts.push({ table, payload })
          return query
        },
        update() { query.op = 'update'; return query },
        single() {
          if (state.insertErrorOnce) {
            const error = state.insertErrorOnce
            state.insertErrorOnce = null
            return Promise.resolve({ data: null, error })
          }
          if (state.insertError) return Promise.resolve({ data: null, error: state.insertError })
          if (query.payload && 'token_hash' in query.payload) {
            return Promise.resolve({ data: { id: 'link-novo' }, error: null })
          }
          return Promise.resolve({ data: { token: state.legacyToken }, error: null })
        },
        then(resolve: (value: any) => void) {
          const has = (column: string) => query.filters.some(([name]: [string, any]) => name === column)
          const rows: Record<string, any[]> = {
            processes: [{ id: 1, number: '0001' }],
            contracts: has('client_id') ? [{ id: 10 }] : [{ id: 11, indicator_id: 9 }],
            vw_indicator_commission_status: [{ contract_id: 11, remaining_balance: 600 }],
            indicator_tokens: [{ id: 'tok-1', type: 'fixed', is_active: true, created_at: '2026-12-01T00:00:00Z' }],
            commission_payments: [{ id: 5, contract_id: 11, amount_paid: 100, created_at: '2026-12-10T00:00:00Z' }],
            partner_payables: [],
            indicators: [],
          }
          resolve({ data: rows[table] || [], error: null })
        },
      }
      return query
    },
    rpc: vi.fn(async () => ({ data: null, error: null })),
  },
}))
vi.mock('@/lib/env', () => ({ getAppEnv: () => 'test' }))
vi.mock('@/lib/session-token', () => ({ getSessionOrganizationId: () => 'org-1' }))
vi.mock('@/lib/client-guardians', () => ({
  saveClientGuardians: vi.fn(async () => ({ error: null })),
}))

import { fetchFichaExtras, fetchIndicatorTokens, generateTempPortalLink } from '@/lib/parceiros/api-client'

describe('ficha do indicador (aba Indicador)', () => {
  beforeEach(() => {
    state.selects = []
    state.inserts = []
    state.insertError = null
    state.insertErrorOnce = null
  })

  it('tokens e pagamentos não vêm trocados (regressão P1.3)', async () => {
    const extras = await fetchFichaExtras({ clientId: 1, indicatorId: 9 } as any)
    // Aba de acessos ao portal recebe tokens; histórico recebe pagamentos.
    expect(extras.tokens).toHaveLength(1)
    expect(extras.tokens[0]).toMatchObject({ id: 'tok-1', type: 'fixed', is_active: true })
    expect(extras.tokens[0].amount_paid).toBeUndefined()
    expect(extras.commissionPayments).toHaveLength(1)
    expect(extras.commissionPayments[0]).toMatchObject({ id: 5, contract_id: 11, amount_paid: 100 })
    expect(extras.commissionPayments[0].type).toBeUndefined()
  })

  it('listagem de acessos não busca o token em claro', async () => {
    const result = await fetchIndicatorTokens(9)
    expect(result.error).toBeNull()
    const select = state.selects.find((entry) => entry.table === 'indicator_tokens')
    expect(select).toBeTruthy()
    expect(select!.columns.split(',')).not.toContain('token')
    expect(select!.columns.split(',')).not.toContain('token_hash')
  })

  it('link temporário novo grava só o hash e devolve o token uma vez', async () => {
    const result = await generateTempPortalLink(9, '2026-12-17T12:00:00.000Z')
    expect(result.error).toBeNull()
    expect(isValidPortalTokenFormat(result.token)).toBe(true)
    expect(state.inserts).toHaveLength(1)
    const payload = state.inserts[0].payload
    expect(payload).toMatchObject({
      indicator_id: 9, environment: 'test', organization_id: 'org-1',
      type: 'temporary', expires_at: '2026-12-17T12:00:00.000Z', is_active: true, token: null,
    })
    expect(payload.token_hash).toBe(await hashPortalToken(result.token!))
    expect(JSON.stringify(payload)).not.toContain(result.token)
  })

  it('pré-SQL (sem token_hash) degrada para o insert legado', async () => {
    state.insertErrorOnce = { code: '42703', message: 'column indicator_tokens.token_hash does not exist' }
    const result = await generateTempPortalLink(9, '2026-12-17T12:00:00.000Z')
    expect(result).toEqual({ token: state.legacyToken, error: null })
    expect(state.inserts).toHaveLength(2)
    expect(state.inserts[1].payload).not.toHaveProperty('token_hash')
    expect(state.inserts[1].payload).not.toHaveProperty('token')
  })

  it('erro real no insert não é mascarado pelo fallback legado', async () => {
    state.insertError = { code: '42501', message: 'permission denied for table indicator_tokens' }
    const result = await generateTempPortalLink(9, '2026-12-17T12:00:00.000Z')
    expect(result.token).toBeNull()
    expect(result.error).toContain('permission denied')
    expect(state.inserts).toHaveLength(1)
  })
})
