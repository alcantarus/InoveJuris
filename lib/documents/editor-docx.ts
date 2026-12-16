// Conteúdo do Editor Visual (JSON Tiptap) -> DOCX do motor, no servidor.
//
// É o que fecha a lacuna de persistência do editor: texto, formatação
// básica (negrito/itálico/sublinhado, alinhamento, título, listas), campos
// inseridos e bloco condicional viram um DOCX real com etiquetas [[...]],
// que segue o fluxo normal (versão rascunho -> publicar -> gerar).
//
// Limite honesto: a regeneração NÃO preserva a formatação rica de um Word
// enviado (estilos, tabelas, cabeçalho/rodapé, papel timbrado). Por isso ela
// só acontece quando a pessoa salva explicitamente "o conteúdo do editor";
// salvar o arquivo Word enviado continua preservando o arquivo original.

import PizZip from 'pizzip'
import { DocumentTemplateError } from './types'

export interface EditorDocNode {
  type: string
  attrs?: Record<string, unknown>
  content?: EditorDocNode[]
  text?: string
  marks?: Array<{ type: string }>
}

export const FIELD_NODE = 'variableField'
export const CONDITIONAL_NODE = 'representationBlock'

/**
 * Etiquetas reais do bloco condicional "se menor". Todas são calculadas
 * pelo motor (representation.ts) e vazias para cliente maior de idade:
 * representacao.frase/responsavel.* somem sozinhos na geração.
 */
export const CONDITIONAL_TAGS = [
  'representacao.frase',
  'responsavel.qualificacao',
  'responsavel.nome',
] as const

const MAX_NODES = 5000
const MAX_TEXT = 200_000

function fail(message: string): never {
  throw new DocumentTemplateError(message, [
    { level: 'error', code: 'INVALID_EDITOR_CONTENT', message },
  ])
}

/** Valida o JSON do editor recebido (tamanho, tipos, etiquetas). */
export function validateEditorDoc(input: unknown): EditorDocNode {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    fail('Conteúdo do editor inválido.')
  }
  const doc = input as EditorDocNode
  if (doc.type !== 'doc' || !Array.isArray(doc.content)) fail('Conteúdo do editor inválido.')

  let nodes = 0
  let textLength = 0
  const walk = (node: EditorDocNode) => {
    nodes += 1
    if (nodes > MAX_NODES) fail('Modelo grande demais para salvar pelo editor.')
    if (typeof node.type !== 'string' || !node.type) fail('Conteúdo do editor inválido.')
    if (node.type === 'text') {
      if (typeof node.text !== 'string') fail('Conteúdo do editor inválido.')
      textLength += node.text.length
      if (textLength > MAX_TEXT) fail('Texto do modelo grande demais.')
      // Etiqueta digitada à mão no texto viraria tag não vinculada: o campo
      // certo é a paleta "Inserir campo". [[ ]] literal não é suportado.
      if (/\[\[[^\]]+\]\]/.test(node.text)) {
        fail('Etiqueta [[...]] digitada no texto não vale: insira o campo pela paleta.')
      }
    }
    if (node.type === FIELD_NODE) {
      const tag = node.attrs?.tag
      if (typeof tag !== 'string' || !tag.trim() || tag.length > 200 || /[\[\]]/.test(tag)) {
        fail('Campo do editor sem etiqueta válida.')
      }
    }
    if (node.content !== undefined && !Array.isArray(node.content)) {
      fail('Conteúdo do editor inválido.')
    }
    node.content?.forEach(walk)
  }
  walk(doc)
  return doc
}

