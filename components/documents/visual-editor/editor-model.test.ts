import { describe, expect, it } from 'vitest'
import {
  blockingItems,
  buildChecklist,
  buildPreview,
  collectTags,
  conditionalPreviewText,
  exampleContext,
  initialBindings,
  persistableBindings,
  type EditorNode,
} from './editor-model'

function docWithField(tag: string, attrs: Record<string, unknown> = {}): EditorNode {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Cliente: ' },
          { type: 'variableField', attrs: { tag, ...attrs } },
        ],
      },
    ],
  }
}

describe('vínculos iniciais', () => {
  it('etiqueta oficial vincula sozinha; livre fica pendente', () => {
    const bindings = initialBindings(['clients.name', 'nome_cliente'])
    expect(bindings['clients.name']).toEqual({ kind: 'catalog', sourceKey: 'clients.name' })
    expect(bindings['nome_cliente']).toEqual({ kind: 'unbound' })
  })
})

describe('prévia Como fica', () => {
  it('mostra valor de exemplo com a formatação da etiqueta', () => {
    const doc = docWithField('clients.name', { bold: true, underline: true })
    const blocks = buildPreview(doc, initialBindings(['clients.name']), 'maior')
    const segment = blocks[0].segments.find((s) => s.kind === 'field')
    expect(segment?.text).toBe('Maria Exemplo da Silva')
    expect(segment?.bold).toBe(true)
    expect(segment?.underline).toBe(true)
  })

  it('etiqueta sem vínculo vira [FALTA: ...]', () => {
    const doc = docWithField('nome_cliente')
    const blocks = buildPreview(doc, initialBindings(['nome_cliente']), 'maior')
    expect(blocks[0].segments.some((s) => s.kind === 'missing' && s.text.includes('FALTA'))).toBe(true)
  })

  it('texto fixo e perguntar ao gerar aparecem na prévia', () => {
    const doc = docWithField('fixo.1')
    const fixed = buildPreview(doc, { 'fixo.1': { kind: 'fixed', text: 'São Paulo' } }, 'maior')
    expect(fixed[0].segments.some((s) => s.text === 'São Paulo')).toBe(true)
    const manual = buildPreview(doc, { 'fixo.1': { kind: 'manual', label: 'Valor combinado' } }, 'maior')
    expect(manual[0].segments.some((s) => s.kind === 'manual')).toBe(true)
  })
})

describe('cenários de representação do menor', () => {
  it('maior de idade: bloco condicional some', () => {
    expect(conditionalPreviewText('maior')).toBeNull()
    expect(exampleContext('maior')['representacao.frase']).toBe('')
  })

  it('impúbere representado pela mãe: só a mãe assina', () => {
    const lines = conditionalPreviewText('impubere-mae')!
    expect(lines[0]).toContain('representado por sua mãe')
    expect(lines[0]).toContain('absolutamente incapaz')
    expect(lines[1]).toContain('Ana Exemplo da Silva')
    expect(lines[1]).not.toContain('Pedro Exemplo da Silva (menor')
  })

  it('púbere assistido pelo pai: os dois assinam', () => {
    const lines = conditionalPreviewText('pubere-pai')!
    expect(lines[0]).toContain('assistido por seu pai')
    expect(lines[0]).toContain('relativamente incapaz')
    expect(lines[1]).toContain('Lucas Exemplo de Souza')
    expect(lines[1]).toContain('Carlos Exemplo de Souza')
  })

  it('troca pai/mãe muda responsável e frase', () => {
    expect(exampleContext('impubere-pai')['responsavel.nome']).toContain('Carlos')
    expect(exampleContext('pubere-mae')['representacao.frase']).toContain('assistido por sua mãe')
  })
})

describe('checklist e persistência', () => {
  const doc = docWithField('nome_cliente')

  it('etiqueta sem vínculo bloqueia publicar', () => {
    const items = buildChecklist({
      doc,
      bindings: initialBindings(['nome_cliente']),
      fileTags: ['nome_cliente'],
      hasSavedDraft: true,
    })
    expect(blockingItems(items).length).toBeGreaterThan(0)
  })

  it('vinculada e salva: nada bloqueia', () => {
    const items = buildChecklist({
      doc,
      bindings: { nome_cliente: { kind: 'catalog', sourceKey: 'clients.name' } },
      fileTags: ['nome_cliente'],
      hasSavedDraft: true,
    })
    expect(blockingItems(items)).toHaveLength(0)
  })

  it('campo fora do arquivo avisa; texto fixo é salvo com a versão', () => {
    const items = buildChecklist({
      doc: docWithField('fixo.1'),
      bindings: { 'fixo.1': { kind: 'fixed', text: 'X' } },
      fileTags: ['outra'],
      hasSavedDraft: true,
    })
    expect(items.some((i) => i.severity === 'warn' && i.label.includes('arquivo Word'))).toBe(true)
    expect(items.some((i) => i.severity === 'info' && i.label.includes('são salvos'))).toBe(true)
  })

  it('persiste catálogo, texto fixo e campo inserido fora do arquivo', () => {
    const doc: EditorNode = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'variableField', attrs: { tag: 'nome_cliente' } },
            { type: 'variableField', attrs: { tag: 'fixo.1' } },
            { type: 'variableField', attrs: { tag: 'fora_do_arquivo' } },
          ],
        },
        { type: 'representationBlock' },
      ],
    }
    const result = persistableBindings(
      {
        nome_cliente: { kind: 'catalog', sourceKey: 'clients.name' },
        'fixo.1': { kind: 'fixed', text: 'X' },
        fora_do_arquivo: { kind: 'catalog', sourceKey: 'clients.city' },
      },
      ['nome_cliente'],
      doc
    )
    expect(result).toContainEqual({ tag: 'nome_cliente', sourceKey: 'clients.name', kind: 'catalog' })
    expect(result).toContainEqual({ tag: 'fixo.1', sourceKey: null, kind: 'fixed', fixedText: 'X' })
    expect(result).toContainEqual({ tag: 'fora_do_arquivo', sourceKey: 'clients.city', kind: 'catalog' })
    expect(result).toContainEqual({
      tag: 'representacao.frase',
      sourceKey: 'representacao.frase',
      kind: 'catalog',
    })
  })

  it('collectTags não repete etiqueta', () => {
    const doc: EditorNode = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'variableField', attrs: { tag: 'clients.name' } }] },
        { type: 'paragraph', content: [{ type: 'variableField', attrs: { tag: 'clients.name' } }] },
      ],
    }
    expect(collectTags(doc)).toEqual(['clients.name'])
  })
})
