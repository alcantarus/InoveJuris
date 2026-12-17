import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  acervoManualDocType, acervoManualRoute, comprovanteDespesaRoute,
  documentosGeradosRoute, isGoogleTenantFileMarker,
  isLegacyGoogleRoutineFile, LEGADO_GOOGLE_ORGS,
  marketingAcervoRoute, modelosVersoesRoute,
} from '@/lib/google/routine-switch'
import { folderPath, tenantAcervoSegments } from '@/lib/files/path'

const env = (v?: string) =>
  ({ GOOGLE_TENANT_ACERVO_MANUAL: v } as unknown as NodeJS.ProcessEnv)

describe('chave do Acervo manual por tenant', () => {
  it('organização do Al grava legado mesmo listada (Produção exata, sem duplicar)', () => {
    const e = env(`test:${LEGADO_GOOGLE_ORGS.test}`)
    expect(acervoManualRoute(
      { environment: 'test', organizationId: LEGADO_GOOGLE_ORGS.test }, e
    )).toBe('legado')
    expect(acervoManualRoute(
      { environment: 'production', organizationId: LEGADO_GOOGLE_ORGS.test }, e
    )).toBe('bloqueado')
  })

  it('sem chave, legado só nas organizações do Al; outro escritório bloqueado', () => {
    expect(acervoManualRoute(
      { environment: 'production', organizationId: LEGADO_GOOGLE_ORGS.production }, env()
    )).toBe('legado')
    expect(acervoManualRoute(
      { environment: 'test', organizationId: LEGADO_GOOGLE_ORGS.test }, env()
    )).toBe('legado')
    expect(acervoManualRoute(
      { environment: 'production', organizationId: 'outro-escritorio' }, env()
    )).toBe('bloqueado')
    expect(acervoManualRoute(
      { environment: 'test', organizationId: 'outro-escritorio' }, env()
    )).toBe('bloqueado')
  })

  it('chaves das rotinas são independentes', () => {
    const e = {
      GOOGLE_TENANT_ACERVO_MANUAL: `test:${LEGADO_GOOGLE_ORGS.test}`,
    } as unknown as NodeJS.ProcessEnv
    const scope = { environment: 'test' as const, organizationId: LEGADO_GOOGLE_ORGS.test }
    expect(acervoManualRoute(scope, e)).toBe('legado')
    expect(comprovanteDespesaRoute(scope, e)).toBe('legado')
  })
})

describe('marcador do Acervo manual no índice', () => {
  it('modelo preserva identidade; demais viram acervo_manual', () => {
    expect(acervoManualDocType('modelo', 'tenant')).toBe('modelo_google_tenant')
    expect(acervoManualDocType('modelo', 'legado')).toBe('modelo')
    expect(acervoManualDocType(undefined, 'tenant')).toBe('acervo_manual_google_tenant')
    expect(acervoManualDocType(undefined, 'legado')).toBe('acervo_manual')
  })

  it('marcador forjado pelo navegador é descartado', () => {
    expect(acervoManualDocType('acervo_manual_google_tenant', 'legado'))
      .toBe('acervo_manual')
    expect(acervoManualDocType('comprovante_despesa_google_tenant', 'tenant'))
      .toBe('acervo_manual_google_tenant')
  })

  it('download/exclusão reconhecem tenant e legado das duas rotinas', () => {
    expect(isGoogleTenantFileMarker('acervo_manual_google_tenant')).toBe(true)
    expect(isGoogleTenantFileMarker('modelo_google_tenant')).toBe(true)
    expect(isGoogleTenantFileMarker('comprovante_despesa_google_tenant')).toBe(true)
    expect(isGoogleTenantFileMarker('acervo_manual')).toBe(false)
    expect(isLegacyGoogleRoutineFile('acervo_manual')).toBe(true)
    expect(isLegacyGoogleRoutineFile('modelo')).toBe(true)
    expect(isLegacyGoogleRoutineFile('comprovante_despesa')).toBe(true)
    // Documento gerado ainda não migrado não é arquivo manual legado.
    expect(isLegacyGoogleRoutineFile('Contrato')).toBe(false)
    expect(isLegacyGoogleRoutineFile(null)).toBe(false)
  })
})

describe('árvore do Acervo manual na conta do escritório', () => {
  it('tudo do cliente em Clientes/<Cliente>, Marketing separado, sem test/production', () => {
    const base = {
      organizationName: 'InoveJuris Demonstração',
      organizationId: LEGADO_GOOGLE_ORGS.test,
      environment: 'test',
    }
    expect(tenantAcervoSegments({ ...base, module: 'clientes', clientName: 'Maria Silva', clientId: 42 }))
      .toEqual(['InoveJuris Demonstração', 'Homologação', 'Clientes', 'Maria Silva (42)', 'Anexos'])
    expect(tenantAcervoSegments({ ...base, module: 'documentos', clientName: 'Maria Silva', clientId: 42 }))
      .toEqual(['InoveJuris Demonstração', 'Homologação', 'Clientes', 'Maria Silva (42)', 'Documentos gerados'])
    expect(tenantAcervoSegments({ ...base, module: 'marketing' }))
      .toEqual(['InoveJuris Demonstração', 'Homologação', 'Marketing'])
  })
})

