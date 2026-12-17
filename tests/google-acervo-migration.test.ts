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

function fakeDeps(
  tables: Record<string, Row[]>,
  events: string[] = []
): Required<Omit<AcervoMigrationDeps, 'client'>> & { client: any } {
  return {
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
      return { folderId: 'pasta-tenant', path: segments.join('/') }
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
    }),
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
    expect(route).toContain("'Cache-Control': 'no-store'")
  })

  it('GET é dry-run de leitura do escopo da sessão', () => {
    expect(route).toContain("requireGoogleContext('read')")
    expect(route).toContain('dryRun: true')
  })
})
