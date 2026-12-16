import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/access-audit', () => ({ logAccessAudit: vi.fn(async () => undefined) }))
vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => {
    throw new Error('banco real nao deve ser usado neste teste')
  },
}))

import { buildDocxFromEditorDoc, editorDocTags } from '@/lib/documents/editor-docx'
import { analyzeTemplate } from '@/lib/documents/analyze'
import { renderTemplate } from '@/lib/documents/render'
import {
  applyBindings,
  bindingFromRow,
  normalizeBindingInputs,
  unmappedTemplateTags,
  type TemplateBinding,
} from '@/lib/documents/bindings'
import {
  createTemplate,
  createTemplateVersion,
  getTemplateVersion,
  replaceVersionBindings,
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

const editorDoc = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { level: 1, textAlign: 'center' },
      content: [{ type: 'text', text: 'PROCURAÇÃO' }],
    },
    {
      type: 'paragraph',
      attrs: { textAlign: 'justify' },
      content: [
        { type: 'text', text: 'Outorgante: ' },
        { type: 'variableField', attrs: { tag: 'clients.name', bold: true } },
        { type: 'text', text: ', valor ' },
        { type: 'variableField', attrs: { tag: 'manual.1' } },
        { type: 'text', text: ', lavrado em ' },
        { type: 'variableField', attrs: { tag: 'fixo.1' } },
        { type: 'text', text: '.' },
      ],
    },
    { type: 'representationBlock' },
  ],
}

const bindings = [
  { tag: 'clients.name', sourceKey: 'clients.name', kind: 'catalog' },
  { tag: 'manual.1', kind: 'manual', manualLabel: 'Valor combinado' },
  { tag: 'fixo.1', kind: 'fixed', fixedText: 'São Paulo' },
]

function tables() {
  return {
    organizations: [{ id: ORG, name: 'Escritorio Demo' }],
    document_templates: [
      { id: TEMPLATE_ID, name: 'Procuracao', category: 'Pecas', organization_id: ORG, environment: 'test' },
    ],
    document_template_versions: [] as any[],
    template_variable_bindings: [] as any[],
  }
}

const saveFile = async (input: any) => ({
  fileId: '91235717-11fa-4782-89ae-d8118e15d530',
  storagePath: 'drive://91235717-11fa-4782-89ae-d8118e15d530',
  sha256: 'b'.repeat(64),
  fileName: `Procuracao - v${input.version}.docx`,
})

describe('editor -> DOCX', () => {
  it('gera DOCX válido com etiquetas, formatação e bloco condicional expandido', () => {
    const { buffer, tags } = buildDocxFromEditorDoc(editorDoc)
    expect(tags).toEqual(
      expect.arrayContaining([
        'clients.name',
        'manual.1',
        'fixo.1',
        'representacao.frase',
        'responsavel.qualificacao',
        'responsavel.nome',
      ])
    )
    const analysis = analyzeTemplate(buffer)
    expect(analysis.issues.filter((issue) => issue.level === 'error')).toHaveLength(0)
    expect(analysis.tags).toEqual(expect.arrayContaining(tags))

    const rendered = renderTemplate({
      template: buffer,
      data: {
        'clients.name': 'Maria Silva',
        'manual.1': 'R$ 1.000,00',
        'fixo.1': 'São Paulo',
        'representacao.frase': '',
        'responsavel.qualificacao': '',
        'responsavel.nome': '',
      },
    })
    expect(rendered.missingTags).toHaveLength(0)
    const xml = analyzeTemplate(rendered.buffer)
    expect(xml.tags).toHaveLength(0)
  })

  it('rejeita etiqueta digitada à mão e conteúdo inválido', () => {
    expect(() =>
      buildDocxFromEditorDoc({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Oi [[clients.name]]' }] }],
      })
    ).toThrow(/paleta/)
    expect(() => buildDocxFromEditorDoc({ type: 'doc' })).toThrow()
    expect(editorDocTags(editorDoc as any)).toContain('representacao.frase')
  })
})

describe('bindings fixed/manual', () => {
  it('fixed entra no documento, manual só com valor do lote', () => {
    const rows: TemplateBinding[] = [
      bindingFromRow({ tag: 'fixo.1', binding_kind: 'fixed', fixed_text: 'São Paulo' }),
      bindingFromRow({ tag: 'manual.1', binding_kind: 'manual', manual_label: 'Valor' }),
      bindingFromRow({ tag: 'nome', source_key: 'clients.name' }),
    ]
    const without = applyBindings({ 'clients.name': 'Maria' }, rows, {})
    expect(without['fixo.1']).toBe('São Paulo')
    expect(without['manual.1']).toBeUndefined()
    expect(without.nome).toBe('Maria')

    const withManual = applyBindings({ 'clients.name': 'Maria' }, rows, { 'manual.1': 'R$ 10' })
    expect(withManual['manual.1']).toBe('R$ 10')
    expect(unmappedTemplateTags({ tags: ['fixo.1', 'manual.1'], bindings: rows })).toEqual([])
  })

  it('normaliza entrada e rejeita sourceKey fora do catálogo', () => {
    expect(normalizeBindingInputs(bindings)).toHaveLength(3)
    expect(normalizeBindingInputs([{ tag: 'x', sourceKey: 'nao.existe' }])).toBeNull()
    expect(normalizeBindingInputs([{ tag: 'x', kind: 'outro' }])).toBeNull()
  })
})

