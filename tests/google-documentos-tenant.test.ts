import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { GoogleConnectionPublic } from '@/lib/google/connection'
import {
  googleTokenForIndexedFile,
  resolveGoogleAcervoDrive,
} from '@/lib/google/acervo-drive'
import {
  acervoManualRoute,
  documentoGeradoDocType,
  documentosGeradosRoute,
  isGoogleTenantFileMarker,
  isLegacyGoogleRoutineFile,
  LEGADO_GOOGLE_ORGS,
  modeloVersaoDocType,
  modelosVersoesRoute,
} from '@/lib/google/routine-switch'

const envGerados = (v?: string) =>
  ({ GOOGLE_TENANT_DOCUMENTOS_GERADOS: v } as unknown as NodeJS.ProcessEnv)
const envModelos = (v?: string) =>
  ({ GOOGLE_TENANT_MODELOS_VERSOES: v } as unknown as NodeJS.ProcessEnv)

describe('chaves de Documentos gerados e versões de modelo', () => {
  it('cada chave vale só no ambiente exato e são independentes', () => {
    const scope = {
      environment: 'test' as const,
      organizationId: LEGADO_GOOGLE_ORGS.test,
    }
    // Organizações do Al: Acervo sempre legado (Homologação/Produção
    // exatas, sem árvore duplicada), mesmo com as chaves ligadas.
    expect(documentosGeradosRoute(scope, envGerados(`test:${scope.organizationId}`)))
      .toBe('legado')
    expect(modelosVersoesRoute(scope, envGerados(`test:${scope.organizationId}`)))
      .toBe('legado')
    expect(modelosVersoesRoute(scope, envModelos(`test:${scope.organizationId}`)))
      .toBe('legado')
    // Outro escritório: cada chave vale só na rotina dela.
    const outro = { environment: 'test' as const, organizationId: 'outro-escritorio' }
    expect(documentosGeradosRoute(outro, envGerados('test:outro-escritorio')))
      .toBe('tenant')
    expect(modelosVersoesRoute(outro, envGerados('test:outro-escritorio')))
      .toBe('bloqueado')
    expect(modelosVersoesRoute(outro, envModelos('test:outro-escritorio')))
      .toBe('tenant')
    expect(documentosGeradosRoute(
      { environment: 'production', organizationId: scope.organizationId },
      envGerados(`test:${scope.organizationId}`)
    )).toBe('bloqueado')
    expect(acervoManualRoute(scope, envGerados(`test:${scope.organizationId}`)))
      .toBe('legado')
  })

  it('sem chave, legado só nas organizações do Al', () => {
    for (const route of [documentosGeradosRoute, modelosVersoesRoute]) {
      expect(route(
        { environment: 'production', organizationId: LEGADO_GOOGLE_ORGS.production },
        {} as NodeJS.ProcessEnv
      )).toBe('legado')
      expect(route(
        { environment: 'test', organizationId: 'outro-escritorio' },
        {} as NodeJS.ProcessEnv
      )).toBe('bloqueado')
    }
  })

  it('marcadores distinguem origem e sobrevivem à chave desligada', () => {
    expect(documentoGeradoDocType('tenant')).toBe('documento_gerado_google_tenant')
    expect(documentoGeradoDocType('legado')).toBe('documento_gerado')
    expect(modeloVersaoDocType('tenant')).toBe('modelo_versao_google_tenant')
    expect(modeloVersaoDocType('legado')).toBe('modelo_versao')
    expect(isGoogleTenantFileMarker('documento_gerado_google_tenant')).toBe(true)
    expect(isGoogleTenantFileMarker('modelo_versao_google_tenant')).toBe(true)
    expect(isLegacyGoogleRoutineFile('documento_gerado')).toBe(true)
    expect(isLegacyGoogleRoutineFile('modelo_versao')).toBe(true)
  })
})

