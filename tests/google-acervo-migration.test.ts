import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  ACERVO_MIGRATION_MAX_BYTES,
  marcadorTenantAposMigracao,
  migrateAcervoLegadoParaTenant,
  type AcervoMigrationDeps,
} from '@/lib/google/acervo-migration'
import { LEGADO_GOOGLE_ORGS } from '@/lib/google/routine-switch'
import {
  folderPathMarker,
  FOLDER_MARKER_PROPERTY,
  ORGANIZATION_FOLDER_PROPERTY,
} from '@/lib/files/drive'

const ORG = LEGADO_GOOGLE_ORGS.test
const ENV = 'test' as const
const BYTES = Buffer.from('conteudo do arquivo legado')
const SHA = createHash('sha256').update(BYTES).digest('hex')

type Row = Record<string, any>

function fileRow(partial: Partial<Row> = {}): Row {
  return {
    id: 'file-1',
    organization_id: ORG,
    environment: ENV,
    module: 'clientes',
    document_type: 'acervo_manual',
    client_id: 42,
    name: 'anexo.pdf',
    mime: 'application/pdf',
    size: BYTES.length,
    sha256: SHA,
    drive_file_id: 'legado-1',
    drive_folder_id: 'pasta-legada',
    status: 'active',
    created_at: '2026-01-01T00:00:00Z',
    ...partial,
  }
}

/** Supabase falso mínimo: select/eq/in/order/range/maybeSingle/update. */
function fakeSupabase(tables: Record<string, Row[]>, events: string[] = []) {
  class Query {
    filters: Array<(row: Row) => boolean> = []
    patch: Row | null = null
    returning = false
    rangeFrom = 0
    rangeTo = Number.MAX_SAFE_INTEGER
    constructor(private table: string) {}
    select() {
      if (this.patch) this.returning = true
      return this
    }
    eq(col: string, value: any) {
      this.filters.push((row) => row[col] === value)
      return this
    }
    in(col: string, values: any[]) {
      this.filters.push((row) => values.includes(row[col]))
      return this
    }
    order() {
      return this
    }
    range(from: number, to: number) {
      this.rangeFrom = from
      this.rangeTo = to
      return this
    }
    update(patch: Row) {
      this.patch = patch
      return this
    }
    private rows() {
      return (tables[this.table] || []).filter((row) =>
        this.filters.every((f) => f(row))
      )
    }
    async maybeSingle() {
      return { data: this.rows()[0] ?? null, error: null }
    }
    then(resolve: (v: any) => void) {
      if (this.patch) {
        const alvo = this.rows()
        for (const row of alvo) Object.assign(row, this.patch)
        events.push(`update:${this.table}`)
        resolve({
          data: this.returning ? alvo.map((row) => ({ id: row.id })) : null,
          error: null,
        })
        return
      }
      resolve({
        data: this.rows().slice(this.rangeFrom, this.rangeTo + 1),
        error: null,
      })
    }
  }
  return { from: (table: string) => new Query(table) }
}

function baseTables(files: Row[]): Record<string, Row[]> {
  return {
    files,
    organizations: [{ id: ORG, name: 'InoveJuris Demonstração' }],
    clients: [
      { id: 42, name: 'Maria Silva', organization_id: ORG, environment: ENV },
    ],
  }
}

type DriveNode = {
  id: string
  name: string
  mimeType: string
  parents: string[]
  trashed?: boolean
  appProperties?: Record<string, string>
}
const PASTA = 'application/vnd.google-apps.folder'
const ENV_MARKER = folderPathMarker(
  `tenant:${ENV}:${ORG}`,
  ['InoveJuris Demonstração', 'Homologação'],
  1
)

