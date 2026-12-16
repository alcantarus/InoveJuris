// Contenção Fase 0 — Documentos:
// 1) contrato Cancelado não gera (lote nem avulso);
// 2) guarda compartilhada incompleta bloqueia, dispensa registrada
//    (shared_custody_waivers, D5) libera, guarda completa gera.

import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/access-audit', () => ({ logAccessAudit: vi.fn(async () => undefined) }))
vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => {
    throw new Error('banco real nao deve ser usado neste teste')
  },
}))

import { checkReadiness, generateBatch } from '@/lib/documents/batch'
import {
  generateDocument,
  isCancelledContractStatus,
  pickSharedCustodyWaiver,
  sharedCustodyScopeForTemplate,
  validateEntityLinks,
} from '@/lib/documents/service'
import { buildDocx, paragraph } from './helpers/docx-fixture'
import { createFakeAdmin } from './helpers/fake-admin'

const ORG = 'org-demo'
const TEMPLATE_ID = 'd3f06d52-ea4f-4874-89ca-6d2e5c210c52'
const VERSION_ID = 'f7a209f7-f32d-4ef6-b38e-ebad64921d06'

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: false },
  organizationId: ORG,
} as any

function person(id: number, over: Record<string, unknown> = {}) {
  return {
    id,
    name: `Pessoa ${id}`,
    document: '12345678909',
    birthDate: '1990-05-20',
    isMinor: false,
    organization_id: ORG,
    environment: 'test',
    ...over,
  }
}

function guardianLink(guardianId: number, over: Record<string, unknown> = {}) {
  return {
    relationship_id: guardianId,
    client_id: 20,
    guardian_id: guardianId,
    guardian_name: `Pessoa ${guardianId}`,
    guardian_document: '98765432100',
    relationship_type: guardianId === 21 ? 'mae' : 'pai',
    relationship_label: guardianId === 21 ? 'mãe' : 'pai',
    guardianship_type: 'guarda compartilhada',
    is_primary: guardianId === 21,
    valid_from: null,
    valid_until: null,
    environment: 'test',
    ...over,
  }
}

function baseTables(overrides: Record<string, any[]> = {}): Record<string, any[]> {
  return {
    organizations: [{ id: ORG, name: 'Escritorio Demo' }],
    document_templates: [
      { id: TEMPLATE_ID, name: 'Procuracao', category: 'Pecas', organization_id: ORG, environment: 'test' },
    ],
    document_template_versions: [
      {
        id: VERSION_ID,
        template_id: TEMPLATE_ID,
        version: 1,
        storage_path: 'drive://91235717-11fa-4782-89ae-d8118e15d530',
        sha256: 'a'.repeat(64),
        status: 'published',
        organization_id: ORG,
        environment: 'test',
      },
    ],
    template_variable_bindings: [
      {
        version_id: VERSION_ID,
        tag: 'nome_cliente',
        source_key: 'clients.name',
        is_required: false,
        formatter: null,
        organization_id: ORG,
        environment: 'test',
      },
    ],
    clients: [
      person(10, { name: 'Maria Silva' }),
      person(20, { name: 'Menor Silva', birthDate: '2014-01-10', isMinor: true }),
      person(21, { name: 'Helena Silva', document: '98765432100' }),
      person(22, { name: 'Roberto Silva', document: '45678912300' }),
    ],
    contracts: [
      { id: 200, client_id: 10, status: 'Ativo', organization_id: ORG, environment: 'test' },
      { id: 201, client_id: 10, status: 'Cancelado', organization_id: ORG, environment: 'test' },
    ],
    v_client_guardians: [],
    shared_custody_waivers: [],
    files: [],
    generated_documents: [],
    ...overrides,
  }
}

function deps(admin: any) {
  return {
    admin,
    loadTemplate: vi.fn(async () => ({
      buffer: buildDocx(paragraph('Outorgante: [[nome_cliente]].')),
      sha256: 'a'.repeat(64),
      name: 'procuracao.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      fileId: '91235717-11fa-4782-89ae-d8118e15d530',
    })),
    // Cenários de menor deste arquivo são de quem TEM clients.minor.read (A2).
    canReadMinor: true,
  } as any
}