describe('destino na conta do escritório', () => {
  const status: GoogleConnectionPublic = {
    connected: true,
    status: 'connected',
    environment: 'test',
    organizationId: LEGADO_GOOGLE_ORGS.test,
    googleAccountEmail: null,
    googleAccountName: null,
    googleAccountPicture: null,
    scopes: [],
    acervoFolderId: 'pasta-acervo-tenant',
    acervoFolderName: 'InoveJuris/Acervo',
    backupFolderId: null,
    backupFolderName: null,
    connectedBy: 1,
    connectedAt: null,
    lastTestAt: null,
    lastError: null,
  }

  it('gerado cai em Clientes/<Cliente>/Documentos gerados', async () => {
    const destino = await resolveGoogleAcervoDrive(
      {
        route: 'tenant',
        environment: 'test',
        organizationId: LEGADO_GOOGLE_ORGS.test,
        organizationName: 'InoveJuris Demonstração',
        module: 'documentos',
        clientName: 'Maria Silva',
        clientId: 42,
        actorId: 7,
        blockedMessage: 'sem conexão',
      },
      {
        getStatus: async () => status,
        getTenantToken: async () => 'token-tenant',
        driveConfig: () => { throw new Error('legado não pode ser consultado') },
      }
    )
    expect(destino).toMatchObject({
      route: 'tenant',
      token: 'token-tenant',
      rootFolderId: 'pasta-acervo-tenant',
      organizationSegmentIndex: 0,
      segments: [
        'InoveJuris Demonstração',
        'Homologação',
        'Clientes',
        'Maria Silva (42)',
        'Documentos gerados',
      ],
    })
  })

  it('versão de modelo cai em Modelos e cria pasta Acervo se faltar', async () => {
    const ensureFolders = vi.fn(async () => status)
    const destino = await resolveGoogleAcervoDrive(
      {
        route: 'tenant',
        environment: 'test',
        organizationId: LEGADO_GOOGLE_ORGS.test,
        organizationName: 'InoveJuris Demonstração',
        module: 'documentos',
        actorId: 7,
        blockedMessage: 'sem conexão',
      },
      {
        getStatus: async () => ({ ...status, acervoFolderId: null }),
        ensureFolders,
        getTenantToken: async () => 'token-tenant',
      }
    )
    expect(ensureFolders).toHaveBeenCalledWith(
      { environment: 'test', organizationId: LEGADO_GOOGLE_ORGS.test },
      7
    )
    expect(destino.segments).toEqual([
      'InoveJuris Demonstração',
      'Homologação',
      'Modelos',
    ])
  })

  it('bloqueado e tenant sem conexão falham sem consultar legado', async () => {
    const driveConfig = vi.fn(() => {
      throw new Error('legado não pode ser consultado')
    })
    await expect(resolveGoogleAcervoDrive(
      {
        route: 'bloqueado',
        environment: 'test',
        organizationId: 'outro-escritorio',
        module: 'documentos',
        actorId: 7,
        blockedMessage: 'conecte a conta',
      },
      { driveConfig }
    )).rejects.toThrow('conecte a conta')
    await expect(resolveGoogleAcervoDrive(
      {
        route: 'tenant',
        environment: 'test',
        organizationId: 'outro-escritorio',
        module: 'documentos',
        actorId: 7,
        blockedMessage: 'conecte a conta',
      },
      {
        getStatus: async () => ({ ...status, connected: false, status: 'not_connected' }),
        driveConfig,
      }
    )).rejects.toThrow('conecte a conta')
    expect(driveConfig).not.toHaveBeenCalled()
  })

  it('legado do Al usa a mesma árvore abaixo de Acervo', async () => {
    const destino = await resolveGoogleAcervoDrive(
      {
        route: 'legado',
        environment: 'production',
        organizationId: LEGADO_GOOGLE_ORGS.production,
        organizationName: 'Alcântara Advocacia',
        module: 'documentos',
        clientName: 'Maria Silva',
        clientId: 42,
        actorId: 7,
        blockedMessage: 'sem conexão',
      },
      {
        driveConfig: () => ({
          clientEmail: '',
          privateKey: '',
          rootFolderId: 'raiz-legada',
        }),
        getLegacyToken: async () => 'token-legado',
      }
    )
    expect(destino.segments).toEqual([
      'Acervo',
      'Alcântara Advocacia',
      'Produção',
      'Clientes',
      'Maria Silva (42)',
      'Documentos gerados',
    ])
    expect(destino.organizationSegmentIndex).toBe(1)
  })
})

describe('download pelo marcador', () => {
  it('arquivo tenant lê da conta do escritório mesmo sem chave ligada', async () => {
    const getTenantToken = vi.fn(async () => 'token-tenant')
    await expect(googleTokenForIndexedFile(
      {
        organization_id: 'outro-escritorio',
        environment: 'test',
        module: 'documentos',
        document_type: 'modelo_versao_google_tenant',
      },
      'sem conexão',
      { getTenantToken }
    )).resolves.toBe('token-tenant')
    expect(getTenantToken).toHaveBeenCalledWith({
      environment: 'test',
      organizationId: 'outro-escritorio',
    })
  })

  it('documento/modelo legado de outro escritório nunca lê da conta do Al', async () => {
    const driveConfig = vi.fn(() => ({
      clientEmail: '',
      privateKey: '',
      rootFolderId: 'raiz-legada',
    }))
    await expect(googleTokenForIndexedFile(
      {
        organization_id: 'outro-escritorio',
        environment: 'test',
        module: 'documentos',
        document_type: null,
      },
      'sem conexão',
      { driveConfig }
    )).rejects.toThrow('sem conexão')
    expect(driveConfig).not.toHaveBeenCalled()
  })
})

describe('rotinas ligadas no servidor', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

  it('avulso, lote e retry convergem para saveGeneratedToAcervo', () => {
    expect(read('lib/documents/service.ts')).toContain('deps.saveToAcervo ?? saveGeneratedToAcervo')
    expect(read('lib/documents/batch.ts')).toContain('deps.saveToAcervo ?? saveGeneratedToAcervo')
    const save = read('lib/documents/acervo-save.ts')
    expect(save).toContain('documentosGeradosRoute({')
    expect(save).toContain('document_type: documentoGeradoDocType(destino.route)')
    expect(save).not.toContain('driveConfigFromEnv')
  })

  it('versões do editor/upload e leitura do modelo seguem marcador', () => {
    const versions = read('lib/documents/template-versions.ts')
    expect(versions).toContain('modelosVersoesRoute({')
    expect(versions).toContain('document_type: modeloVersaoDocType(destino.route)')
    expect(versions).not.toContain('driveConfigFromEnv')
    const load = read('lib/documents/acervo.ts')
    expect(load).toContain('googleTokenForIndexedFile(file, MSG_MODELOS_VERSOES_SEM_CONEXAO)')
    expect(load).toContain('module, document_type, client_id')
    expect(load).not.toContain('driveConfigFromEnv')
  })

  it('download direto bloqueia Documentos legado fora das organizações do Al', () => {
    const byId = read('app/api/files/[id]/route.ts')
    expect(byId).toContain("row.module === 'documentos'")
    expect(byId).toContain('isGoogleTenantFileMarker(row.document_type)')
  })
})
