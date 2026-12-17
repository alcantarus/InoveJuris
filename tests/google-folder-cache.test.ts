import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getCachedGoogleFolder,
  GOOGLE_FOLDER_CACHE_TABLE,
  putCachedGoogleFolder,
} from '@/lib/google/folder-cache'

/**
 * Cache de IDs de pasta do Drive (lib/google/folder-cache.ts).
 *
 * O que está em jogo: subpasta legada criada por outro cliente OAuth é
 * invisível ao drive.file da conexão do escritório; resolver só por
 * busca por nome criava duplicada ('Produção'). O cache guarda o ID por
 * escopo exato (organization_id + environment + path_key) e NUNCA pode
 * quebrar a operação: tabela ausente/erro/conta trocada = sem cache,
 * cai para a resolução normal.
 */

const ORG_A = '11111111-1111-4111-8111-111111111111'
const ORG_B = '22222222-2222-4222-8222-222222222222'
const scopeProd = { environment: 'production' as const, organizationId: ORG_A }
const scopeTest = { environment: 'test' as const, organizationId: ORG_A }
const PATH_KEY = 'hash-opaco-do-caminho'

/** Hash esperado do fingerprint: email normalizado, nunca em claro. */
const hashFingerprint = (email: string) =>
  createHash('sha256')
    .update(`google-account-fingerprint:${email.trim().toLowerCase()}`)
    .digest('hex')

type Row = Record<string, unknown>

const estado = vi.hoisted(() => ({
  rows: new Map<string, Row>(),
  erro: null as { code: string; message: string } | null,
  lancarAoCriarCliente: false,
  tabelas: [] as string[],
  filtros: [] as [string, unknown][],
  upserts: [] as { row: Row; options: unknown }[],
}))

const chaveLinha = (org: unknown, env: unknown, pathKey: unknown) =>
  `${org}|${env}|${pathKey}`

vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => {
    if (estado.lancarAoCriarCliente) {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY nao configurada no servidor.')
    }
    return {
      from(table: string) {
        estado.tabelas.push(table)
        const filtros: Record<string, unknown> = {}
        const builder: any = {
          select: () => builder,
          eq: (coluna: string, valor: unknown) => {
            filtros[coluna] = valor
            estado.filtros.push([coluna, valor])
            return builder
          },
          maybeSingle: async () => {
            if (estado.erro) return { data: null, error: estado.erro }
            const row = estado.rows.get(
              chaveLinha(
                filtros.organization_id,
                filtros.environment,
                filtros.path_key
              )
            )
            return { data: row ?? null, error: null }
          },
          upsert: async (row: Row, options: unknown) => {
            estado.upserts.push({ row, options })
            if (estado.erro) return { error: estado.erro }
            estado.rows.set(
              chaveLinha(row.organization_id, row.environment, row.path_key),
              { ...row }
            )
            return { error: null }
          },
        }
        return builder
      },
    }
  },
}))

function semear(row: Partial<Row> = {}) {
  const completa: Row = {
    organization_id: ORG_A,
    environment: 'production',
    path_key: PATH_KEY,
    folder_id: 'pasta-producao-id',
    parent_folder_id: 'pasta-acervo-id',
    folder_name: 'Produção',
    google_account_fingerprint: hashFingerprint('conta1@exemplo.com'),
    ...row,
  }
  estado.rows.set(
    chaveLinha(completa.organization_id, completa.environment, completa.path_key),
    completa
  )
  return completa
}

beforeEach(() => {
  estado.rows.clear()
  estado.erro = null
  estado.lancarAoCriarCliente = false
  estado.tabelas.length = 0
  estado.filtros.length = 0
  estado.upserts.length = 0
})