describe('salvar versão do editor', () => {
  it('cria versão rascunho com editor_content e bindings completos', async () => {
    const admin = createFakeAdmin(tables())
    const result = await createTemplateVersion(
      ctx,
      { templateId: TEMPLATE_ID, editorContent: editorDoc, bindings },
      { admin: admin as any, saveTemplateFile: saveFile }
    )
    expect(result.version.version).toBe(1)
    expect(result.editorContentSaved).toBe(true)
    expect(result.bindingKindsSaved).toBe(true)
    expect(admin.tables.document_template_versions[0].editor_content).toEqual(editorDoc)
    const saved = admin.tables.template_variable_bindings
    expect(saved.find((row: any) => row.tag === 'fixo.1')?.binding_kind).toBe('fixed')
    expect(saved.find((row: any) => row.tag === 'representacao.frase')?.source_key).toBe(
      'representacao.frase'
    )

    const detail = await getTemplateVersion(ctx, TEMPLATE_ID, result.version.id, {
      admin: admin as any,
    })
    expect(detail.editorContent).toEqual(editorDoc)
    expect(detail.bindings.find((binding) => binding.tag === 'manual.1')?.kind).toBe('manual')
  })

  it('degrada pré-SQL com aviso, sem fingir que gravou', async () => {
    const admin = createFakeAdmin(tables(), {
      failColumns: [
        'document_template_versions.editor_content',
        'template_variable_bindings.binding_kind',
        'template_variable_bindings.fixed_text',
        'template_variable_bindings.manual_label',
      ],
    })
    const result = await createTemplateVersion(
      ctx,
      { templateId: TEMPLATE_ID, editorContent: editorDoc, bindings },
      { admin: admin as any, saveTemplateFile: saveFile }
    )
    expect(result.editorContentSaved).toBe(false)
    expect(result.bindingKindsSaved).toBe(false)
    expect(result.warnings.length).toBeGreaterThanOrEqual(2)
    expect(admin.tables.document_template_versions).toHaveLength(1)
    expect(admin.tables.template_variable_bindings.length).toBeGreaterThan(0)
    expect(
      admin.tables.template_variable_bindings.every((row: any) => !('binding_kind' in row))
    ).toBe(true)
  })

  it('PATCH de bindings só em rascunho; publicada é imutável', async () => {
    const admin = createFakeAdmin(tables())
    const created = await createTemplateVersion(
      ctx,
      { templateId: TEMPLATE_ID, editorContent: editorDoc, bindings },
      { admin: admin as any, saveTemplateFile: saveFile }
    )
    const patched = await replaceVersionBindings(
      ctx,
      TEMPLATE_ID,
      created.version.id,
      [{ tag: 'clients.name', sourceKey: 'clients.name', kind: 'catalog' }],
      { admin: admin as any }
    )
    expect(patched.bindingKindsSaved).toBe(true)
    expect(admin.tables.template_variable_bindings).toHaveLength(1)

    admin.tables.document_template_versions[0].status = 'published'
    await expect(
      replaceVersionBindings(ctx, TEMPLATE_ID, created.version.id, [], { admin: admin as any })
    ).rejects.toThrow(/imutável|nova versão/)
  })

  it('cria modelo novo', async () => {
    const admin = createFakeAdmin(tables())
    const template = await createTemplate(
      ctx,
      { name: 'Declaração', category: 'Peças' },
      { admin: admin as any }
    )
    expect(template.name).toBe('Declaração')
    expect(admin.tables.document_templates).toHaveLength(2)
  })

  it('cria modelo só com nome, sem categoria e sem arquivo ainda', async () => {
    const admin = createFakeAdmin(tables())
    const template = await createTemplate(ctx, { name: 'Procuração' }, { admin: admin as any })
    expect(template.name).toBe('Procuração')
    expect(template.category).toBeNull()
    const row = admin.tables.document_templates.find((r: any) => r.name === 'Procuração')!
    // file_url é NOT NULL no schema real; '' = sem arquivo ainda (publicar
    // sobrescreve). created_by não existe na tabela.
    expect(row.file_url).toBe('')
    expect(row).not.toHaveProperty('created_by')
    expect(row.environment).toBe(ctx.environment)
    expect(row.organization_id).toBe(ctx.organizationId)
  })

  it('erro de banco ao criar modelo volta com o motivo, nunca genérico', async () => {
    const admin = createFakeAdmin(tables(), { failColumns: ['document_templates.file_url'] })
    await expect(
      createTemplate(ctx, { name: 'Procuração' }, { admin: admin as any })
    ).rejects.toThrow(/Não foi possível criar o modelo\. Motivo:/)
  })
})
