import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BACKUP_TABLES,
  RESTORE_ALLOWED_TABLES,
  isBackupForbiddenColumn,
  sanitizeBackupRows,
} from '@/lib/backup-tables'
import {
  existingRowOutOfScope,
  normalizeRestoreRows,
  sha256Hex,
  validateManifestTableContent,
  validateRestoreManifest,
  validateRestoreZipStructure,
} from '@/lib/backup-restore'
import { backupTableReadPlan, fetchAllPages } from '@/lib/backup-generate'

const SCOPE = { environment: 'test', organizationId: 'org-1' }

describe('A6 restore força environment/organization em toda linha', () => {
  it('linha sem escopo ganha o escopo da sessão (não atualiza linha de produção pela PK)', () => {
    const { rows, error } = normalizeRestoreRows('clients', [{ id: 7, name: 'Maria' }], SCOPE)
    expect(error).toBeUndefined()
    expect(rows).toEqual([
      { id: 7, name: 'Maria', environment: 'test', organization_id: 'org-1' },
    ])
  })

  it('linha com escopo divergente recusa a tabela inteira', () => {
    expect(
      normalizeRestoreRows('clients', [{ id: 7, environment: 'production' }], SCOPE).error
    ).toMatch(/outro ambiente/)
    expect(
      normalizeRestoreRows('clients', [{ id: 7, organization_id: 'org-2' }], SCOPE).error
    ).toMatch(/outra organização/)
    expect(
      normalizeRestoreRows('clients', [{ id: 7, environment: null, organization_id: null }], SCOPE)
        .rows?.[0]
    ).toMatchObject({ environment: 'test', organization_id: 'org-1' })
  })

  it('junção sem coluna de escopo não ganha coluna inventada', () => {
    const { rows } = normalizeRestoreRows(
      'contract_diseases',
      [{ contract_id: 1, disease_id: 2 }],
      SCOPE
    )
    expect(rows).toEqual([{ contract_id: 1, disease_id: 2 }])
  })

  it('dedupe: PK repetida idêntica sai, conflitante recusa', () => {
    const ok = normalizeRestoreRows(
      'clients',
      [
        { id: 7, name: 'Maria' },
        { id: 7, name: 'Maria' },
      ],
      SCOPE
    )
    expect(ok.rows).toHaveLength(1)
    expect(ok.deduped).toBe(1)
    expect(
      normalizeRestoreRows(
        'clients',
        [
          { id: 7, name: 'Maria' },
          { id: 7, name: 'Outra' },
        ],
        SCOPE
      ).error
    ).toMatch(/duplicadas e conflitantes/)
  })

  it('linha existente fora do escopo é detectada antes do upsert', () => {
    expect(existingRowOutOfScope({ environment: 'production', organization_id: 'org-1' }, SCOPE)).toBe(true)
    expect(existingRowOutOfScope({ environment: 'test', organization_id: 'org-2' }, SCOPE)).toBe(true)
    expect(existingRowOutOfScope({ environment: 'test', organization_id: 'org-1' }, SCOPE)).toBe(false)
  })
})

describe('A6 limites de ZIP/entradas e manifesto com hash', () => {
  const entry = (name: string, size = 100, compressed = 50) => ({
    entryName: name,
    isDirectory: false,
    compressedSize: compressed,
    uncompressedSize: size,
  })

  it('recusa entrada duplicada, zip bomb e entrada gigante', () => {
    expect(validateRestoreZipStructure(1000, [entry('clients.json'), entry('clients.json')])).toMatch(
      /duplicada/
    )
    expect(
      validateRestoreZipStructure(1000, [entry('clients.json', 300 * 1024 * 1024, 1000)])
    ).toMatch(/recusado/)
    expect(validateRestoreZipStructure(101 * 1024 * 1024, [entry('clients.json')])).toMatch(
      /limite/
    )
    expect(validateRestoreZipStructure(1000, [entry('clients.json')])).toBeNull()
  })

  it('manifesto é obrigatório, do mesmo escopo e com hash por tabela', () => {
    expect(validateRestoreManifest(null, SCOPE)).toMatch(/sem manifesto/)
    expect(
      validateRestoreManifest(
        { environment: 'production', organization_id: 'org-1', tables: [{ table: 'clients', rows: 0, sha256: 'x' }] },
        SCOPE
      )
    ).toMatch(/ambiente/)
    expect(
      validateRestoreManifest(
        { environment: 'test', organization_id: 'org-2', tables: [{ table: 'clients', rows: 0, sha256: 'x' }] },
        SCOPE
      )
    ).toMatch(/outra organização/)
    expect(
      validateRestoreManifest(
        { environment: 'test', organization_id: 'org-1', tables: [{ table: 'clients', rows: 0 }] },
        SCOPE
      )
    ).toMatch(/hash/)
  })

  it('conteúdo adulterado não bate com o hash do manifesto', () => {
    const content = JSON.stringify([{ id: 7 }], null, 2)
    const manifest = {
      environment: 'test',
      organization_id: 'org-1',
      tables: [{ table: 'clients', rows: 1, sha256: sha256Hex(content) }],
    }
    expect(validateManifestTableContent(manifest, 'clients', content, 1)).toBeNull()
    expect(
      validateManifestTableContent(manifest, 'clients', content.replace('7', '8'), 1)
    ).toMatch(/Hash/)
    expect(validateManifestTableContent(manifest, 'contracts', content, 1)).toMatch(
      /não consta no manifesto/
    )
  })
})

