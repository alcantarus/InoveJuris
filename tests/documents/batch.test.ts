import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/access-audit', () => ({ logAccessAudit: vi.fn(async () => undefined) }))
vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => {
    throw new Error('banco real nao deve ser usado neste teste')
  },
}))

import { checkReadiness, generateBatch, parseBatchItems, retryAcervoSave } from '@/lib/documents/batch'
import { generateDocument, validateEntityLinks } from '@/lib/documents/service'
import { applyBindings, missingTemplateTags } from '@/lib/documents/bindings'
import { dedupeFileName, suggestDocumentFileName } from '@/lib/documents/acervo-save'
import { resolveDocumentKits } from '@/lib/documents/kits'
import { NoopDocumentConverter } from '@/lib/documents/converter'
import { buildDocx, paragraph, readDocumentXml } from './helpers/docx-fixture'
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
      {
        version_id: VERSION_ID,
        tag: 'cpf_cliente',
        source_key: 'clients.document',
        is_required: false,
        formatter: null,
        organization_id: ORG,
        environment: 'test',
      },
    ],
    clients: [
      {
        id: 10,
        name: 'Maria Silva',
        document: '12345678909',
        cep: '01310100',
        birthDate: '1990-05-20',
        isMinor: false,
        organization_id: ORG,
        environment: 'test',
      },
      {
        id: 11,
        name: 'Joao Souza',
        document: '98765432100',
        birthDate: '1985-01-01',
        isMinor: false,
        organization_id: ORG,
        environment: 'test',
      },
    ],
    processes: [
      { id: 100, number: '0001', client_id: 10, organization_id: ORG, environment: 'test' },
      { id: 101, number: '0002', client_id: 11, organization_id: ORG, environment: 'test' },
    ],
    contracts: [
      {
        id: 200,
        client_id: 10,
        product_id: 300,
        lawyer_id: 400,
        contractValue: 12500,
        organization_id: ORG,
        environment: 'test',
      },
    ],
    products: [{ id: 300, name: 'Consultoria', law_area_id: null, organization_id: ORG, environment: 'test' }],
    lawyers: [{ id: 400, name: 'Ana Costa', oab_number: '12345', organization_id: ORG, environment: 'test' }],
    v_client_guardians: [],
    files: [],
    generated_documents: [],
    ...overrides,
  }
}

const templateDocx = () =>
  buildDocx(paragraph('Outorgante: [[nome_cliente]], CPF [[cpf_cliente]].'))

function deps(admin: any, extra: Record<string, unknown> = {}) {
  return {
    admin,
    loadTemplate: vi.fn(async () => ({
      buffer: templateDocx(),
      sha256: 'a'.repeat(64),
      name: 'procuracao.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      fileId: '91235717-11fa-4782-89ae-d8118e15d530',
    })),
    // Cenários de menor deste arquivo são de quem TEM clients.minor.read (A2).
    canReadMinor: true,
    ...extra,
  } as any
}

describe('bindings', () => {
  it('tag livre mapeada preenche a partir do contexto', () => {
    const data = applyBindings(
      { 'clients.name': 'Maria Silva', 'clients.document': '123.456.789-09' },
      [{ tag: 'nome_cliente', sourceKey: 'clients.name', required: false, kind: 'catalog' as const }]
    )
    expect(data['nome_cliente']).toBe('Maria Silva')
  })

  it('valor manual vence e alimenta tag mapeada; calculada nao e sobrescrita', () => {
    const data = applyBindings(
      { 'clients.name': 'Maria', 'responsavel.nome': 'Helena' },
      [{ tag: 'nome_cliente', sourceKey: 'clients.name', required: false, kind: 'catalog' as const }],
      { 'clients.name': 'Maria Editada', 'responsavel.nome': 'Fraude' }
    )
    expect(data['nome_cliente']).toBe('Maria Editada')
    expect(data['responsavel.nome']).toBe('Helena')
  })

  it('tag com valor vazio no contexto conta como faltante', () => {
    expect(
      missingTemplateTags({ tags: ['clients.email'], data: { 'clients.email': '' } })
    ).toEqual(['clients.email'])
  })
})

