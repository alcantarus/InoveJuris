import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/access-audit', () => ({ logAccessAudit: vi.fn(async () => undefined) }))
vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => {
    throw new Error('banco real nao deve ser usado neste teste')
  },
}))

import {
  normalizeCompletionValue,
  persistCompletedClientData,
  tagSavesToRegistry,
} from '@/lib/documents/complete-client-data'
import { createFakeAdmin } from './helpers/fake-admin'

const ORG = 'org-demo'

function tables() {
  return {
    clients: [
      {
        id: 10,
        name: 'Cliente Demo',
        document: '12345678909',
        nationality: null,
        profession: '',
        organization_id: ORG,
        environment: 'test',
      },
      {
        id: 11,
        name: 'Segundo Demo',
        nationality: 'portuguesa',
        organization_id: ORG,
        environment: 'test',
      },
      {
        id: 12,
        name: 'Responsavel Demo',
        document: null,
        organization_id: ORG,
        environment: 'test',
      },
      // Mesmo id em outro ambiente/organizacao: nunca pode ser tocado.
      {
        id: 10,
        name: 'Cliente Producao',
        nationality: null,
        profession: null,
        organization_id: ORG,
        environment: 'production',
      },
    ],
  }
}

const bindings = [
  { tag: 'nacionalidade', sourceKey: 'clients.nationality', required: false, kind: 'catalog' as const },
  { tag: 'profissao', sourceKey: 'clients.profession', required: false, kind: 'catalog' as const },
  { tag: 'valor_manual', sourceKey: null, required: false, kind: 'manual' as const, manualLabel: 'Valor' },
]

function input(admin: any, overrides: Record<string, unknown> = {}) {
  return {
    admin,
    environment: 'test',
    organizationId: ORG,
    actorId: 2,
    canEditClients: true,
    bindings,
    manualValues: { nacionalidade: 'brasileira', profissao: 'advogado' },
    confirmedFields: ['nacionalidade', 'profissao', 'client2.profession', 'responsavel.cpf'],
    client: { id: 10, name: 'Cliente Demo' },
    client2: { id: 11, name: 'Segundo Demo' },
    guardianClientIds: [12],
    batchId: 'lote-1',
    templateId: 'modelo-1',
    ...overrides,
  } as any
}