function fakeDeps(
  tables: Record<string, Row[]>,
  events: string[] = []
): Required<Omit<AcervoMigrationDeps, 'client'>> & {
  client: any
  driveNodes: Map<string, DriveNode>
} {
  const driveNodes = new Map<string, DriveNode>([
    ['raiz-legada', { id: 'raiz-legada', name: 'InoveJuris', mimeType: PASTA, parents: [] }],
    ['acervo-legado', { id: 'acervo-legado', name: 'Acervo', mimeType: PASTA, parents: ['raiz-legada'] }],
    ['org-legada', { id: 'org-legada', name: 'InoveJuris Demonstração', mimeType: PASTA, parents: ['acervo-legado'] }],
    ['env-legada', { id: 'env-legada', name: 'Homologação', mimeType: PASTA, parents: ['org-legada'] }],
    ['acervo-tenant', { id: 'acervo-tenant', name: 'Acervo', mimeType: PASTA, parents: ['raiz-tenant'] }],
    ['org-tenant', { id: 'org-tenant', name: 'InoveJuris Demonstração', mimeType: PASTA, parents: ['acervo-tenant'], appProperties: { [ORGANIZATION_FOLDER_PROPERTY]: ORG } }],
    ['env-tenant', { id: 'env-tenant', name: 'Homologação', mimeType: PASTA, parents: ['org-tenant'], appProperties: { [FOLDER_MARKER_PROPERTY]: ENV_MARKER } }],
  ])
  return {
    driveNodes,
    client: fakeSupabase(tables, events),
    getStatus: vi.fn(async () => ({
      connected: true,
      status: 'connected',
      environment: ENV,
      organizationId: ORG,
      googleAccountEmail: null,
      googleAccountName: null,
      googleAccountPicture: null,
      scopes: ['https://www.googleapis.com/auth/drive.file'],
      acervoFolderId: 'acervo-tenant',
      acervoFolderName: 'InoveJuris/Acervo',
      backupFolderId: null,
      backupFolderName: null,
      connectedBy: 1,
      connectedAt: null,
      lastTestAt: null,
      lastError: null,
    })) as any,
    ensureFolders: vi.fn(async () => {
      throw new Error('não devia criar pasta padrão')
    }) as any,
    getTenantToken: vi.fn(async () => 'token-tenant'),
    driveConfig: vi.fn(() => ({
      clientEmail: '',
      privateKey: '',
      rootFolderId: 'raiz-legada',
    })),
    getLegacyToken: vi.fn(async () => 'token-legado'),
    ensureFolderPath: vi.fn(async (_config: any, segments: string[]) => {
      events.push(`pasta:${segments.join('/')}`)
      if (segments.length === 2) {
        if (!driveNodes.has('org-tenant')) {
          driveNodes.set('org-tenant', { id: 'org-tenant', name: segments[0], mimeType: PASTA, parents: ['acervo-tenant'], appProperties: { [ORGANIZATION_FOLDER_PROPERTY]: ORG } })
        }
        if (!driveNodes.has('env-tenant')) {
          driveNodes.set('env-tenant', { id: 'env-tenant', name: segments[1], mimeType: PASTA, parents: ['org-tenant'], appProperties: { [FOLDER_MARKER_PROPERTY]: ENV_MARKER } })
        }
        return { folderId: 'env-tenant', path: segments.join('/'), folderIds: ['org-tenant', 'env-tenant'] }
      }
      return { folderId: 'pasta-tenant', path: segments.join('/'), folderIds: segments.map((_, i) => `seg-${i}`) }
    }) as any,
    downloadFromDrive: vi.fn(async (fileId: string, token: string) => {
      events.push(`download:${fileId}:${token}`)
      return {
        arrayBuffer: async () =>
          BYTES.buffer.slice(BYTES.byteOffset, BYTES.byteOffset + BYTES.length),
      }
    }),
    uploadToDrive: vi.fn(async (input: any, token: string) => {
      events.push(`upload:${input.name}:${token}`)
      return { id: 'novo-1', name: input.name, size: String(input.buffer.length) }
    }) as any,
    getFileMetadata: vi.fn(async (fileId: string, token: string) => {
      events.push(`meta:${fileId}:${token}`)
      const node = driveNodes.get(fileId)
      if (node) {
        return {
          id: node.id, name: node.name, size: '10', mimeType: node.mimeType,
          parents: node.parents, trashed: Boolean(node.trashed),
          appProperties: node.appProperties,
        }
      }
      if (token === 'token-legado') {
        return {
          id: fileId,
          name: 'anexo-original.pdf',
          size: String(BYTES.length),
          mimeType: 'application/pdf',
          parents: ['pasta-legada'],
          trashed: false,
        }
      }
      return {
        id: fileId,
        name: 'anexo-original.pdf',
        size: String(BYTES.length),
        mimeType: 'application/pdf',
        parents: ['pasta-tenant'],
        trashed: false,
      }
    }),
    trashOnDrive: vi.fn(async (fileId: string, token: string) => {
      events.push(`trash:${fileId}:${token}`)
      const node = driveNodes.get(fileId)
      if (node) node.trashed = true
    }),
    listDriveChildren: vi.fn(async (parentId: string, _token: string) =>
      [...driveNodes.values()]
        .filter((n) => !n.trashed && n.parents.includes(parentId))
        .map((n) => ({ ...n }))
    ),
    renameDriveFile: vi.fn(async (fileId: string, name: string, token: string) => {
      events.push(`rename:${fileId}:${token}`)
      const node = driveNodes.get(fileId)
      if (!node) throw new Error('não existe')
      node.name = name
      return { ...node }
    }),
    env: {},
    routineRoutes: vi.fn(() => ({
      acervoManual: 'tenant' as const,
      comprovanteDespesa: 'tenant' as const,
      documentosGerados: 'tenant' as const,
      modelosVersoes: 'tenant' as const,
    })),
    now: () => new Date('2026-12-17T19:43:00Z'),
    getCachedFolder: vi.fn(async () => null),
    putCachedFolder: vi.fn(async () => undefined),
  }
}