describe('rota de arquivos — Acervo manual migrado', () => {
  const route = readFileSync(join(process.cwd(), 'app/api/files/route.ts'), 'utf8')
  const byId = readFileSync(join(process.cwd(), 'app/api/files/[id]/route.ts'), 'utf8')
  const storage = readFileSync(join(process.cwd(), 'lib/storage-client.ts'), 'utf8')

  it('finalidade explícita nas duas chamadas, com storage_route no complete', () => {
    expect(storage.match(/purpose: 'acervo_manual'/g)).toHaveLength(2)
    expect(storage).toContain('storage_route: sessao.storage_route')
    expect(route).toContain('acervoManualRoute(escopoRotina)')
    expect(route).toContain('acervoManualDocType(body.document_type, storageRoute)')
  })

  it('sem conexão é 409 (não cai para Supabase) e chamada sem finalidade não contorna', () => {
    expect(route).toContain("if (rota === 'bloqueado') return fail(msgSemConexao, 409)")
    expect(route).toContain('const ehAcervoManual = !ehComprovanteDespesa && modulo !== \'contratos\'')
    expect(storage).toContain('Tenant sem conexão recebe 409')
  })

  it('download/exclusão seguem o marcador e legado só do Al', () => {
    expect(byId).toContain('isGoogleTenantFileMarker(row.document_type)')
    expect(byId).toContain('isLegacyGoogleRoutineFile(row.document_type)')
    expect(byId).toContain('getGoogleAccessToken(scopeFromSessionContext(ctx))')
  })
})

describe('todas as rotinas do Acervo voltam ao caminho que funcionava (Al)', () => {
  it('manual, comprovante, Marketing, gerados e modelos: legado mesmo com chaves ligadas', () => {
    const e = {
      GOOGLE_TENANT_ACERVO_MANUAL:
        `production:${LEGADO_GOOGLE_ORGS.production},test:${LEGADO_GOOGLE_ORGS.test}`,
      GOOGLE_TENANT_COMPROVANTE_DESPESA:
        `production:${LEGADO_GOOGLE_ORGS.production},test:${LEGADO_GOOGLE_ORGS.test}`,
      GOOGLE_TENANT_DOCUMENTOS_GERADOS:
        `production:${LEGADO_GOOGLE_ORGS.production},test:${LEGADO_GOOGLE_ORGS.test}`,
      GOOGLE_TENANT_MODELOS_VERSOES:
        `production:${LEGADO_GOOGLE_ORGS.production},test:${LEGADO_GOOGLE_ORGS.test}`,
    } as unknown as NodeJS.ProcessEnv
    for (const route of [
      acervoManualRoute, comprovanteDespesaRoute, marketingAcervoRoute,
      documentosGeradosRoute, modelosVersoesRoute,
    ]) {
      expect(route(
        { environment: 'production', organizationId: LEGADO_GOOGLE_ORGS.production }, e
      )).toBe('legado')
      expect(route(
        { environment: 'test', organizationId: LEGADO_GOOGLE_ORGS.test }, e
      )).toBe('legado')
    }
  })

  it('anexo de cliente cai em Produção/Clientes/<Cliente>/Anexos, nunca Produção (1)', () => {
    expect(folderPath({
      organizationName: 'Alcântara Advocacia',
      organizationId: LEGADO_GOOGLE_ORGS.production,
      environment: 'production',
      module: 'clientes',
      clientName: 'Maria Silva',
      clientId: 42,
    })).toEqual([
      'Acervo', 'Alcântara Advocacia', 'Produção',
      'Clientes', 'Maria Silva (42)', 'Anexos',
    ])
  })
})

describe('Marketing volta ao caminho que funcionava (organizações do Al)', () => {
  it('produção e homologação do Al gravam legado mesmo com a chave tenant ligada', () => {
    const e = env(
      `production:${LEGADO_GOOGLE_ORGS.production},test:${LEGADO_GOOGLE_ORGS.test}`
    )
    expect(marketingAcervoRoute(
      { environment: 'production', organizationId: LEGADO_GOOGLE_ORGS.production }, e
    )).toBe('legado')
    expect(marketingAcervoRoute(
      { environment: 'test', organizationId: LEGADO_GOOGLE_ORGS.test }, e
    )).toBe('legado')
  })

  it('outro escritório: tenant só com chave, senão bloqueado (nunca conta do Al)', () => {
    const scope = { environment: 'production' as const, organizationId: 'outro-escritorio' }
    expect(marketingAcervoRoute(scope, env('production:outro-escritorio'))).toBe('tenant')
    expect(marketingAcervoRoute(scope, env())).toBe('bloqueado')
  })

  it('caminho legado do Marketing é o canônico Produção/Marketing', () => {
    expect(folderPath({
      organizationName: 'Alcântara Advocacia',
      organizationId: LEGADO_GOOGLE_ORGS.production,
      environment: 'production',
      module: 'marketing',
    })).toEqual(['Acervo', 'Alcântara Advocacia', 'Produção', 'Marketing'])
  })
})