describe('validateEntityLinks', () => {
  it('processo de outro cliente bloqueia; do 2o cliente passa', () => {
    expect(
      validateEntityLinks({ clientId: 10, process: { client_id: 11 } })[0]?.code
    ).toBe('PROCESS_CLIENT_MISMATCH')
    expect(
      validateEntityLinks({ clientId: 10, secondClientId: 11, process: { client_id: 11 } })
    ).toHaveLength(0)
    expect(
      validateEntityLinks({ clientId: 10, contract: { client_id: null } })[0]?.code
    ).toBe('CONTRACT_CLIENT_UNLINKED')
  })
})

describe('nome de arquivo e duplicidade', () => {
  it('sugere "Tipo - Nome do Cliente" e sufixa duplicidade', () => {
    expect(suggestDocumentFileName('Procuracao', 'Maria Silva')).toBe('Procuracao - Maria Silva')
    expect(dedupeFileName('Procuracao - Maria.docx', [])).toBe('Procuracao - Maria.docx')
    expect(dedupeFileName('Procuracao - Maria.docx', ['procuracao - maria.docx'])).toBe(
      'Procuracao - Maria (2).docx'
    )
    expect(
      dedupeFileName('Procuracao - Maria.docx', [
        'Procuracao - Maria.docx',
        'Procuracao - Maria (2).docx',
      ])
    ).toBe('Procuracao - Maria (3).docx')
  })
})

describe('kits', () => {
  it('resolve pecas por nome/categoria e aponta faltantes', () => {
    const kits = resolveDocumentKits([
      { id: '1', name: 'Procuracao Ad Judicia', category: 'Pecas' },
      { id: '2', name: 'Contrato de Honorarios', category: 'Contratos' },
    ])
    const inicial = kits.find((kit) => kit.key === 'kit-inicial')
    expect(inicial?.missingPieces).toHaveLength(0)
    expect(inicial?.pieces.map((piece) => piece.templateId)).toEqual(['2', '1'])

    const previdenciario = kits.find((kit) => kit.key === 'kit-previdenciario')
    expect(previdenciario?.missingPieces).toContain('Peticao inicial')
  })
})