const input = { environment: ENV, organizationId: ORG, actorId: 7 }

describe('migração do Acervo legado — dry-run', () => {
  it('conta e classifica sem baixar nem gravar nada', async () => {
    const tables = baseTables([
      fileRow(),
      fileRow({ id: 'file-2', document_type: null, module: 'marketing', client_id: null, drive_file_id: 'legado-2' }),
      fileRow({ id: 'file-3', document_type: 'acervo_manual_google_tenant', drive_file_id: 'tenant-3' }),
      fileRow({ id: 'file-4', size: ACERVO_MIGRATION_MAX_BYTES + 1, drive_file_id: 'legado-4' }),
      fileRow({ id: 'file-5', drive_file_id: null }),
      fileRow({ id: 'file-6', client_id: 999, drive_file_id: 'legado-6' }),
      fileRow({ id: 'file-7', document_type: 'documento_gerado', client_id: null, module: 'documentos', drive_file_id: 'legado-7' }),
    ])
    const deps = fakeDeps(tables)

    const r = await migrateAcervoLegadoParaTenant(input, deps)

    expect(r.dryRun).toBe(true)
    expect(r.totalCandidatos).toBe(6)
    expect(r.ignoradosTenant).toBe(1)
    expect(r.migraveis).toBe(2)
    expect(r.migrados).toBe(0)
    expect(r.pulados).toEqual([
      { id: 'file-4', motivo: 'tamanho_acima_do_limite' },
      { id: 'file-5', motivo: 'sem_drive_file_id' },
      { id: 'file-6', motivo: 'sem_cliente_identificado' },
      { id: 'file-7', motivo: 'sem_cliente_identificado' },
    ])
    // Nada de Drive, token ou escrita no índice.
    expect(deps.getStatus).not.toHaveBeenCalled()
    expect(deps.getTenantToken).not.toHaveBeenCalled()
    expect(deps.getLegacyToken).not.toHaveBeenCalled()
    expect(deps.downloadFromDrive).not.toHaveBeenCalled()
    expect(deps.uploadToDrive).not.toHaveBeenCalled()
    expect(deps.trashOnDrive).not.toHaveBeenCalled()
    expect(tables.files[0].drive_file_id).toBe('legado-1')
    expect(tables.files[0].document_type).toBe('acervo_manual')
  })

  it('outro tenant (ou ambiente trocado) é bloqueado antes de ler', async () => {
    const tables = baseTables([fileRow()])
    const deps = fakeDeps(tables)
    await expect(
      migrateAcervoLegadoParaTenant(
        { environment: ENV, organizationId: 'outro-escritorio', actorId: 7 },
        deps
      )
    ).rejects.toMatchObject({ code: 'acervo_migration_not_allowed', status: 403 })
    await expect(
      migrateAcervoLegadoParaTenant(
        { environment: 'production', organizationId: ORG, actorId: 7 },
        deps
      )
    ).rejects.toMatchObject({ code: 'acervo_migration_not_allowed' })
    expect(deps.downloadFromDrive).not.toHaveBeenCalled()
    expect(tables.files[0].drive_file_id).toBe('legado-1')
  })
})

