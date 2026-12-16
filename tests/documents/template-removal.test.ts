import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/access-audit', () => ({ logAccessAudit: vi.fn(async () => undefined) }))
vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => {
    throw new Error('banco real nao deve ser usado neste teste')
  },
}))

import {
  archiveOrDeleteTemplate,
  decideTemplateRemoval,
  isArchivedTemplate,
} from '@/lib/documents/template-versions'
import { createFakeAdmin } from './helpers/fake-admin'

const ORG = 'org-demo'
const TEMPLATE_ID = 'd3f06d52-ea4f-4874-89ca-6d2e5c210c52'
const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: false },
  organizationId: ORG,
} as any

function baseTables(overrides: Record<string, any[]> = {}) {
  return {
    document_templates: [
      { id: TEMPLATE_ID, name: 'Procuração', organization_id: ORG, environment: 'test' },
    ],
    document_template_versions: [],
    template_variable_bindings: [],
    template_variables: [],
    generated_documents: [],
    ...overrides,
  }
}

describe('decideTemplateRemoval', () => {
  it('publicado ou com documento gerado arquiva; rascunho puro apaga', () => {
    expect(decideTemplateRemoval([{ status: 'published' }], 0)).toBe('archived')
    expect(decideTemplateRemoval([{ status: 'retired' }], 0)).toBe('archived')
    expect(decideTemplateRemoval([{ status: 'draft' }], 2)).toBe('archived')
    expect(decideTemplateRemoval([{ status: 'draft' }, { status: 'review' }], 0)).toBe('deleted')
    expect(decideTemplateRemoval([], 0)).toBe('deleted')
    expect(isArchivedTemplate([{ status: 'retired' }])).toBe(true)
    expect(isArchivedTemplate([{ status: 'draft' }])).toBe(false)
    expect(isArchivedTemplate([])).toBe(false)
  })
})

describe('archiveOrDeleteTemplate', () => {
  it('arquiva publicado preservando histórico e documentos gerados', async () => {
    const admin = createFakeAdmin(
      baseTables({
        document_template_versions: [
          { id: 'v1', template_id: TEMPLATE_ID, status: 'retired', organization_id: ORG, environment: 'test' },
          { id: 'v2', template_id: TEMPLATE_ID, status: 'published', organization_id: ORG, environment: 'test' },
          { id: 'v3', template_id: TEMPLATE_ID, status: 'draft', organization_id: ORG, environment: 'test' },
        ],
        generated_documents: [
          { id: 'g1', template_version_id: 'v2', organization_id: ORG, environment: 'test' },
        ],
      })
    )
    const result = await archiveOrDeleteTemplate(ctx, TEMPLATE_ID, { admin: admin as any })
    expect(result.action).toBe('archived')
    expect(result.generatedDocuments).toBe(1)
    // Nenhuma versão publicada sobra: some da geração; nada foi apagado.
    expect(admin.tables.document_template_versions.every((v: any) => v.status === 'retired')).toBe(true)
    expect(admin.tables.document_templates).toHaveLength(1)
    expect(admin.tables.generated_documents).toHaveLength(1)
    await expect(archiveOrDeleteTemplate(ctx, TEMPLATE_ID, { admin: admin as any })).rejects.toThrow(
      /já está arquivado/
    )
  })

  it('apaga rascunho nunca publicado sem documento gerado', async () => {
    const admin = createFakeAdmin(
      baseTables({
        document_template_versions: [
          { id: 'v1', template_id: TEMPLATE_ID, status: 'draft', organization_id: ORG, environment: 'test' },
        ],
        template_variable_bindings: [
          { id: 'b1', version_id: 'v1', organization_id: ORG, environment: 'test' },
        ],
      })
    )
    const result = await archiveOrDeleteTemplate(ctx, TEMPLATE_ID, { admin: admin as any })
    expect(result.action).toBe('deleted')
    expect(admin.tables.document_templates).toHaveLength(0)
    expect(admin.tables.document_template_versions).toHaveLength(0)
    expect(admin.tables.template_variable_bindings).toHaveLength(0)
  })

  it('modelo de outra organização/ambiente fica intocado', async () => {
    const admin = createFakeAdmin(
      baseTables({
        document_templates: [
          { id: TEMPLATE_ID, name: 'De outra org', organization_id: 'org-alheia', environment: 'test' },
        ],
        document_template_versions: [
          { id: 'v1', template_id: TEMPLATE_ID, status: 'published', organization_id: 'org-alheia', environment: 'test' },
        ],
      })
    )
    await expect(archiveOrDeleteTemplate(ctx, TEMPLATE_ID, { admin: admin as any })).rejects.toThrow(
      /não encontrado/
    )
    expect(admin.tables.document_templates).toHaveLength(1)
    expect(admin.tables.document_template_versions[0].status).toBe('published')
  })
})

import { deleteGeneratedDocument } from '@/lib/documents/generated-removal'

describe('deleteGeneratedDocument', () => {
  const DOC_ID = 'a3f06d52-ea4f-4874-89ca-6d2e5c210c52'
  it('exclui prévia/erro e bloqueia documento emitido', async () => {
    const admin = createFakeAdmin({
      generated_documents: [
        { id: DOC_ID, status: 'preview', organization_id: ORG, environment: 'test' },
      ],
    })
    const result = await deleteGeneratedDocument(ctx, DOC_ID, { admin: admin as any })
    expect(result.status).toBe('preview')
    expect(admin.tables.generated_documents).toHaveLength(0)

    const emitted = createFakeAdmin({
      generated_documents: [
        { id: DOC_ID, status: 'generated', organization_id: ORG, environment: 'test' },
      ],
    })
    await expect(deleteGeneratedDocument(ctx, DOC_ID, { admin: emitted as any })).rejects.toThrow(
      /não pode ser apagado/
    )
    expect(emitted.tables.generated_documents).toHaveLength(1)
  })
})