describe('contrato Cancelado (contenção)', () => {
  it('reconhece o status sem depender de caixa/acento', () => {
    expect(isCancelledContractStatus('Cancelado')).toBe(true)
    expect(isCancelledContractStatus(' cancelado ')).toBe(true)
    expect(isCancelledContractStatus('Ativo')).toBe(false)
    expect(isCancelledContractStatus(null)).toBe(false)
    expect(
      validateEntityLinks({ clientId: 10, contract: { client_id: 10, status: 'Cancelado' } })[0]?.code
    ).toBe('CONTRACT_CANCELLED')
    expect(
      validateEntityLinks({ clientId: 10, contract: { client_id: 10, status: 'Ativo' } })
    ).toHaveLength(0)
  })

  it('prontidão/matriz bloqueia item com contrato Cancelado', async () => {
    const admin = createFakeAdmin(baseTables())
    const result = await checkReadiness(
      ctx,
      [{ templateId: TEMPLATE_ID, clientId: 10, contractId: 201 }],
      deps(admin)
    )
    expect(result.items[0].ready).toBe(false)
    expect(result.items[0].pendencies.map((p) => p.code)).toContain('CONTRACT_CANCELLED')
    expect(result.items[0].pendencies[0].message).toContain('contrato está cancelado')
  })

  it('lote não gera a partir de contrato Cancelado', async () => {
    const admin = createFakeAdmin(baseTables())
    const result = await generateBatch(
      ctx,
      {
        items: [{ templateId: TEMPLATE_ID, clientId: 10, contractId: 201 }],
        format: 'docx',
        saveToAcervo: false,
      },
      deps(admin)
    )
    expect(result.results[0].status).toBe('blocked')
    expect(admin.tables.generated_documents).toHaveLength(0)
  })

  it('geração avulsa não gera a partir de contrato Cancelado', async () => {
    const admin = createFakeAdmin(baseTables())
    await expect(
      generateDocument(ctx, { templateVersionId: VERSION_ID, clientId: 10, contractId: 201 }, deps(admin))
    ).rejects.toThrow(/contrato está cancelado/)
    expect(admin.tables.generated_documents).toHaveLength(0)
  })

  it('contrato ativo segue gerando', async () => {
    const admin = createFakeAdmin(baseTables())
    const generated = await generateDocument(
      ctx,
      { templateVersionId: VERSION_ID, clientId: 10, contractId: 200 },
      deps(admin)
    )
    expect(generated.documentId).toBeTruthy()
  })
})

