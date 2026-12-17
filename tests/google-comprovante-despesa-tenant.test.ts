import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  comprovanteDespesaRoute, LEGADO_GOOGLE_ORGS,
  parseGoogleTenantRoutineSwitch,
} from '@/lib/google/routine-switch'
import { organizationFolder, organizationFolderCollision, tenantAcervoSegments } from '@/lib/files/path'

const env = (v?: string) =>
  ({ GOOGLE_TENANT_COMPROVANTE_DESPESA: v } as unknown as NodeJS.ProcessEnv)

describe('chave do comprovante de despesa por tenant', () => {
  it('organização do Al grava legado mesmo listada (Produção exata, sem duplicar)', () => {
    const e = env(`test:${LEGADO_GOOGLE_ORGS.test}`)
    expect(comprovanteDespesaRoute(
      { environment: 'test', organizationId: LEGADO_GOOGLE_ORGS.test }, e
    )).toBe('legado')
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

describe('pasta do comprovante na conta do escritório', () => {
  it('homologação usa nome da organização + Homologação, nunca test', () => {
    expect(tenantAcervoSegments({
      organizationName: 'Alcântara Advocacia',
      organizationId: LEGADO_GOOGLE_ORGS.test,
      environment: 'test',
      module: 'contratos',
      clientName: 'Maria Silva',
      clientId: 42,
    })).toEqual([
      'Alcântara Advocacia',
      'Homologação',
      'Clientes',
      'Maria Silva (42)',
      'Contratos',
    ])
  })

  it('produção usa nome da organização + Produção', () => {
    expect(tenantAcervoSegments({
      organizationName: 'Alcântara Advocacia',
      organizationId: LEGADO_GOOGLE_ORGS.production,
      environment: 'production',
      module: 'contratos',
      clientName: 'Maria Silva',
      clientId: 42,
    })).toEqual([
      'Alcântara Advocacia',
      'Produção',
      'Clientes',
      'Maria Silva (42)',
      'Contratos',
    ])
  })

  it('nome exato sem sufixo; sufixo só no desempate de colisão comprovada', () => {
    expect(organizationFolder(' Escritório / Central ', 'aaaaaaaa-bbbb'))
      .toBe('Escritório - Central')
    // Homônimas têm o mesmo nome canônico: quem separa é a marca da pasta
    // no Drive, não um sufixo preventivo no caminho.
    expect(organizationFolder('Escritório Central', 'bbbbbbbb-cccc'))
      .toBe('Escritório Central')
    expect(organizationFolder('', 'cccccccc-dddd'))
      .toBe('Organização sem nome')
    expect(organizationFolderCollision('Escritório Central', 'bbbbbbbb-cccc'))
      .toBe('Escritório Central (bbbbbbbb)')
    expect(() => tenantAcervoSegments({
      organizationName: 'X', organizationId: 'org-1', environment: 'staging',
    })).toThrow('environment inválido')
  })
})

describe('rota de arquivos — comprovante migrado', () => {
  const route = readFileSync(join(process.cwd(), 'app/api/files/route.ts'), 'utf8')
  const byId = readFileSync(join(process.cwd(), 'app/api/files/[id]/route.ts'), 'utf8')
  const despesas = readFileSync(join(process.cwd(), 'lib/despesas-financiadas.ts'), 'utf8')

  it('finalidade explícita nas duas chamadas e marcador no índice', () => {
    expect(despesas.match(/purpose: 'comprovante_despesa'/g)).toHaveLength(2)
    expect(despesas).toContain('storage_route: session.storage_route')
    expect(route).toContain('COMPROVANTE_DESPESA_DOC_TYPE_TENANT')
    expect(route).toContain('getGoogleAccessToken(scope)')
    expect(route).toContain("rota === 'bloqueado'")
    expect(route).toContain(".select('id, name')")
    expect(route).toContain('tenantAcervoSegments({')
    expect(route).not.toContain('segmentos = [ctx.environment')
  })

  it('download/exclusão seguem o marcador e conferem ambiente', () => {
    expect(byId).toContain('isGoogleTenantFileMarker(row.document_type)')
    expect(byId).toContain('getGoogleAccessToken(scopeFromSessionContext(ctx))')
    expect(byId).toContain('row.environment !== ctx.environment')
    expect(byId).toContain("contratos: 'contracts'")
  })
})