describe('completar dado na geração grava no cadastro', () => {
  it('grava nacionalidade e profissão no cliente certo, no environment/organization certos', async () => {
    const admin = createFakeAdmin(tables())
    const saved = await persistCompletedClientData(input(admin))
    expect(saved.map((item) => item.column).sort()).toEqual(['nationality', 'profession'])
    const demo = admin.tables.clients.find((row) => row.id === 10 && row.environment === 'test')
    expect(demo?.nationality).toBe('brasileira')
    expect(demo?.profession).toBe('advogado')
    const producao = admin.tables.clients.find(
      (row) => row.id === 10 && row.environment === 'production'
    )
    expect(producao?.nationality).toBeNull()
    expect(producao?.profession).toBeNull()
  })

  it('valor digitado sem confirmar não grava e bloqueia com mensagem clara', async () => {
    const admin = createFakeAdmin(tables())
    await expect(
      persistCompletedClientData(
        input(admin, {
          manualValues: { nacionalidade: 'Angola' },
          confirmedFields: [],
        })
      )
    ).rejects.toThrow(/Confirme Nacionalidade antes de gerar/)
    const demo = admin.tables.clients.find((row) => row.id === 10 && row.environment === 'test')
    expect(demo?.nationality).toBeNull()
  })

  it('campo manual (perguntar ao gerar) não grava no cadastro', async () => {
    const admin = createFakeAdmin(tables())
    const saved = await persistCompletedClientData(
      input(admin, { manualValues: { valor_manual: 'qualquer coisa' } })
    )
    expect(saved).toEqual([])
    expect(tagSavesToRegistry('valor_manual', bindings)).toBe(false)
    expect(tagSavesToRegistry('nacionalidade', bindings)).toBe(true)
  })

  it('não sobrescreve campo já preenchido e é idempotente no retry', async () => {
    const admin = createFakeAdmin(tables())
    await persistCompletedClientData(input(admin))
    const again = await persistCompletedClientData(
      input(admin, { manualValues: { nacionalidade: 'argentina' } })
    )
    expect(again).toEqual([])
    const demo = admin.tables.clients.find((row) => row.id === 10 && row.environment === 'test')
    expect(demo?.nationality).toBe('brasileira')
  })

  it('segundo cliente e responsável gravam nos cadastros deles', async () => {
    const admin = createFakeAdmin(tables())
    const saved = await persistCompletedClientData(
      input(admin, {
        manualValues: {
          'client2.profession': 'medica',
          'responsavel.cpf': '987.654.321-00',
        },
      })
    )
    expect(saved.map((item) => item.clientId).sort()).toEqual([11, 12])
    expect(admin.tables.clients.find((row) => row.id === 11)?.profession).toBe('medica')
    // CPF guardado só com dígitos, como o cadastro guarda.
    expect(admin.tables.clients.find((row) => row.id === 12)?.document).toBe('98765432100')
  })

  it('sem permissão de editar cliente, bloqueia e nada grava', async () => {
    const admin = createFakeAdmin(tables())
    await expect(
      persistCompletedClientData(input(admin, { canEditClients: false }))
    ).rejects.toThrow(/permissão para editar cliente/)
    const demo = admin.tables.clients.find((row) => row.id === 10 && row.environment === 'test')
    expect(demo?.nationality).toBeNull()
  })

  it('falha de gravação no banco é reportada com motivo legível', async () => {
    const admin = createFakeAdmin(tables(), { failColumns: ['clients.nationality'] })
    await expect(persistCompletedClientData(input(admin))).rejects.toThrow(
      /Não foi possível salvar Nacionalidade no cadastro/
    )
  })

  it('valida e normaliza como o cadastro: CPF, CEP, data, UF, e-mail', () => {
    expect(normalizeCompletionValue('document', 'CPF/CNPJ', '123.456.789-09')).toBe('12345678909')
    expect(() => normalizeCompletionValue('document', 'CPF/CNPJ', '123.456.789-00')).toThrow(
      /inválido/
    )
    expect(normalizeCompletionValue('cep', 'CEP', '01310-100')).toBe('01310100')
    expect(normalizeCompletionValue('birthDate', 'Data de nascimento', '20/05/1990')).toBe(
      '1990-05-20'
    )
    expect(() => normalizeCompletionValue('birthDate', 'Data de nascimento', '31/02/1990')).toThrow(
      /inválida/
    )
    expect(normalizeCompletionValue('uf', 'UF', 'sp')).toBe('SP')
    expect(() => normalizeCompletionValue('email', 'E-mail', 'sem-arroba')).toThrow(/inválido/)
  })
})

describe('confirmar grava na hora (sem depender de gerar)', () => {
  it('grava nacionalidade e profissão e devolve o valor conferido', async () => {
    const admin = createFakeAdmin(tables())
    const saved = await persistCompletedClientData(input(admin))
    expect(saved.map((s) => [s.column, s.value])).toEqual([
      ['nationality', 'brasileira'],
      ['profession', 'advogado'],
    ])
    const row = admin.tables.clients.find((r: any) => r.id === 10 && r.environment === 'test')
    expect(row).toBeDefined()
    expect(row!.nationality).toBe('brasileira')
    expect(row!.profession).toBe('advogado')
  })

  it('corrigir após confirmar substitui só o valor anterior confirmado', async () => {
    const admin = createFakeAdmin(tables())
    await persistCompletedClientData(input(admin))
    const saved = await persistCompletedClientData(
      input(admin, {
        manualValues: { nacionalidade: 'angolana' },
        replaceFrom: { nacionalidade: 'brasileira' },
      })
    )
    expect(saved[0].value).toBe('angolana')
    const row = admin.tables.clients.find((r: any) => r.id === 10 && r.environment === 'test')
    expect(row).toBeDefined()
    expect(row!.nationality).toBe('angolana')
  })

  it('valor diferente já no cadastro bloqueia com erro legível, sem sobrescrever', async () => {
    const admin = createFakeAdmin(tables())
    await persistCompletedClientData(input(admin))
    await expect(
      persistCompletedClientData(input(admin, { manualValues: { nacionalidade: 'angolana' }, strictExisting: true }))
    ).rejects.toThrow(/já está preenchido/)
  })

  it('gerar depois de confirmar é idempotente com o mesmo valor', async () => {
    const admin = createFakeAdmin(tables())
    await persistCompletedClientData(input(admin))
    const saved = await persistCompletedClientData(input(admin))
    expect(saved).toHaveLength(2)
  })
})