describe('getCachedGoogleFolder', () => {
  it('hit: devolve a pasta do escopo exato (org + ambiente + path_key)', async () => {
    semear()
    // Mesma chave em outro ambiente/organização não pode vazar.
    semear({ environment: 'test', folder_id: 'pasta-homologacao-id' })
    semear({ organization_id: ORG_B, folder_id: 'pasta-outro-escritorio-id' })

    const pasta = await getCachedGoogleFolder(scopeProd, PATH_KEY)

    expect(pasta).toEqual({
      folderId: 'pasta-producao-id',
      parentFolderId: 'pasta-acervo-id',
      folderName: 'Produção',
      accountFingerprintHash: hashFingerprint('conta1@exemplo.com'),
    })
    expect(estado.tabelas).toEqual([GOOGLE_FOLDER_CACHE_TABLE])
    expect(estado.filtros).toEqual([
      ['organization_id', ORG_A],
      ['environment', 'production'],
      ['path_key', PATH_KEY],
    ])
  })

  it('miss: sem linha no escopo, retorna null', async () => {
    semear({ environment: 'test' })

    await expect(getCachedGoogleFolder(scopeProd, PATH_KEY)).resolves.toBeNull()
    await expect(
      getCachedGoogleFolder(scopeProd, 'outro-caminho')
    ).resolves.toBeNull()
  })

  it('conta diferente invalida: fingerprint informado difere do gravado => null', async () => {
    semear()

    await expect(
      getCachedGoogleFolder(scopeProd, PATH_KEY, 'conta2@exemplo.com')
    ).resolves.toBeNull()
    // Mesma conta: hit. Sem informar a conta: hit (chamador não sabe).
    await expect(
      getCachedGoogleFolder(scopeProd, PATH_KEY, 'conta1@exemplo.com')
    ).resolves.toMatchObject({ folderId: 'pasta-producao-id' })
    await expect(
      getCachedGoogleFolder(scopeProd, PATH_KEY, null)
    ).resolves.toMatchObject({ folderId: 'pasta-producao-id' })
  })

  it('cache sem conta gravada não comprova a conta atual => null', async () => {
    semear({ google_account_fingerprint: null })

    await expect(
      getCachedGoogleFolder(scopeProd, PATH_KEY, 'conta1@exemplo.com')
    ).resolves.toBeNull()
    await expect(getCachedGoogleFolder(scopeProd, PATH_KEY)).resolves.toEqual({
      folderId: 'pasta-producao-id',
      parentFolderId: 'pasta-acervo-id',
      folderName: 'Produção',
      accountFingerprintHash: null,
    })
  })

  it('falha suave: tabela ausente/erro de banco => null, sem lançar', async () => {
    semear()
    estado.erro = {
      code: '42P01',
      message: 'relation "public.tenant_google_folders" does not exist',
    }

    await expect(getCachedGoogleFolder(scopeProd, PATH_KEY)).resolves.toBeNull()
  })

  it('falha suave: service_role sem chave (cliente lança) => null', async () => {
    semear()
    estado.lancarAoCriarCliente = true

    await expect(getCachedGoogleFolder(scopeProd, PATH_KEY)).resolves.toBeNull()
  })

  it('escopo/path_key inválidos => null sem consultar o banco', async () => {
    semear()

    await expect(
      getCachedGoogleFolder(
        { environment: 'producao' as never, organizationId: ORG_A },
        PATH_KEY
      )
    ).resolves.toBeNull()
    await expect(
      getCachedGoogleFolder({ environment: 'production', organizationId: ' ' }, PATH_KEY)
    ).resolves.toBeNull()
    await expect(getCachedGoogleFolder(scopeProd, '  ')).resolves.toBeNull()
    expect(estado.tabelas).toEqual([])
  })
})

describe('putCachedGoogleFolder', () => {
  it('upsert com escopo exato e onConflict da PK', async () => {
    const gravou = await putCachedGoogleFolder(scopeProd, PATH_KEY, {
      folderId: 'pasta-producao-id',
      parentFolderId: 'pasta-acervo-id',
      folderName: 'Produção',
      accountFingerprint: 'conta1@exemplo.com',
    })

    expect(gravou).toBe(true)
    expect(estado.tabelas).toEqual([GOOGLE_FOLDER_CACHE_TABLE])
    expect(estado.upserts).toHaveLength(1)
    expect(estado.upserts[0].row).toEqual({
      organization_id: ORG_A,
      environment: 'production',
      path_key: PATH_KEY,
      folder_id: 'pasta-producao-id',
      parent_folder_id: 'pasta-acervo-id',
      folder_name: 'Produção',
      google_account_fingerprint: hashFingerprint('conta1@exemplo.com'),
      updated_at: expect.any(String),
    })
    expect(estado.upserts[0].options).toEqual({
      onConflict: 'organization_id,environment,path_key',
    })

    // Ida e volta: o que gravou é o que o get devolve, só no escopo.
    await expect(
      getCachedGoogleFolder(scopeProd, PATH_KEY, 'conta1@exemplo.com')
    ).resolves.toMatchObject({ folderId: 'pasta-producao-id' })
    await expect(getCachedGoogleFolder(scopeTest, PATH_KEY)).resolves.toBeNull()
  })

  it('fingerprint é hasheado e normalizado: email em claro nunca grava', async () => {
    await putCachedGoogleFolder(scopeProd, PATH_KEY, {
      folderId: 'pasta-producao-id',
      accountFingerprint: '  Conta1@Exemplo.com ',
    })

    const gravado = estado.upserts[0].row.google_account_fingerprint
    expect(gravado).toBe(hashFingerprint('conta1@exemplo.com'))
    expect(gravado).toMatch(/^[0-9a-f]{64}$/)
    expect(String(gravado)).not.toContain('@')
    // Caixa/espaço diferentes no get continuam sendo a mesma conta.
    await expect(
      getCachedGoogleFolder(scopeProd, PATH_KEY, 'CONTA1@exemplo.com')
    ).resolves.toMatchObject({ folderId: 'pasta-producao-id' })
  })

  it('campos opcionais ausentes gravam null; regravar atualiza a linha', async () => {
    await putCachedGoogleFolder(scopeTest, PATH_KEY, { folderId: 'id-1' })
    await putCachedGoogleFolder(scopeTest, PATH_KEY, {
      folderId: 'id-2',
      accountFingerprint: 'conta9@exemplo.com',
    })

    expect(estado.upserts[0].row).toMatchObject({
      environment: 'test',
      parent_folder_id: null,
      folder_name: null,
      google_account_fingerprint: null,
    })
    expect(estado.rows.size).toBe(1)
    await expect(getCachedGoogleFolder(scopeTest, PATH_KEY)).resolves.toEqual({
      folderId: 'id-2',
      parentFolderId: null,
      folderName: null,
      accountFingerprintHash: hashFingerprint('conta9@exemplo.com'),
    })
  })

  it('falha suave: tabela ausente/erro => false, sem lançar', async () => {
    estado.erro = {
      code: '42P01',
      message: 'relation "public.tenant_google_folders" does not exist',
    }

    await expect(
      putCachedGoogleFolder(scopeProd, PATH_KEY, { folderId: 'id-1' })
    ).resolves.toBe(false)
    expect(estado.rows.size).toBe(0)
  })

  it('falha suave: service_role sem chave => false, sem lançar', async () => {
    estado.lancarAoCriarCliente = true

    await expect(
      putCachedGoogleFolder(scopeProd, PATH_KEY, { folderId: 'id-1' })
    ).resolves.toBe(false)
  })

  it('entrada inválida não grava nada', async () => {
    await expect(
      putCachedGoogleFolder(scopeProd, PATH_KEY, { folderId: ' ' })
    ).resolves.toBe(false)
    await expect(
      putCachedGoogleFolder(scopeProd, '', { folderId: 'id-1' })
    ).resolves.toBe(false)
    await expect(
      putCachedGoogleFolder(
        { environment: 'test', organizationId: '' },
        PATH_KEY,
        { folderId: 'id-1' }
      )
    ).resolves.toBe(false)
    expect(estado.upserts).toEqual([])
  })
})