describe('guarda compartilhada (D5)', () => {
  it('menor com um só responsável bloqueia na prontidão e no lote', async () => {
    const admin = createFakeAdmin(baseTables({ v_client_guardians: [guardianLink(21)] }))
    const readiness = await checkReadiness(ctx, [{ templateId: TEMPLATE_ID, clientId: 20 }], deps(admin))
    expect(readiness.items[0].ready).toBe(false)
    expect(readiness.items[0].pendencies.map((p) => p.code)).toContain('SHARED_CUSTODY_SECOND_MISSING')
    expect(
      readiness.items[0].pendencies.find((p) => p.code === 'SHARED_CUSTODY_SECOND_MISSING')?.message
    ).toContain('dispensa')

    const result = await generateBatch(
      ctx,
      { items: [{ templateId: TEMPLATE_ID, clientId: 20 }], format: 'docx', saveToAcervo: false },
      deps(admin)
    )
    expect(result.results[0].status).toBe('blocked')
    expect(admin.tables.generated_documents).toHaveLength(0)
  })

  it('menor com guarda incompleta também bloqueia a geração avulsa', async () => {
    const admin = createFakeAdmin(baseTables({ v_client_guardians: [guardianLink(21)] }))
    await expect(
      generateDocument(ctx, { templateVersionId: VERSION_ID, clientId: 20 }, deps(admin))
    ).rejects.toThrow(/Guarda compartilhada/)
    expect(admin.tables.generated_documents).toHaveLength(0)
  })

  it('dispensa registrada vigente libera', async () => {
    const admin = createFakeAdmin(
      baseTables({
        v_client_guardians: [guardianLink(21)],
        shared_custody_waivers: [
          {
            id: 1,
            organization_id: ORG,
            environment: 'test',
            client_id: 20,
            reason: 'Pai falecido, certidão anexada',
            scope: null,
            valid_from: '2026-01-01',
            valid_until: null,
            created_by: 2,
            created_at: '2026-01-01T12:00:00Z',
          },
        ],
      })
    )
    const readiness = await checkReadiness(ctx, [{ templateId: TEMPLATE_ID, clientId: 20 }], deps(admin))
    expect(readiness.items[0].ready).toBe(true)

    const generated = await generateDocument(
      ctx,
      { templateVersionId: VERSION_ID, clientId: 20 },
      deps(admin)
    )
    expect(generated.documentId).toBeTruthy()
  })

  it('dispensa de outra organização/ambiente ou vencida não libera', async () => {
    const waiver = {
      id: 1,
      organization_id: ORG,
      environment: 'test',
      client_id: 20,
      reason: 'Motivo registrado',
      scope: null,
      valid_from: '2026-01-01',
      valid_until: null,
      created_by: 2,
      created_at: '2026-01-01T12:00:00Z',
    }
    for (const bad of [
      { ...waiver, organization_id: 'outra-org' },
      { ...waiver, environment: 'production' },
      { ...waiver, valid_until: '2026-01-31' },
      { ...waiver, reason: '   ' },
    ]) {
      const admin = createFakeAdmin(
        baseTables({ v_client_guardians: [guardianLink(21)], shared_custody_waivers: [bad] })
      )
      const readiness = await checkReadiness(ctx, [{ templateId: TEMPLATE_ID, clientId: 20 }], deps(admin))
      expect(readiness.items[0].ready).toBe(false)
      expect(readiness.items[0].pendencies.map((p) => p.code)).toContain('SHARED_CUSTODY_SECOND_MISSING')
    }
  })

  it('guarda completa (dois responsáveis) gera', async () => {
    const admin = createFakeAdmin(
      baseTables({ v_client_guardians: [guardianLink(21), guardianLink(22)] })
    )
    const readiness = await checkReadiness(ctx, [{ templateId: TEMPLATE_ID, clientId: 20 }], deps(admin))
    expect(readiness.items[0].ready).toBe(true)

    const result = await generateBatch(
      ctx,
      { items: [{ templateId: TEMPLATE_ID, clientId: 20 }], format: 'docx', saveToAcervo: false },
      deps(admin)
    )
    expect(result.results[0].status).toBe('generated')
  })

  it('segundo responsável sem CPF bloqueia com mensagem própria', async () => {
    const tables = baseTables({ v_client_guardians: [guardianLink(21), guardianLink(22)] })
    tables.clients = tables.clients.map((c) => (c.id === 22 ? { ...c, document: '' } : c))
    // A view também volta sem documento para o segundo responsável.
    tables.v_client_guardians = tables.v_client_guardians.map((l) =>
      l.guardian_id === 22 ? { ...l, guardian_document: null } : l
    )
    const admin = createFakeAdmin(tables)
    const readiness = await checkReadiness(ctx, [{ templateId: TEMPLATE_ID, clientId: 20 }], deps(admin))
    expect(readiness.items[0].ready).toBe(false)
    expect(readiness.items[0].pendencies.map((p) => p.code)).toContain(
      'SHARED_CUSTODY_SECOND_CPF_MISSING'
    )
  })

  it('escopo da dispensa: procuração não libera contrato nem documento genérico', () => {
    const reference = new Date(2026, 11, 16)
    const waiver = {
      client_id: 20,
      reason: 'Motivo registrado',
      scope: 'procuracao',
      valid_from: '2026-01-01',
      valid_until: null,
    }
    expect(sharedCustodyScopeForTemplate({ name: 'Procuração Ad Judicia', category: 'Peças' })).toBe('procuracao')
    expect(sharedCustodyScopeForTemplate({ name: 'Contrato de Honorários', category: 'Contratos' })).toBe('contrato')
    expect(sharedCustodyScopeForTemplate({ name: 'Declaração', category: 'Peças' })).toBeUndefined()
    expect(pickSharedCustodyWaiver([waiver], 'procuracao', reference)).toBe(waiver)
    expect(pickSharedCustodyWaiver([waiver], 'contrato', reference)).toBeNull()
    expect(pickSharedCustodyWaiver([waiver], undefined, reference)).toBeNull()
    expect(
      pickSharedCustodyWaiver([{ ...waiver, scope: null }], 'contrato', reference)
    ).toBeTruthy()
  })
})