describe('readiness + lote', () => {
  beforeEach(() => vi.clearAllMocks())

  it('readiness aprova item completo e sugere nome', async () => {
    const admin = createFakeAdmin(baseTables())
    const result = await checkReadiness(
      ctx,
      [{ templateId: TEMPLATE_ID, clientId: 10, processId: 100 }],
      deps(admin)
    )
    expect(result.items[0].ready).toBe(true)
    expect(result.items[0].missingTags).toEqual([])
    expect(result.items[0].fileNameSuggestion).toBe('Procuracao - Maria Silva')
    expect(result.items[0].minor).toBeUndefined()
  })

  it('readiness bloqueia processo de outro cliente', async () => {
    const admin = createFakeAdmin(baseTables())
    const result = await checkReadiness(
      ctx,
      [{ templateId: TEMPLATE_ID, clientId: 10, processId: 101 }],
      deps(admin)
    )
    expect(result.items[0].ready).toBe(false)
    expect(result.items[0].pendencies[0].code).toBe('PROCESS_CLIENT_MISMATCH')
  })

  it('lote gera com bindings, mascara CPF e salva no Acervo', async () => {
    const admin = createFakeAdmin(baseTables())
    const saveToAcervo = vi.fn(async (input: any) => ({
      acervoFileId: 'file-1',
      fileName: input.fileName,
      sha256: 'b'.repeat(64),
      size: input.buffer.length,
      downloadPath: '/api/files/file-1',
    }))

    const result = await generateBatch(
      ctx,
      {
        items: [{ templateId: TEMPLATE_ID, clientId: 10 }],
        format: 'docx',
        saveToAcervo: true,
      },
      deps(admin, { saveToAcervo })
    )

    expect(result.batchId).toBeTruthy()
    expect(result.results[0].status).toBe('generated')
    expect(result.results[0].acervoStatus).toBe('saved')
    expect(result.results[0].files[0].fileName).toBe('Procuracao - Maria Silva.docx')
    expect(result.results[0].files[0].downloadPath).toBe('/api/files/file-1')
    expect(result.results[0].files[0].driveUrl).toBeNull()
    expect(saveToAcervo).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: 10, environment: 'test', organizationName: 'Escritorio Demo' })
    )
    const xml = readDocumentXml(saveToAcervo.mock.calls[0][0].buffer)
    expect(xml).toContain('Maria Silva')
    expect(xml).toContain('123.456.789-09')
    expect(admin.tables.generated_documents).toHaveLength(1)
    expect(admin.tables.generated_documents[0].status).toBe('attached')
  })

  it('lote bloqueia item com tag sem valor e nao registra', async () => {
    const tables = baseTables()
    tables.clients[0].document = ''
    const admin = createFakeAdmin(tables)
    const result = await generateBatch(
      ctx,
      { items: [{ templateId: TEMPLATE_ID, clientId: 10 }], format: 'docx', saveToAcervo: false },
      deps(admin)
    )
    expect(result.results[0].status).toBe('blocked')
    expect(result.results[0].missingTags).toContain('cpf_cliente')
    expect(admin.tables.generated_documents).toHaveLength(0)

    // Valor completado no checklist destrava e grava no cadastro.
    const retry = await generateBatch(
      ctx,
      {
        items: [
          {
            templateId: TEMPLATE_ID,
            clientId: 10,
            manualValues: { cpf_cliente: '123.456.789-09' },
            confirmedFields: ['cpf_cliente'],
          },
        ],
        format: 'docx',
        saveToAcervo: false,
      },
      deps(admin, { canEditClients: true })
    )
    expect(retry.results[0].status).toBe('generated')
    expect(retry.results[0].savedClientData?.map((item) => item.column)).toEqual(['document'])
    expect(admin.tables.clients[0].document).toBe('12345678909')
  })

  it('geracao avulsa mantem compatibilidade: gera e retorna missingTags', async () => {
    const tables = baseTables()
    tables.clients[0].document = ''
    const admin = createFakeAdmin(tables)
    const generated = await generateDocument(
      ctx,
      { templateVersionId: VERSION_ID, clientId: 10 },
      deps(admin)
    )
    expect(generated.missingTags).toContain('cpf_cliente')
    expect(readDocumentXml(generated.buffer)).toContain('Maria Silva')
  })

  it('both sem conversor entrega DOCX e avisa PDF indisponivel', async () => {
    const admin = createFakeAdmin(baseTables())
    const result = await generateBatch(
      ctx,
      { items: [{ templateId: TEMPLATE_ID, clientId: 10 }], format: 'both', saveToAcervo: false },
      deps(admin, { converter: new NoopDocumentConverter() })
    )
    expect(result.results[0].status).toBe('generated')
    expect(result.results[0].files.map((file) => file.format)).toEqual(['docx'])
    expect(result.results[0].error).toContain('PDF indisponível: conversor não configurado')
  })

  it('pdf sem conversor retorna erro honesto sem fingir arquivo', async () => {
    const admin = createFakeAdmin(baseTables())
    const result = await generateBatch(
      ctx,
      { items: [{ templateId: TEMPLATE_ID, clientId: 10 }], format: 'pdf', saveToAcervo: false },
      deps(admin, { converter: new NoopDocumentConverter() })
    )
    expect(result.results[0].status).toBe('error')
    expect(result.results[0].files).toHaveLength(0)
    expect(result.results[0].error).toContain('PDF indisponível')
    expect(result.results[0].generatedDocumentId).toBeTruthy()
  })

  it('falha no Drive deixa pending e retry idempotente salva uma vez', async () => {
    const admin = createFakeAdmin(baseTables())
    const failingSave = vi.fn(async () => {
      throw new Error('Drive fora do ar')
    })
    const result = await generateBatch(
      ctx,
      { items: [{ templateId: TEMPLATE_ID, clientId: 10 }], format: 'docx', saveToAcervo: true },
      deps(admin, { saveToAcervo: failingSave })
    )
    expect(result.results[0].status).toBe('generated')
    expect(result.results[0].acervoStatus).toBe('pending')
    const documentId = result.results[0].generatedDocumentId as string
    expect(admin.tables.generated_documents[0].status).toBe('acervo_pending')

    const saveToAcervo = vi.fn(async (input: any) => ({
      acervoFileId: 'file-retry',
      fileName: input.fileName,
      sha256: 'c'.repeat(64),
      size: input.buffer.length,
      downloadPath: '/api/files/file-retry',
    }))
    const retried = await retryAcervoSave(ctx, documentId, deps(admin, { saveToAcervo }))
    expect(retried.acervoStatus).toBe('saved')
    expect(retried.files[0].acervoFileId).toBe('file-retry')
    expect(saveToAcervo).toHaveBeenCalledTimes(1)

    // Segundo retry nao envia de novo.
    const again = await retryAcervoSave(ctx, documentId, deps(admin, { saveToAcervo }))
    expect(again.acervoStatus).toBe('saved')
    expect(saveToAcervo).toHaveBeenCalledTimes(1)
  })

  it('retry reaproveita arquivo ja indexado com o nome alocado', async () => {
    const admin = createFakeAdmin(baseTables())
    const failingSave = vi.fn(async () => {
      throw new Error('Drive fora do ar')
    })
    const result = await generateBatch(
      ctx,
      { items: [{ templateId: TEMPLATE_ID, clientId: 10 }], format: 'docx', saveToAcervo: true },
      deps(admin, { saveToAcervo: failingSave })
    )
    const documentId = result.results[0].generatedDocumentId as string

    // Upload anterior tinha dado certo; so a confirmacao se perdeu.
    admin.tables.files.push({
      id: 'file-existente',
      name: 'Procuracao - Maria Silva.docx',
      sha256: 'd'.repeat(64),
      module: 'documentos',
      client_id: 10,
      status: 'active',
      organization_id: ORG,
      environment: 'test',
    })
    const saveToAcervo = vi.fn()
    const retried = await retryAcervoSave(ctx, documentId, deps(admin, { saveToAcervo }))
    expect(retried.acervoStatus).toBe('saved')
    expect(retried.files[0].acervoFileId).toBe('file-existente')
    expect(saveToAcervo).not.toHaveBeenCalled()
  })

  it('degrada sem colunas novas de lote/Acervo (SQL nao executado)', async () => {
    const admin = createFakeAdmin(baseTables(), {
      failColumns: [
        'generated_documents.acervo_status',
        'generated_documents.acervo_file_id',
        'generated_documents.acervo_pdf_file_id',
        'generated_documents.batch_id',
        'generated_documents.file_name',
        'generated_documents.output_format',
      ],
    })
    const saveToAcervo = vi.fn(async (input: any) => ({
      acervoFileId: 'file-1',
      fileName: input.fileName,
      sha256: 'b'.repeat(64),
      size: input.buffer.length,
      downloadPath: '/api/files/file-1',
    }))
    const result = await generateBatch(
      ctx,
      { items: [{ templateId: TEMPLATE_ID, clientId: 10 }], format: 'docx', saveToAcervo: true },
      deps(admin, { saveToAcervo })
    )
    expect(result.results[0].acervoStatus).toBe('saved')
    expect(admin.tables.generated_documents[0].status).toBe('attached')
    expect(admin.tables.generated_documents[0].storage_path).toBe('drive://file-1')
  })

  it('menor impubere com responsavel aparece no readiness e gera frase', async () => {
    const tables = baseTables()
    tables.clients[0] = {
      ...tables.clients[0],
      name: 'Maria Menor',
      birthDate: '2016-05-10',
      isMinor: true,
    }
    tables.clients.push({
      id: 12,
      name: 'Helena Silva',
      document: '98765432100',
      organization_id: ORG,
      environment: 'test',
    })
    tables.v_client_guardians = [
      {
        relationship_id: 1,
        client_id: 10,
        guardian_id: 12,
        guardian_name: 'Helena Silva',
        guardian_document: '98765432100',
        relationship_type: 'mae',
        relationship_label: 'mãe',
        guardianship_type: 'guarda unilateral',
        is_primary: true,
        valid_from: null,
        valid_until: null,
        environment: 'test',
      },
    ]
    tables.template_variable_bindings = [
      {
        version_id: VERSION_ID,
        tag: 'nome_cliente',
        source_key: 'clients.name',
        is_required: false,
        organization_id: ORG,
        environment: 'test',
      },
      {
        version_id: VERSION_ID,
        tag: 'frase',
        source_key: 'representacao.frase',
        is_required: false,
        organization_id: ORG,
        environment: 'test',
      },
      {
        version_id: VERSION_ID,
        tag: 'resp',
        source_key: 'responsavel.nome',
        is_required: false,
        organization_id: ORG,
        environment: 'test',
      },
    ]
    const admin = createFakeAdmin(tables)
    const minorDeps = deps(admin, {
      loadTemplate: vi.fn(async () => ({
        buffer: buildDocx(paragraph('[[nome_cliente]][[frase]] Resp: [[resp]]')),
        sha256: 'a'.repeat(64),
        name: 'procuracao.docx',
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        fileId: 'x',
      })),
    })

    const readiness = await checkReadiness(ctx, [{ templateId: TEMPLATE_ID, clientId: 10 }], minorDeps)
    expect(readiness.items[0].ready).toBe(true)
    expect(readiness.items[0].minor).toMatchObject({
      isMinor: true,
      kind: 'impubere',
      guardianName: 'Helena Silva',
    })

    const generated = await generateDocument(
      ctx,
      { templateVersionId: VERSION_ID, clientId: 10 },
      minorDeps
    )
    const xml = readDocumentXml(generated.buffer)
    expect(xml).toContain('representado(a) por sua mãe, Helena Silva')
    expect(xml).toContain('987.654.321-00')
  })

  it('menor sem responsavel bloqueia no readiness', async () => {
    const tables = baseTables()
    tables.clients[0] = { ...tables.clients[0], birthDate: '2016-05-10', isMinor: true }
    const admin = createFakeAdmin(tables)
    const readiness = await checkReadiness(
      ctx,
      [{ templateId: TEMPLATE_ID, clientId: 10 }],
      deps(admin)
    )
    expect(readiness.items[0].ready).toBe(false)
    expect(readiness.items[0].pendencies.map((p) => p.code)).toContain('GUARDIAN_REQUIRED')
    expect(readiness.items[0].minor?.kind).toBe('impubere')
  })
})

describe('parseBatchItems', () => {
  it('rejeita lote vazio, gigante e item invalido com erro claro', () => {
    expect(() => parseBatchItems({ items: [] })).toThrowError(/ao menos um/)
    expect(() =>
      parseBatchItems({
        items: Array.from({ length: 101 }, () => ({ templateId: TEMPLATE_ID, clientId: 10 })),
      })
    ).toThrowError(/Limite de 100/)
    expect(() => parseBatchItems({ items: [{ templateId: '', clientId: 10 }] })).toThrowError(
      /inválido/
    )
  })
})
