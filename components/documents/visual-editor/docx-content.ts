'use client'

// Converte o DOCX enviado (estrutura extraída: parágrafos, alinhamento,
// negrito/itálico/sublinhado e etiquetas [[...]]) no documento do Editor
// Visual. É uma leitura local do arquivo — o DOCX original não é alterado.

import PizZip from 'pizzip'
import { parseDocxXml } from '../DocumentPreviewModal'
import { EDITOR_FIELD_BY_KEY } from './field-catalog'
import {
  CONDITIONAL_NODE,
  DEFAULT_PAGE_SETTINGS,
  FIELD_NODE,
  STYLE_PRESETS,
  exampleContext,
  initialBinding,
  tagDisplayLabel,
  type Bindings,
  type EditorNode,
  type ExampleScenario,
  type FieldBinding,
} from './editor-model'
import type { FieldAttrs } from './nodes'

const TAG_PATTERN = /\[\[([^\[\]]+)\]\]/g

export function chipAttrsFor(
  tag: string,
  binding: FieldBinding | undefined,
  scenario: ExampleScenario,
  format: {
    bold?: boolean
    italic?: boolean
    underline?: boolean
    fontFamily?: string | null
    fontSizePt?: number | null
  } = {}
): FieldAttrs {
  const context = exampleContext(scenario)
  const effective = binding ?? initialBinding(tag)
  let example = ''
  if (effective.kind === 'catalog') example = context[effective.sourceKey] ?? ''
  else if (effective.kind === 'fixed') example = effective.text
  else if (effective.kind === 'manual') example = `[perguntar ao gerar: ${effective.label}]`

  return {
    tag,
    label: tagDisplayLabel(tag, effective),
    example,
    state: effective.kind === 'catalog' ? 'bound' : effective.kind,
    bold: format.bold === true,
    italic: format.italic === true,
    underline: format.underline === true,
    fontFamily: format.fontFamily ?? null,
    fontSizePt: format.fontSizePt ?? null,
  }
}

export interface ExtractedTemplate {
  doc: EditorNode
  tags: string[]
  bindings: Bindings
}

/** Lê o DOCX no navegador e monta o documento editável + vínculos iniciais. */
export async function extractTemplateFromDocx(
  file: Blob,
  scenario: ExampleScenario = 'maior'
): Promise<ExtractedTemplate> {
  const buffer = await file.arrayBuffer()
  const xml = new PizZip(buffer).file('word/document.xml')?.asText()
  if (!xml) throw new Error('Não foi possível ler o conteúdo do arquivo Word.')

  const blocks = parseDocxXml(xml)
  const tags: string[] = []
  const bindings: Bindings = {}

  const paragraphs: EditorNode[] = blocks.map((block) => {
    const content: EditorNode[] = []
    for (const run of block.runs) {
      const marks = [
        ...(run.bold ? [{ type: 'bold' }] : []),
        ...(run.italic ? [{ type: 'italic' }] : []),
        ...(run.underline ? [{ type: 'underline' }] : []),
      ]
      let lastIndex = 0
      for (const match of run.text.matchAll(TAG_PATTERN)) {
        const before = run.text.slice(lastIndex, match.index)
        if (before) content.push({ type: 'text', text: before, marks })
        const tag = match[1].trim()
        if (!tags.includes(tag)) tags.push(tag)
        if (!bindings[tag]) bindings[tag] = initialBinding(tag)
        content.push({
          type: FIELD_NODE,
          attrs: { ...chipAttrsFor(tag, bindings[tag], scenario, run) },
        })
        lastIndex = (match.index ?? 0) + match[0].length
      }
      const rest = run.text.slice(lastIndex)
      if (rest) content.push({ type: 'text', text: rest, marks })
    }
    return {
      type: 'paragraph',
      attrs: { textAlign: block.align === 'left' ? null : block.align },
      content,
    }
  })

  return {
    doc: {
      type: 'doc',
      attrs: { page: { ...DEFAULT_PAGE_SETTINGS } },
      content: paragraphs.length ? paragraphs : [{ type: 'paragraph' }],
    },
    tags,
    bindings,
  }
}

/** Documento inicial vazio com orientação, para começar do zero no editor. */
export function blankTemplateDoc(): EditorNode {
  return {
    type: 'doc',
    attrs: { page: { ...DEFAULT_PAGE_SETTINGS } },
    content: [
      {
        type: 'heading',
        attrs: { level: 1, ...STYLE_PRESETS.titulo.paragraph },
        content: [
          {
            type: 'text',
            text: 'Título do documento',
            marks: [
              { type: 'bold' },
              { type: 'textStyle', attrs: { fontSizePt: STYLE_PRESETS.titulo.inline.fontSizePt } },
            ],
          },
        ],
      },
      {
        type: 'paragraph',
        attrs: { ...STYLE_PRESETS.paragrafo.paragraph },
        content: [
          { type: 'text', text: 'Escreva o texto do modelo e insira campos pela paleta ao lado. Exemplo: ' },
          {
            type: FIELD_NODE,
            attrs: { ...chipAttrsFor('clients.name', { kind: 'catalog', sourceKey: 'clients.name' }, 'maior') },
          },
          { type: 'text', text: '.' },
        ],
      },
    ],
  }
}

export function conditionalBlockNode(): EditorNode {
  return { type: CONDITIONAL_NODE }
}

export function fieldNodeFor(sourceKey: string, scenario: ExampleScenario): EditorNode {
  const field = EDITOR_FIELD_BY_KEY.get(sourceKey)
  return {
    type: FIELD_NODE,
    attrs: {
      ...chipAttrsFor(sourceKey, { kind: 'catalog', sourceKey }, scenario),
      label: field?.label ?? sourceKey,
    },
  }
}