describe('migração do Acervo legado — execução', () => {
  it('copia bytes legado→tenant, verifica e só então atualiza o índice', async () => {
    const tables = baseTables([fileRow()])
    const events: string[] = []
    const deps = fakeDeps(tables, events)

    const r = await migrateAcervoLegadoParaTenant(
      { ...input, dryRun: false },
      deps
    )

    expect(r.migrados).toBe(1)
    expect(r.falhas).toEqual([])
    expect(events).toEqual([
      'pasta:InoveJuris Demonstração/Homologação/Clientes/Maria Silva (42)/Anexos',
      'meta:legado-1:token-legado',
      'download:legado-1:token-legado',
      // Nome do Drive legado preservado, subida com token tenant.
      'upload:anexo-original.pdf:token-tenant',
      'meta:novo-1:token-tenant',
      'update:files',
    ])
    expect(tables.files[0]).toMatchObject({
      drive_file_id: 'novo-1',
      drive_folder_id: 'pasta-tenant',
      document_type: 'acervo_manual_google_tenant',
    })
    // Sem flag, original legado não vai para a lixeira.
    expect(deps.trashOnDrive).not.toHaveBeenCalled()
  })

  it('falha de upload não toca o índice nem derruba o lote', async () => {
    const tables = baseTables([
      fileRow(),
      fileRow({ id: 'file-2', drive_file_id: 'legado-2', created_at: '2026-01-02T00:00:00Z' }),
    ])
    const deps = fakeDeps(tables)
    let uploads = 0
    deps.uploadToDrive = vi.fn(async (inputUp: any) => {
      uploads += 1
      if (uploads === 1) throw new Error('Drive: quota')
      return { id: 'novo-2', name: inputUp.name, size: String(BYTES.length) }
    }) as any

    const r = await migrateAcervoLegadoParaTenant(
      { ...input, dryRun: false },
      deps
    )

    expect(r.migrados).toBe(1)
    expect(r.falhas).toEqual([{ id: 'file-1', motivo: 'falha_upload' }])
    expect(tables.files[0]).toMatchObject({
      drive_file_id: 'legado-1',
      document_type: 'acervo_manual',
    })
    expect(tables.files[1].drive_file_id).toBe('novo-2')
  })

  it('sha256 divergente aborta antes do upload', async () => {
    const tables = baseTables([fileRow({ sha256: '0'.repeat(64) })])
    const deps = fakeDeps(tables)
    const r = await migrateAcervoLegadoParaTenant(
      { ...input, dryRun: false },
      deps
    )
    expect(r.migrados).toBe(0)
    expect(r.falhas).toEqual([{ id: 'file-1', motivo: 'sha256_divergente' }])
    expect(deps.uploadToDrive).not.toHaveBeenCalled()
    expect(tables.files[0].drive_file_id).toBe('legado-1')
  })

  it('marcador tenant nunca reentra (idempotente)', async () => {
    const tables = baseTables([
      fileRow({ document_type: 'modelo_google_tenant', module: 'documentos', client_id: null }),
    ])
    const deps = fakeDeps(tables)
    const r = await migrateAcervoLegadoParaTenant(
      { ...input, dryRun: false },
      deps
    )
    expect(r.migrados).toBe(0)
    expect(r.ignoradosTenant).toBe(1)
    expect(deps.downloadFromDrive).not.toHaveBeenCalled()
    expect(deps.uploadToDrive).not.toHaveBeenCalled()
  })

  it('lixeira do original só com trashOriginals explícito; falha vira aviso', async () => {
    const tables = baseTables([fileRow()])
    const events: string[] = []
    const deps = fakeDeps(tables, events)
    deps.trashOnDrive = vi.fn(async () => {
      throw new Error('Drive recusou')
    })

    const r = await migrateAcervoLegadoParaTenant(
      { ...input, dryRun: false, trashOriginals: true },
      deps
    )

    expect(r.migrados).toBe(1)
    expect(r.avisos).toEqual([
      { id: 'file-1', motivo: 'original_nao_foi_para_lixeira' },
    ])
    expect(deps.trashOnDrive).toHaveBeenCalledWith('legado-1', 'token-legado')
    // Migração não é desfeita pela falha na lixeira.
    expect(tables.files[0].drive_file_id).toBe('novo-1')
  })

  it('sem conexão tenant falha fechada antes de baixar', async () => {
    const tables = baseTables([fileRow()])
    const deps = fakeDeps(tables)
    deps.getStatus = vi.fn(async () => ({
      connected: false,
      acervoFolderId: null,
    })) as any
    await expect(
      migrateAcervoLegadoParaTenant({ ...input, dryRun: false }, deps)
    ).rejects.toMatchObject({ code: 'not_connected', status: 409 })
    expect(deps.downloadFromDrive).not.toHaveBeenCalled()
    expect(tables.files[0].drive_file_id).toBe('legado-1')
  })

  it('lote respeita o teto de 20 e reporta restantes', async () => {
    const tables = baseTables(
      Array.from({ length: 25 }, (_, i) =>
        fileRow({ id: `file-${i}`, drive_file_id: `legado-${i}` })
      )
    )
    const deps = fakeDeps(tables)
    let n = 0
    deps.uploadToDrive = vi.fn(async (inputUp: any) => ({
      id: `novo-${n++}`,
      name: inputUp.name,
      size: String(BYTES.length),
    })) as any

    const r = await migrateAcervoLegadoParaTenant(
      { ...input, dryRun: false, limit: 999 },
      deps
    )
    expect(r.limit).toBe(20)
    expect(r.migrados).toBe(20)
    expect(r.restantes).toBe(5)
  })
})