describe('SQL trio do cache (docs/)', () => {
  const ler = (nome: string) =>
    readFileSync(join(process.cwd(), 'docs', nome), 'utf8')
  const verify = ler('SQL-GOOGLE-PASTAS-CACHE-VERIFY-20261217.sql')
  const forward = ler('SQL-GOOGLE-PASTAS-CACHE-FORWARD-20261217.sql')
  const rollback = ler('SQL-GOOGLE-PASTAS-CACHE-ROLLBACK-20261217.sql')

  it('VERIFY é somente leitura e decide com as três linhas da casa', () => {
    expect(verify).toContain("'PRONTO_PARA_FORWARD'")
    expect(verify).toContain("'APLICADO_OK'")
    expect(verify).toContain("'NAO_PRONTO_MANDE_ESTA_LINHA'")
    expect(verify).not.toMatch(/^\s*(insert|update|delete|create|alter|drop|grant|revoke)\b/im)
  })

  it('FORWARD: transacional, RLS sem política, sem grant de navegador, sem conceder a ninguém', () => {
    expect(forward).toMatch(/^begin;/m)
    expect(forward).toMatch(/^commit;/m)
    expect(forward).toContain('create table if not exists public.tenant_google_folders')
    expect(forward).toContain('primary key (organization_id, environment, path_key)')
    expect(forward).toContain("check (environment in ('production', 'test'))")
    expect(forward).toContain(
      'alter table public.tenant_google_folders enable row level security'
    )
    expect(forward).toContain('revoke all on table public.tenant_google_folders')
    expect(forward).toContain('from public, anon, authenticated')
    expect(forward).toContain('to service_role')
    expect(forward).toContain('create trigger tenant_google_folders_touch')
    // Fingerprint da conta = hash SHA-256 do email; nada de sub/email claro.
    expect(forward).toContain("google_account_fingerprint ~ '^[0-9a-f]{64}$'")
    expect(forward).not.toContain('google_account_sub')
    expect(verify).not.toContain('google_account_sub')
    expect(forward).not.toMatch(/create policy/i)
    expect(forward).not.toMatch(/grant[^;]*to\s+(anon|authenticated|public)\b/i)
    expect(forward).not.toMatch(/insert into public\.(role_permissions|permissions)\b/i)
  })

  it('ROLLBACK: remove tabela/função com guardas de forma', () => {
    expect(rollback).toMatch(/^begin;/m)
    expect(rollback).toMatch(/^commit;/m)
    expect(rollback).toContain('drop table if exists public.tenant_google_folders')
    expect(rollback).toContain(
      'drop function if exists public._tenant_google_folders_touch()'
    )
    expect(rollback).toContain('raise exception')
  })
})
