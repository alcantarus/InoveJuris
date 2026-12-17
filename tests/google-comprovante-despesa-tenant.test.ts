import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  comprovanteDespesaRoute, LEGADO_GOOGLE_ORGS,
  parseGoogleTenantRoutineSwitch,
} from '@/lib/google/routine-switch'

const env = (v?: string) =>
  ({ GOOGLE_TENANT_COMPROVANTE_DESPESA: v } as unknown as NodeJS.ProcessEnv)

describe('chave do comprovante de despesa por tenant', () => {
  it('tenant listado usa a conexão dele, por ambiente exato', () => {
    const e = env(`test:${LEGADO_GOOGLE_ORGS.test}`)
    expect(comprovanteDespesaRoute(
      { environment: 'test', organizationId: LEGADO_GOOGLE_ORGS.test }, e
    )).toBe('tenant')
    // Mesma organização em produção não herda a chave de homologação.
    expect(comprovanteDespesaRoute(
      { environment: 'production', organizationId: LEGADO_GOOGLE_ORGS.test }, e
    )).toBe('bloqueado')
  })

  it('sem chave, legado só nas organizações do Al', () => {
    expect(comprovanteDespesaRoute(
      { environment: 'production', organizationId: LEGADO_GOOGLE_ORGS.production }, env()
    )).toBe('legado')
    expect(comprovanteDespesaRoute(
      { environment: 'test', organizationId: LEGADO_GOOGLE_ORGS.test }, env()
    )).toBe('legado')
    expect(comprovanteDespesaRoute(
      { environment: 'production', organizationId: 'outro-escritorio' }, env()
    )).toBe('bloqueado')
    expect(comprovanteDespesaRoute(
      { environment: 'test', organizationId: 'outro-escritorio' }, env()
    )).toBe('bloqueado')
  })

  it('outro escritório com chave usa a conta dele, nunca o legado', () => {
    const e = env('production:outro-escritorio')
    expect(comprovanteDespesaRoute(
      { environment: 'production', organizationId: 'outro-escritorio' }, e
    )).toBe('tenant')
  })

  it('parse ignora lixo e espaços', () => {
    expect(parseGoogleTenantRoutineSwitch(' test:org-1, foo, production:org-2 , :x'))
      .toEqual(new Set(['test:org-1', 'production:org-2']))
    expect(parseGoogleTenantRoutineSwitch(undefined).size).toBe(0)
  })
})

describe('rota de arquivos — só o comprovante migra', () => {
  const route = readFileSync(join(process.cwd(), 'app/api/files/route.ts'), 'utf8')
  const byId = readFileSync(join(process.cwd(), 'app/api/files/[id]/route.ts'), 'utf8')
  const despesas = readFileSync(join(process.cwd(), 'lib/despesas-financiadas.ts'), 'utf8')

  it('finalidade explícita nas duas chamadas e marcador no índice', () => {
    expect(despesas.match(/purpose: 'comprovante_despesa'/g)).toHaveLength(2)
    expect(despesas).toContain('storage_route: session.storage_route')
    expect(route).toContain('COMPROVANTE_DESPESA_DOC_TYPE_TENANT')
    expect(route).toContain('getGoogleAccessToken(scope)')
    expect(route).toContain("rota === 'bloqueado'")
  })

  it('download/exclusão seguem o marcador e conferem ambiente', () => {
    expect(byId).toContain('COMPROVANTE_DESPESA_DOC_TYPE_TENANT')
    expect(byId).toContain('getGoogleAccessToken(scopeFromSessionContext(ctx))')
    expect(byId).toContain('row.environment !== ctx.environment')
    expect(byId).toContain("contratos: 'contracts'")
  })
})