describe('marcador tenant pós-migração', () => {
  it('legado conhecido vira o tenant correspondente', () => {
    const base = { module: 'documentos', client_id: 42 }
    expect(marcadorTenantAposMigracao({ ...base, document_type: 'comprovante_despesa' }))
      .toBe('comprovante_despesa_google_tenant')
    expect(marcadorTenantAposMigracao({ ...base, document_type: 'acervo_manual' }))
      .toBe('acervo_manual_google_tenant')
    expect(marcadorTenantAposMigracao({ ...base, document_type: 'modelo' }))
      .toBe('modelo_google_tenant')
    expect(marcadorTenantAposMigracao({ ...base, document_type: 'documento_gerado' }))
      .toBe('documento_gerado_google_tenant')
    expect(marcadorTenantAposMigracao({ ...base, document_type: 'modelo_versao' }))
      .toBe('modelo_versao_google_tenant')
  })

  it('sem marcador: documentos sem cliente é modelo; resto é acervo manual', () => {
    expect(marcadorTenantAposMigracao({ document_type: null, module: 'documentos', client_id: null }))
      .toBe('modelo_google_tenant')
    expect(marcadorTenantAposMigracao({ document_type: null, module: 'documentos', client_id: 42 }))
      .toBe('acervo_manual_google_tenant')
    expect(marcadorTenantAposMigracao({ document_type: null, module: 'clientes', client_id: 42 }))
      .toBe('acervo_manual_google_tenant')
    expect(marcadorTenantAposMigracao({ document_type: null, module: 'marketing', client_id: null }))
      .toBe('acervo_manual_google_tenant')
  })
})