describe('M8 backup paginado, fail-closed e tabelas novas', () => {
  it('pagina até o total exato e recusa truncamento/total mutante', async () => {
    const pages = [
      { data: [1, 2], error: null, count: 3 },
      { data: [3], error: null, count: 3 },
    ]
    const { rows, total } = await fetchAllPages(async () => pages.shift()!, 2)
    expect(rows).toEqual([1, 2, 3])
    expect(total).toBe(3)

    await expect(
      fetchAllPages(async () => ({ data: [1], error: null, count: 5 }), 2)
    ).rejects.toThrow(/truncada/)
    await expect(
      fetchAllPages(async () => ({ data: [1], error: null, count: null }), 2)
    ).rejects.toThrow(/total exato/)
  })

  it('plano de leitura: escopo completo onde confirmado, pai na junção, sem fallback', () => {
    expect(backupTableReadPlan('clients')).toMatchObject({
      filterEnvironment: true,
      filterOrganization: true,
    })
    expect(backupTableReadPlan('contract_gps_guides')).toMatchObject({
      filterEnvironment: true,
      filterOrganization: true,
    })
    expect(backupTableReadPlan('contract_diseases').parent).toEqual({
      parentTable: 'contracts',
      foreignKey: 'contract_id',
    })
    expect(backupTableReadPlan('users')).toMatchObject({
      filterEnvironment: true,
      filterOrganization: true,
    })
  })

  it('GPS, Acervo e Cofre entraram na lista de backup/restore', () => {
    for (const table of [
      'contract_gps_guides',
      'contract_gps_movements',
      'contract_gps_events',
      'files',
      'document_template_versions',
      'template_variable_bindings',
      'generated_documents',
      'partner_area_field_defs',
      'partner_area_values',
    ]) {
      expect(BACKUP_TABLES, table).toContain(table)
      expect(RESTORE_ALLOWED_TABLES.has(table), table).toBe(true)
    }
    // Acesso/auditoria continuam fora.
    for (const table of ['organization_member_area_grants', 'partner_vault_audit']) {
      expect(BACKUP_TABLES, table).not.toContain(table)
    }
  })

  it('padrão de segredo pega senha*/api_key/pix e ciphertext, sem apagar inocente', () => {
    for (const column of [
      'senha_inss',
      'senhaMeuInss',
      'api_key',
      'apiKey',
      'pix_key',
      'chave_pix',
      'ciphertext',
    ]) {
      expect(isBackupForbiddenColumn('clients', column), column).toBe(true)
    }
    for (const column of ['secretaria', 'author', 'sha256', 'name', 'pix_type']) {
      expect(isBackupForbiddenColumn('clients', column), column).toBe(false)
    }
    const { rows, removedColumns } = sanitizeBackupRows('partner_area_values', [
      { id: 1, value_text: 'normal', ciphertext: 'abc', iv: 'i', tag: 't' },
    ])
    expect(rows).toEqual([{ id: 1, value_text: 'normal' }])
    expect(removedColumns).toEqual(['ciphertext', 'iv', 'tag'])
  })

  it('generate nunca anexa ZIP em claro no e-mail', () => {
    const root = path.resolve(__dirname, '../..')
    const source = readFileSync(path.join(root, 'app/api/backup/generate/route.ts'), 'utf8')
    expect(source).not.toContain('attachments:')
    expect(source).toContain('ZIP não anexado por segurança')
  })
})