/** Etiquetas presentes no conteúdo (campos + expansão do bloco condicional). */
export function editorDocTags(doc: EditorDocNode): string[] {
  const tags: string[] = []
  const walk = (node: EditorDocNode) => {
    if (node.type === FIELD_NODE && typeof node.attrs?.tag === 'string') {
      const tag = node.attrs.tag.trim()
      if (tag && !tags.includes(tag)) tags.push(tag)
    }
    if (node.type === CONDITIONAL_NODE) {
      for (const tag of CONDITIONAL_TAGS) if (!tags.includes(tag)) tags.push(tag)
    }
    node.content?.forEach(walk)
  }
  walk(doc)
  return tags
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

interface RunFormat {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  sizeHalfPoints?: number
}

function runXml(text: string, format: RunFormat): string {
  const props = [
    format.bold ? '<w:b/>' : '',
    format.italic ? '<w:i/>' : '',
    format.underline ? '<w:u w:val="single"/>' : '',
    format.sizeHalfPoints ? `<w:sz w:val="${format.sizeHalfPoints}"/>` : '',
  ].join('')
  const rPr = props ? `<w:rPr>${props}</w:rPr>` : ''
  const parts = text.split('\n')
  const body = parts
    .map((part, index) => `${index > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${escapeXml(part)}</w:t>`)
    .join('')
  return `<w:r>${rPr}${body}</w:r>`
}

function inlineXml(node: EditorDocNode): string {
  let out = ''
  for (const child of node.content ?? []) {
    const marks = new Set((child.marks ?? []).map((mark) => mark.type))
    if (child.type === 'text') {
      out += runXml(child.text ?? '', {
        bold: marks.has('bold'),
        italic: marks.has('italic'),
        underline: marks.has('underline'),
      })
    } else if (child.type === FIELD_NODE) {
      const tag = String(child.attrs?.tag ?? '').trim()
      out += runXml(`[[${tag}]]`, {
        bold: child.attrs?.bold === true || marks.has('bold'),
        italic: child.attrs?.italic === true || marks.has('italic'),
        underline: child.attrs?.underline === true || marks.has('underline'),
      })
    } else if (child.type === 'hardBreak') {
      out += '<w:r><w:br/></w:r>'
    }
  }
  return out
}

function paragraphXml(
  node: EditorDocNode,
  options: { listKind?: 'bullet' | 'ordered' } = {}
): string {
  const alignRaw = typeof node.attrs?.textAlign === 'string' ? node.attrs.textAlign : null
  const align =
    alignRaw === 'center' || alignRaw === 'right' || alignRaw === 'justify'
      ? `<w:jc w:val="${alignRaw === 'justify' ? 'both' : alignRaw}"/>`
      : ''
  const isHeading = node.type === 'heading'
  const level = isHeading ? Math.min(3, Math.max(1, Number(node.attrs?.level ?? 1))) : 0
  const headingProps = isHeading
    ? `<w:pStyle w:val="Heading${level}"/>${level === 1 && !align ? '<w:jc w:val="center"/>' : ''}`
    : ''
  // Lista sem numbering.xml: marcador literal, simples e previsível no Word.
  const marker = options.listKind === 'bullet' ? '•  ' : options.listKind === 'ordered' ? '' : ''
  const indent = options.listKind ? '<w:ind w:left="720" w:hanging="360"/>' : ''
  const spacing = '<w:spacing w:after="160" w:line="360" w:lineRule="auto"/>'
  const pPr = `<w:pPr>${headingProps}${align}${indent}${spacing}</w:pPr>`
  const markerRun = marker ? runXml(marker, {}) : ''
  return `<w:p>${pPr}${markerRun}${inlineXml(node)}</w:p>`
}

function conditionalParagraphsXml(): string {
  // Expansão server-side do bloco "se menor" com etiquetas reais do motor.
  // Maior de idade: frase/qualificação/nome vazios (sobra a linha de
  // assinatura em branco, como nos modelos-semente). Menor: representado
  // (<16) ou assistido (16–18) conforme o cadastro — quem decide é o motor.
  const justify = '<w:pPr><w:jc w:val="both"/><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr>'
  return [
    `<w:p>${justify}${runXml('[[representacao.frase]]', {})}</w:p>`,
    `<w:p>${justify}${runXml('[[responsavel.qualificacao]]', {})}</w:p>`,
    `<w:p><w:pPr><w:spacing w:before="480" w:after="40"/></w:pPr>${runXml('_________________________________________', {})}</w:p>`,
    `<w:p>${runXml('[[responsavel.nome]]', {})}</w:p>`,
  ].join('')
}

function blocksXml(node: EditorDocNode, listKind?: 'bullet' | 'ordered'): string {
  let out = ''
  let orderedIndex = 0
  for (const child of node.content ?? []) {
    if (child.type === 'paragraph' || child.type === 'heading') {
      if (listKind === 'ordered') {
        orderedIndex += 1
        const xml = paragraphXml(child, { listKind })
        out += xml.replace('</w:pPr>', `</w:pPr>${runXml(`${orderedIndex}.  `, {})}`)
      } else {
        out += paragraphXml(child, { listKind })
      }
    } else if (child.type === CONDITIONAL_NODE) {
      out += conditionalParagraphsXml()
    } else if (child.type === 'bulletList') {
      out += blocksXml(child, 'bullet')
    } else if (child.type === 'orderedList') {
      out += blocksXml(child, 'ordered')
    } else if (child.type === 'listItem' || child.type === 'blockquote') {
      out += blocksXml(child, listKind)
    } else if (child.type === 'horizontalRule') {
      out += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="B0B7C3"/></w:pBdr></w:pPr></w:p>'
    }
    // Nós desconhecidos são ignorados (não inventam conteúdo no documento).
  }
  return out
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

const DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="160"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="200" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="160" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
</w:styles>`

/** Gera o DOCX da versão a partir do conteúdo do editor. */
export function buildDocxFromEditorDoc(input: unknown): { buffer: Buffer; tags: string[] } {
  const doc = validateEditorDoc(input)
  const body = blocksXml(doc) || '<w:p/>'
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`

  const zip = new PizZip()
  zip.file('[Content_Types].xml', CONTENT_TYPES)
  zip.file('_rels/.rels', ROOT_RELS)
  zip.file('word/_rels/document.xml.rels', DOCUMENT_RELS)
  zip.file('word/styles.xml', STYLES)
  zip.file('word/document.xml', document)

  return {
    buffer: zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer,
    tags: editorDocTags(doc),
  }
}