describe('rota migrate-acervo', () => {
  const route = readFileSync(
    join(process.cwd(), 'app/api/integrations/google/migrate-acervo/route.ts'),
    'utf8'
  )

  it('POST exige same-origin, rate limit, connect e dry_run false explícito', () => {
    expect(route).toContain('requireSameOrigin(request)')
    expect(route).toContain('rateLimit(')
    expect(route).toContain("requireGoogleContext('connect')")
    expect(route).toContain("dryRun: body?.dry_run !== false")
    expect(route).toContain("trashOriginals: body?.trash_originals === true")
    expect(route).toContain("finalizeEnvironmentFolder: body?.finalize_environment_folder === true")
    expect(route).toContain("confirmFinalize: body?.confirm_finalize === true")
    expect(route).toContain("confirmArchiveRemaining: body?.confirm_archive_remaining === true")
    expect(route).toContain('40,')
    expect(route).toContain("'Cache-Control': 'no-store'")
  })

  it('GET é dry-run de leitura do escopo da sessão', () => {
    expect(route).toContain("requireGoogleContext('read')")
    expect(route).toContain('dryRun: true')
  })
})

describe('finalização da pasta de ambiente exata', () => {
  const finalizar = {
    ...input,
    finalizeEnvironmentFolder: true,
  }
  const tenantRow = () =>
    fileRow({ document_type: 'acervo_manual_google_tenant', drive_file_id: 'tenant-1' })

  it('preview é somente leitura: conta, inspeciona e não escreve nada', async () => {
    const tables = baseTables([fileRow()])
    const deps = fakeDeps(tables)
    deps.driveNodes.set('sem-indice', {
      id: 'sem-indice', name: 'solto.pdf', mimeType: 'application/pdf',
      parents: ['env-legada'],
    })
    const r = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: true },
      deps
    )
    expect(r.finalizacao).toMatchObject({
      estado: 'preview',
      ambientePasta: 'Homologação',
      pastaCanonicaNome: 'Homologação',
      pastaCanonicaExiste: true,
      pastasLegadas: 1,
      pastasLegadasRenomeadas: 0,
      arquivosLegadosRestantes: 1,
      arquivosSemIndice: 1,
      arquivosTenantNaLegada: 0,
      rotinasTenant: true,
      motivo: 'migracao_restante',
      nomeArquivoLegado: 'Homologação (legado arquivado 2026-12-17)',
    })
    expect(deps.renameDriveFile).not.toHaveBeenCalled()
    expect(deps.uploadToDrive).not.toHaveBeenCalled()
    expect(deps.downloadFromDrive).not.toHaveBeenCalled()
    expect(deps.trashOnDrive).not.toHaveBeenCalled()
    expect(deps.ensureFolderPath).not.toHaveBeenCalled()
    expect(deps.ensureFolders).not.toHaveBeenCalled()
    expect(deps.driveNodes.get('env-legada')?.name).toBe('Homologação')
    expect(tables.files[0].drive_file_id).toBe('legado-1')
  })

  it('preview sem canônica reporta ausente sem criar pasta', async () => {
    const tables = baseTables([tenantRow()])
    const deps = fakeDeps(tables)
    deps.driveNodes.delete('env-tenant')
    deps.driveNodes.delete('org-tenant')
    const r = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: true },
      deps
    )
    expect(r.finalizacao).toMatchObject({
      estado: 'preview',
      pastaCanonicaExiste: false,
      pastaCanonicaNome: null,
      motivo: 'pasta_canonica_ausente',
    })
    expect(deps.ensureFolderPath).not.toHaveBeenCalled()
    expect(deps.driveNodes.has('env-tenant')).toBe(false)
  })

  it('execução sem confirm_finalize bloqueia sem migrar nem renomear', async () => {
    const tables = baseTables([fileRow()])
    const deps = fakeDeps(tables)
    const r = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: false },
      deps
    )
    expect(r.migrados).toBe(0)
    expect(r.finalizacao).toMatchObject({
      estado: 'bloqueada',
      motivo: 'confirmacao_finalizacao_ausente',
    })
    expect(deps.uploadToDrive).not.toHaveBeenCalled()
    expect(deps.renameDriveFile).not.toHaveBeenCalled()
  })

  it('lote com restante volta pendente, originais na lixeira, sem renomear', async () => {
    const tables = baseTables(
      Array.from({ length: 25 }, (_, i) =>
        fileRow({ id: `file-${i}`, drive_file_id: `legado-${i}` })
      )
    )
    const deps = fakeDeps(tables)
    let n = 0
    deps.uploadToDrive = vi.fn(async (inputUp: any) => ({
      id: `novo-${n++}`,
      name: inputUp.name,
      size: String(BYTES.length),
    })) as any
    const r = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: false, confirmFinalize: true, limit: 999 },
      deps
    )
    expect(r.limit).toBe(20)
    expect(r.migrados).toBe(20)
    expect(r.restantes).toBe(5)
    expect(r.finalizacao).toMatchObject({
      estado: 'pendente',
      motivo: 'migracao_restante',
      pastasLegadas: 1,
      pastasLegadasRenomeadas: 0,
    })
    // trashOriginals forçado na finalização, só após cópia verificada.
    expect(deps.trashOnDrive).toHaveBeenCalledTimes(20)
    expect(deps.renameDriveFile).not.toHaveBeenCalled()
    expect(deps.driveNodes.get('env-legada')?.name).toBe('Homologação')
  })

  it('migração zerada renomeia a legada e conclui; retry é idempotente', async () => {
    const tables = baseTables([tenantRow()])
    const deps = fakeDeps(tables)
    const r = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: false, confirmFinalize: true },
      deps
    )
    expect(r.finalizacao).toMatchObject({
      estado: 'concluida',
      motivo: null,
      pastaCanonicaNome: 'Homologação',
      pastaCanonicaExiste: true,
      pastasLegadas: 1,
      pastasLegadasRenomeadas: 1,
      nomeArquivoLegado: 'Homologação (legado arquivado 2026-12-17)',
    })
    expect(deps.renameDriveFile).toHaveBeenCalledWith(
      'env-legada',
      'Homologação (legado arquivado 2026-12-17)',
      'token-legado'
    )
    expect(deps.driveNodes.get('env-legada')?.name)
      .toBe('Homologação (legado arquivado 2026-12-17)')
    expect(deps.driveNodes.get('env-tenant')?.name).toBe('Homologação')

    const retry = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: false, confirmFinalize: true },
      deps
    )
    expect(retry.finalizacao).toMatchObject({
      estado: 'concluida',
      motivo: null,
      pastasLegadas: 0,
      pastasLegadasRenomeadas: 0,
      nomeArquivoLegado: null,
    })
    expect(deps.renameDriveFile).toHaveBeenCalledTimes(1)
  })

  it('sem índice: sem confirmação bloqueia; com confirmação arquiva preservando', async () => {
    const tables = baseTables([tenantRow()])
    const deps = fakeDeps(tables)
    deps.driveNodes.set('sub-legada', {
      id: 'sub-legada', name: 'Clientes', mimeType: PASTA, parents: ['env-legada'],
    })
    deps.driveNodes.set('sem-indice', {
      id: 'sem-indice', name: 'solto.pdf', mimeType: 'application/pdf',
      parents: ['sub-legada'],
    })
    const bloqueada = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: false, confirmFinalize: true },
      deps
    )
    expect(bloqueada.finalizacao).toMatchObject({
      estado: 'bloqueada',
      motivo: 'arquivos_restantes_sem_confirmacao',
      arquivosLegadosRestantes: 1,
      arquivosSemIndice: 1,
    })
    expect(deps.renameDriveFile).not.toHaveBeenCalled()

    const concluida = await migrateAcervoLegadoParaTenant(
      {
        ...finalizar,
        dryRun: false,
        confirmFinalize: true,
        confirmArchiveRemaining: true,
      },
      deps
    )
    expect(concluida.finalizacao?.estado).toBe('concluida')
    // Preservado dentro da pasta arquivada, nunca apagado/lixeira.
    expect(deps.driveNodes.get('sem-indice')?.parents).toEqual(['sub-legada'])
    expect(deps.driveNodes.get('sem-indice')?.trashed).toBeFalsy()
    expect(deps.trashOnDrive).not.toHaveBeenCalled()
  })

  it('arquivo tenant dentro da legada bloqueia mesmo com confirmação', async () => {
    const tables = baseTables([
      fileRow({
        document_type: 'acervo_manual_google_tenant',
        drive_file_id: 'tenant-na-legada',
      }),
    ])
    const deps = fakeDeps(tables)
    deps.driveNodes.set('tenant-na-legada', {
      id: 'tenant-na-legada', name: 'novo.pdf', mimeType: 'application/pdf',
      parents: ['env-legada'],
    })
    const r = await migrateAcervoLegadoParaTenant(
      {
        ...finalizar,
        dryRun: false,
        confirmFinalize: true,
        confirmArchiveRemaining: true,
      },
      deps
    )
    expect(r.finalizacao).toMatchObject({
      estado: 'bloqueada',
      motivo: 'arquivo_tenant_na_pasta_legada',
      arquivosTenantNaLegada: 1,
    })
    expect(deps.renameDriveFile).not.toHaveBeenCalled()
  })

  it('rotina ainda legada bloqueia a renomeação', async () => {
    const tables = baseTables([tenantRow()])
    const deps = fakeDeps(tables)
    deps.routineRoutes = vi.fn(() => ({
      acervoManual: 'tenant' as const,
      comprovanteDespesa: 'tenant' as const,
      documentosGerados: 'legado' as const,
      modelosVersoes: 'tenant' as const,
    }))
    const r = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: false, confirmFinalize: true },
      deps
    )
    expect(r.finalizacao).toMatchObject({
      estado: 'bloqueada',
      motivo: 'rotinas_nao_tenant',
      rotinasTenant: false,
    })
    expect(deps.renameDriveFile).not.toHaveBeenCalled()
  })

  it('pulado na migração bloqueia com migracao_incompleta', async () => {
    const tables = baseTables([fileRow({ client_id: 999 })])
    const deps = fakeDeps(tables)
    const r = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: false, confirmFinalize: true },
      deps
    )
    expect(r.finalizacao).toMatchObject({
      estado: 'bloqueada',
      motivo: 'migracao_incompleta',
    })
    expect(deps.renameDriveFile).not.toHaveBeenCalled()
  })

  it('todas as legadas duplicadas são renomeadas; colisão ganha sufixo de hora', async () => {
    const tables = baseTables([tenantRow()])
    const deps = fakeDeps(tables)
    deps.driveNodes.set('acervo-legado-2', {
      id: 'acervo-legado-2', name: 'Acervo', mimeType: PASTA, parents: ['raiz-legada'],
    })
    deps.driveNodes.set('org-legada-2', {
      id: 'org-legada-2', name: 'InoveJuris Demonstração', mimeType: PASTA,
      parents: ['acervo-legado-2'],
    })
    deps.driveNodes.set('env-legada-2', {
      id: 'env-legada-2', name: 'homologacao', mimeType: PASTA,
      parents: ['org-legada-2'],
    })
    deps.driveNodes.set('arquivo-antigo', {
      id: 'arquivo-antigo',
      name: 'Homologação (legado arquivado 2026-12-17)',
      mimeType: PASTA,
      parents: ['org-legada'],
    })
    const r = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: false, confirmFinalize: true },
      deps
    )
    expect(r.finalizacao).toMatchObject({
      estado: 'concluida',
      pastasLegadas: 2,
      pastasLegadasRenomeadas: 2,
    })
    expect(deps.driveNodes.get('env-legada')?.name)
      .toBe('Homologação (legado arquivado 2026-12-17 16-43)')
    expect(deps.driveNodes.get('env-legada-2')?.name)
      .toBe('Homologação (legado arquivado 2026-12-17)')
  })

  it('canônica ausente é garantida na execução antes de renomear', async () => {
    const tables = baseTables([tenantRow()])
    const deps = fakeDeps(tables)
    deps.driveNodes.delete('env-tenant')
    deps.driveNodes.delete('org-tenant')
    const r = await migrateAcervoLegadoParaTenant(
      { ...finalizar, dryRun: false, confirmFinalize: true },
      deps
    )
    expect(r.finalizacao).toMatchObject({
      estado: 'concluida',
      pastaCanonicaExiste: true,
      pastaCanonicaNome: 'Homologação',
    })
    expect(deps.driveNodes.get('env-tenant')?.name).toBe('Homologação')
    expect(deps.driveNodes.get('env-legada')?.name)
      .toBe('Homologação (legado arquivado 2026-12-17)')
  })
})
