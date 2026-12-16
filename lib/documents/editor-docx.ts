// Conteúdo do Editor Visual (JSON Tiptap) -> DOCX do motor, no servidor.
//
// É o que fecha a lacuna de persistência do editor: texto, formatação
// (negrito/itálico/sublinhado, fonte e tamanho, alinhamento, título, listas,
// espaçamento, recuos e presets de parágrafo), campos inseridos, bloco
// condicional, tabela, bloco de assinatura, quebra de página e a página A4
// (margens, cabeçalho, rodapé e número de página) viram um DOCX real com
// etiquetas [[...]], que segue o fluxo normal (versão rascunho -> publicar
// -> gerar).
//
// Contrato de dados (editor_content):
//  - doc.attrs.page = { marginTopCm, marginRightCm, marginBottomCm,
//    marginLeftCm, headerText, footerText, showPageNumber } (A4).
//  - mark 'textStyle' com attrs { fontFamily, fontSizePt } no texto;
//    variableField com attrs fontFamily/fontSizePt + bold/italic/underline.
//  - paragraph/heading com attrs textAlign, lineSpacing (1|1.5|2),
//    spaceBeforePt, spaceAfterPt, firstLineIndent (boolean) e stylePreset
//    ('titulo'|'clausula'|'paragrafo'|'citacao').
//  - nós pageBreak, signatureBlock (attrs.signer
//    'cliente'|'advogado'|'responsavel') e
//    table > tableRow > tableCell (attrs.header) > paragraph.
//
// Compatibilidade: documento antigo, sem attrs.page e sem os attrs novos,
// gera o mesmo DOCX de antes (margens de 1440 twips, espaçamento depois de
// 160/ linha 360, sem cabeçalho/rodapé) — só ganha o pgSz A4 explícito.
//
// Decisões de validação (documentadas e testadas):
//  - Fonte fora da lista permitida é REJEITADA com erro legível (a lista é
//    fechada para o DOCX sair previsível em qualquer Word).
//  - Tamanho de fonte fora de 10–18pt é AJUSTADO (clamp) para a faixa, não
//    rejeitado: um 9pt ou 20pt vindo do editor não pode impedir salvar o
//    modelo; o documento sai com 10pt/18pt. Tipo inválido (texto, NaN,
//    zero/negativo) é rejeitado.
//  - Margens, espaçamentos, alinhamento, preset, signer e estrutura/limites
//    de tabela inválidos são rejeitados com mensagem legível.
//  - attrs null contam como ausentes (o Tiptap usa null como padrão, ex.:
//    textAlign: null, colspan: 1, colwidth: null nas células).
//
// Limite honesto: a regeneração NÃO preserva a formatação rica de um Word
// enviado (estilos próprios, papel timbrado). Por isso ela só acontece
// quando a pessoa salva explicitamente "o conteúdo do editor"; salvar o
// arquivo Word enviado continua preservando o arquivo original.

import PizZip from 'pizzip'
import { DocumentTemplateError } from './types'

export interface EditorMark {
  type: string
  attrs?: Record<string, unknown>
}

export interface EditorDocNode {
  type: string
  attrs?: Record<string, unknown>
  content?: EditorDocNode[]
  text?: string
  marks?: EditorMark[]
}

export interface EditorPageAttrs {
  marginTopCm?: number
  marginRightCm?: number
  marginBottomCm?: number
  marginLeftCm?: number
  headerText?: string
  footerText?: string
  showPageNumber?: boolean
}

export type EditorStylePreset = 'titulo' | 'clausula' | 'paragrafo' | 'citacao'
export type SignatureSigner = 'cliente' | 'advogado' | 'responsavel'

export const FIELD_NODE = 'variableField'
export const CONDITIONAL_NODE = 'representationBlock'
export const PAGE_BREAK_NODE = 'pageBreak'
export const SIGNATURE_NODE = 'signatureBlock'
export const TABLE_NODE = 'table'

/** Fontes permitidas no editor (lista fechada; fora dela, erro legível). */
export const EDITOR_ALLOWED_FONTS = [
  'Times New Roman',
  'Arial',
  'Calibri',
  'Garamond',
  'Cambria',
  'Georgia',
  'Verdana',
  'Courier New',
] as const

export const EDITOR_MIN_FONT_SIZE_PT = 10
export const EDITOR_MAX_FONT_SIZE_PT = 18

export const MAX_TABLE_ROWS = 100
export const MAX_TABLE_COLS = 10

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

/**
 * Etiquetas reais de cada bloco de assinatura (conferidas no catálogo,
 * lib/documents/catalog.ts: clients.name/document, lawyer.name/oab/ufOab e
 * responsavel.nome/cpf existem com esses nomes exatos).
 */
export const SIGNATURE_TAGS: Record<SignatureSigner, readonly string[]> = {
  cliente: ['clients.name', 'clients.document'],
  advogado: ['lawyer.name', 'lawyer.oab', 'lawyer.ufOab'],
  responsavel: ['responsavel.nome', 'responsavel.cpf'],
}

const MAX_NODES = 5000
const MAX_TEXT = 200_000
const MAX_HEADER_FOOTER_TEXT = 200
const MAX_MARGIN_CM = 10
const MAX_SPACE_PT = 72

// A4 em twips (1 twip = 1/20 pt; 1 cm ≈ 567 twips).
const A4_WIDTH_TWIPS = 11906
const A4_HEIGHT_TWIPS = 16838
const TWIPS_PER_CM = 567
const DEFAULT_MARGIN_CM = 2.54 // 1440 twips: a margem que o DOCX antigo já tinha
const HEADER_FOOTER_DISTANCE_TWIPS = 720
const FIRST_LINE_INDENT_TWIPS = 709 // ~1,25 cm (recuo de primeira linha)
const CITATION_LEFT_INDENT_TWIPS = 2268 // 4 cm (citação longa, padrão ABNT)

const STYLE_PRESETS: readonly string[] = ['titulo', 'clausula', 'paragrafo', 'citacao']
const TEXT_ALIGNS: readonly string[] = ['left', 'center', 'right', 'justify']
const SIGNERS: readonly string[] = ['cliente', 'advogado', 'responsavel']

function fail(message: string): never {
  throw new DocumentTemplateError(message, [
    { level: 'error', code: 'INVALID_EDITOR_CONTENT', message },
  ])
}

/** attr presente de verdade: undefined e null (padrão do Tiptap) = ausente. */
function present(value: unknown): boolean {
  return value !== undefined && value !== null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Nome canônico da fonte permitida, ou null se fora da lista. Aceita a
 * forma que o editor pode mandar ("Times New Roman, serif", aspas, caixa
 * diferente) e devolve o nome exato da lista.
 */
export function normalizeEditorFontFamily(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const first = value.split(',')[0].trim().replace(/^["']|["']$/g, '').trim()
  if (!first) return null
  return (
    EDITOR_ALLOWED_FONTS.find((font) => font.toLowerCase() === first.toLowerCase()) ?? null
  )
}

/** Tamanho ajustado à faixa do editor (10–18pt): clamp documentado acima. */
export function clampEditorFontSizePt(sizePt: number): number {
  return Math.min(EDITOR_MAX_FONT_SIZE_PT, Math.max(EDITOR_MIN_FONT_SIZE_PT, sizePt))
}

function validateFontAttrs(attrs: Record<string, unknown> | undefined, where: string): void {
  if (!attrs) return
  if (present(attrs.fontFamily) && !normalizeEditorFontFamily(attrs.fontFamily)) {
    fail(
      `Fonte não permitida ${where}: "${String(attrs.fontFamily)}". ` +
        `Use uma destas: ${EDITOR_ALLOWED_FONTS.join(', ')}.`
    )
  }
  if (present(attrs.fontSizePt)) {
    const size = attrs.fontSizePt
    if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
      fail(
        `Tamanho da fonte inválido ${where}: informe um número de pontos ` +
          `entre ${EDITOR_MIN_FONT_SIZE_PT} e ${EDITOR_MAX_FONT_SIZE_PT}.`
      )
    }
  }
}

function validateBooleanAttr(
  attrs: Record<string, unknown> | undefined,
  key: string,
  label: string
): void {
  if (attrs && present(attrs[key]) && typeof attrs[key] !== 'boolean') {
    fail(`${label} inválido: deve ser verdadeiro ou falso.`)
  }
}

function validatePageAttrs(page: unknown): void {
  if (!present(page)) return
  if (!isRecord(page)) fail('Configuração de página do editor inválida.')
  const margins: Array<[keyof EditorPageAttrs, string]> = [
    ['marginTopCm', 'superior'],
    ['marginRightCm', 'direita'],
    ['marginBottomCm', 'inferior'],
    ['marginLeftCm', 'esquerda'],
  ]
  for (const [key, label] of margins) {
    const value = page[key]
    if (!present(value)) continue
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_MARGIN_CM) {
      fail(`Margem ${label} inválida: informe um valor entre 0 e ${MAX_MARGIN_CM} cm.`)
    }
  }
  const left = typeof page.marginLeftCm === 'number' ? page.marginLeftCm : DEFAULT_MARGIN_CM
  const right = typeof page.marginRightCm === 'number' ? page.marginRightCm : DEFAULT_MARGIN_CM
  const top = typeof page.marginTopCm === 'number' ? page.marginTopCm : DEFAULT_MARGIN_CM
  const bottom = typeof page.marginBottomCm === 'number' ? page.marginBottomCm : DEFAULT_MARGIN_CM
  if (left + right >= 19) {
    fail('Margens esquerda e direita grandes demais para a folha A4: sobraria quase nada para o texto.')
  }
  if (top + bottom >= 27) {
    fail('Margens superior e inferior grandes demais para a folha A4: sobraria quase nada para o texto.')
  }
  for (const [key, label] of [
    ['headerText', 'Texto do cabeçalho'],
    ['footerText', 'Texto do rodapé'],
  ] as const) {
    const value = page[key]
    if (!present(value)) continue
    if (typeof value !== 'string') fail(`${label} inválido.`)
    if (value.length > MAX_HEADER_FOOTER_TEXT) {
      fail(`${label} grande demais: no máximo ${MAX_HEADER_FOOTER_TEXT} caracteres.`)
    }
    if (/\[\[[^\]]+\]\]/.test(value)) {
      fail(`${label} não aceita etiqueta [[...]]: campo do sistema vai no corpo do documento.`)
    }
  }
  validateBooleanAttr(page, 'showPageNumber', 'Mostrar número de página')
}

function validateParagraphAttrs(node: EditorDocNode): void {
  const attrs = node.attrs
  if (!attrs) return
  if (present(attrs.textAlign) && !TEXT_ALIGNS.includes(String(attrs.textAlign))) {
    fail('Alinhamento do parágrafo inválido: use esquerda, centro, direita ou justificado.')
  }
  if (present(attrs.lineSpacing) && ![1, 1.5, 2].includes(attrs.lineSpacing as number)) {
    fail('Espaçamento entre linhas inválido: use simples (1), 1,5 ou duplo (2).')
  }
  for (const [key, label] of [
    ['spaceBeforePt', 'Espaço antes do parágrafo'],
    ['spaceAfterPt', 'Espaço depois do parágrafo'],
  ] as const) {
    const value = attrs[key]
    if (!present(value)) continue
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_SPACE_PT) {
      fail(`${label} inválido: informe um valor entre 0 e ${MAX_SPACE_PT} pt.`)
    }
  }
  validateBooleanAttr(attrs, 'firstLineIndent', 'Recuo de primeira linha')
  if (present(attrs.stylePreset) && !STYLE_PRESETS.includes(String(attrs.stylePreset))) {
    fail('Estilo de parágrafo inválido: use título, cláusula, parágrafo ou citação.')
  }
  if (node.type === 'heading' && present(attrs.level) && typeof attrs.level !== 'number') {
    fail('Nível do título inválido.')
  }
}

function validateTable(node: EditorDocNode): void {
  const rows = node.content ?? []
  if (rows.length === 0) fail('Tabela vazia: insira pelo menos uma linha.')
  if (rows.length > MAX_TABLE_ROWS) {
    fail(`Tabela grande demais: no máximo ${MAX_TABLE_ROWS} linhas.`)
  }
  for (const row of rows) {
    if (row.type !== 'tableRow') fail('Tabela inválida: dentro dela só pode haver linhas.')
    const cells = row.content ?? []
    if (cells.length === 0) fail('Linha de tabela vazia: insira pelo menos uma célula.')
    if (cells.length > MAX_TABLE_COLS) {
      fail(`Tabela larga demais: no máximo ${MAX_TABLE_COLS} colunas.`)
    }
    for (const cell of cells) {
      if (cell.type !== 'tableCell' && cell.type !== 'tableHeader') {
        fail('Tabela inválida: dentro da linha só pode haver células.')
      }
      validateBooleanAttr(cell.attrs, 'header', 'Célula de cabeçalho')
      // O Tiptap manda colspan/rowspan/colwidth em toda célula; mescla
      // (colspan/rowspan > 1) ainda não é suportada e não pode sumir em
      // silêncio distorcendo a tabela.
      for (const key of ['colspan', 'rowspan'] as const) {
        const value = cell.attrs?.[key]
        if (present(value) && value !== 1) {
          fail('Célula mesclada ainda não é suportada na tabela do editor.')
        }
      }
      for (const child of cell.content ?? []) {
        if (child.type !== 'paragraph' && child.type !== 'heading') {
          fail('Dentro da célula da tabela só pode haver texto (parágrafo).')
        }
      }
    }
  }
}

/** Valida o JSON do editor recebido (tamanho, tipos, etiquetas, attrs). */
export function validateEditorDoc(input: unknown): EditorDocNode {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    fail('Conteúdo do editor inválido.')
  }
  const doc = input as EditorDocNode
  if (doc.type !== 'doc' || !Array.isArray(doc.content)) fail('Conteúdo do editor inválido.')
  if (present(doc.attrs) && !isRecord(doc.attrs)) fail('Conteúdo do editor inválido.')
  validatePageAttrs(doc.attrs?.page)

  let nodes = 0
  let textLength = 0
  const walk = (node: EditorDocNode) => {
    nodes += 1
    if (nodes > MAX_NODES) fail('Modelo grande demais para salvar pelo editor.')
    if (!isRecord(node) || typeof node.type !== 'string' || !node.type) {
      fail('Conteúdo do editor inválido.')
    }
    if (present(node.attrs) && !isRecord(node.attrs)) fail('Conteúdo do editor inválido.')
    if (present(node.marks)) {
      if (!Array.isArray(node.marks)) fail('Formatação do editor inválida.')
      for (const mark of node.marks) {
        if (!isRecord(mark) || typeof mark.type !== 'string' || !mark.type) {
          fail('Formatação do editor inválida.')
        }
        if (present(mark.attrs) && !isRecord(mark.attrs)) fail('Formatação do editor inválida.')
        if (mark.type === 'textStyle') validateFontAttrs(mark.attrs, 'no texto')
      }
    }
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
      validateFontAttrs(node.attrs, 'no campo inserido')
      validateBooleanAttr(node.attrs, 'bold', 'Negrito do campo')
      validateBooleanAttr(node.attrs, 'italic', 'Itálico do campo')
      validateBooleanAttr(node.attrs, 'underline', 'Sublinhado do campo')
    }
    if (node.type === 'paragraph' || node.type === 'heading') validateParagraphAttrs(node)
    if (node.type === SIGNATURE_NODE) {
      if (!SIGNERS.includes(String(node.attrs?.signer))) {
        fail('Bloco de assinatura inválido: escolha cliente, advogado ou responsável.')
      }
      validateFontAttrs(node.attrs, 'na assinatura')
    }
    if (node.type === TABLE_NODE) validateTable(node)
    if (node.content !== undefined && !Array.isArray(node.content)) {
      fail('Conteúdo do editor inválido.')
    }
    node.content?.forEach(walk)
  }
  walk(doc)
  return doc
}

/** Etiquetas presentes no conteúdo (campos + blocos condicional/assinatura). */
export function editorDocTags(doc: EditorDocNode): string[] {
  const tags: string[] = []
  const push = (tag: string) => {
    if (tag && !tags.includes(tag)) tags.push(tag)
  }
  const walk = (node: EditorDocNode) => {
    if (node.type === FIELD_NODE && typeof node.attrs?.tag === 'string') {
      push(node.attrs.tag.trim())
    }
    if (node.type === CONDITIONAL_NODE) CONDITIONAL_TAGS.forEach(push)
    if (node.type === SIGNATURE_NODE && SIGNERS.includes(String(node.attrs?.signer))) {
      SIGNATURE_TAGS[node.attrs?.signer as SignatureSigner].forEach(push)
    }
    node.content?.forEach(walk)
  }
  walk(doc)
  return tags
}

function escapeXml(text: string): string {
  return text
    // Caracteres de controle (exceto \n e \t) são inválidos em XML.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

interface RunFormat {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  fontFamily?: string
  /** Tamanho em meio-pontos (w:sz), já com clamp aplicado. */
  sizeHalfPoints?: number
}

function runXml(text: string, format: RunFormat): string {
  // Ordem do schema CT_RPr: rFonts, b, i, u, sz, szCs.
  const font = format.fontFamily ? escapeXml(format.fontFamily) : null
  const props = [
    font ? `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>` : '',
    format.bold ? '<w:b/>' : '',
    format.italic ? '<w:i/>' : '',
    format.underline ? '<w:u w:val="single"/>' : '',
    format.sizeHalfPoints
      ? `<w:sz w:val="${format.sizeHalfPoints}"/><w:szCs w:val="${format.sizeHalfPoints}"/>`
      : '',
  ].join('')
  const rPr = props ? `<w:rPr>${props}</w:rPr>` : ''
  const parts = text.split('\n')
  const body = parts
    .map((part, index) => `${index > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${escapeXml(part)}</w:t>`)
    .join('')
  return `<w:r>${rPr}${body}</w:r>`
}

/** Fonte/tamanho de um conjunto de attrs (já validados), com clamp no tamanho. */
function fontFormat(attrs: Record<string, unknown> | undefined): Partial<RunFormat> {
  if (!attrs) return {}
  const fontFamily = present(attrs.fontFamily)
    ? (normalizeEditorFontFamily(attrs.fontFamily) ?? undefined)
    : undefined
  const sizeHalfPoints =
    typeof attrs.fontSizePt === 'number' && Number.isFinite(attrs.fontSizePt)
      ? Math.round(clampEditorFontSizePt(attrs.fontSizePt) * 2)
      : undefined
  return { fontFamily, sizeHalfPoints }
}

interface InlineOptions {
  forceBold?: boolean
  /** Tamanho padrão (meio-pontos) quando o trecho não define o seu. */
  defaultSizeHalfPoints?: number
}

function inlineXml(node: EditorDocNode, options: InlineOptions = {}): string {
  let out = ''
  for (const child of node.content ?? []) {
    const marks = child.marks ?? []
    const markTypes = new Set(marks.map((mark) => mark.type))
    const textStyle = marks.find((mark) => mark.type === 'textStyle')
    if (child.type === 'text') {
      const font = fontFormat(textStyle?.attrs)
      out += runXml(child.text ?? '', {
        bold: options.forceBold || markTypes.has('bold'),
        italic: markTypes.has('italic'),
        underline: markTypes.has('underline'),
        fontFamily: font.fontFamily,
        sizeHalfPoints: font.sizeHalfPoints ?? options.defaultSizeHalfPoints,
      })
    } else if (child.type === FIELD_NODE) {
      const tag = String(child.attrs?.tag ?? '').trim()
      // attrs do campo vencem marks; a etiqueta sai com a mesma fonte/
      // tamanho/formatação do trecho, para o valor gerado herdar o visual.
      const font = { ...fontFormat(textStyle?.attrs), ...fontFormat(child.attrs) }
      out += runXml(`[[${tag}]]`, {
        bold: options.forceBold || child.attrs?.bold === true || markTypes.has('bold'),
        italic: child.attrs?.italic === true || markTypes.has('italic'),
        underline: child.attrs?.underline === true || markTypes.has('underline'),
        fontFamily: font.fontFamily,
        sizeHalfPoints: font.sizeHalfPoints ?? options.defaultSizeHalfPoints,
      })
    } else if (child.type === 'hardBreak') {
      out += '<w:r><w:br/></w:r>'
    } else if (child.type === PAGE_BREAK_NODE) {
      out += '<w:r><w:br w:type="page"/></w:r>'
    }
  }
  return out
}

interface PresetDefaults {
  align?: string
  bold?: boolean
  line?: number
  beforeTwips?: number
  afterTwips?: number
  firstLineIndent?: boolean
  leftIndentTwips?: number
  keepNext?: boolean
  defaultSizeHalfPoints?: number
}

/**
 * Preset é padrão, não camisa de força: attr explícito do parágrafo
 * (alinhamento, espaçamento, recuo) e fonte/tamanho do trecho vencem.
 */
const PRESET_DEFAULTS: Record<EditorStylePreset, PresetDefaults> = {
  titulo: {
    align: 'center',
    bold: true,
    line: 240,
    beforeTwips: 240,
    afterTwips: 240,
    keepNext: true,
    defaultSizeHalfPoints: 28, // 14pt
  },
  clausula: {
    align: 'left',
    bold: true,
    line: 240,
    beforeTwips: 240,
    afterTwips: 120,
    keepNext: true,
  },
  paragrafo: { align: 'justify', line: 360, firstLineIndent: true },
  citacao: { align: 'justify', line: 240, leftIndentTwips: CITATION_LEFT_INDENT_TWIPS },
}

interface ParagraphOptions {
  listKind?: 'bullet' | 'ordered'
  inTable?: boolean
  headerCell?: boolean
}

function paragraphXml(node: EditorDocNode, options: ParagraphOptions = {}): string {
  const attrs = node.attrs ?? {}
  const preset = present(attrs.stylePreset)
    ? PRESET_DEFAULTS[attrs.stylePreset as EditorStylePreset]
    : undefined
  const isHeading = node.type === 'heading'
  const levelRaw = typeof attrs.level === 'number' && Number.isFinite(attrs.level) ? attrs.level : 1
  const level = isHeading ? Math.min(3, Math.max(1, Math.round(levelRaw))) : 0

  const alignRaw =
    typeof attrs.textAlign === 'string' ? attrs.textAlign : (preset?.align ?? null)
  const alignValue =
    alignRaw === 'center' || alignRaw === 'right' || alignRaw === 'justify' || alignRaw === 'left'
      ? alignRaw
      : isHeading && level === 1
        ? 'center'
        : null
  const align = alignValue
    ? `<w:jc w:val="${alignValue === 'justify' ? 'both' : alignValue}"/>`
    : ''

  // Espaçamento: explícito (pt -> twips) > preset > padrão histórico
  // (depois 160, linha 360; dentro de tabela, mais enxuto: 40/240).
  const line =
    typeof attrs.lineSpacing === 'number'
      ? Math.round(attrs.lineSpacing * 240)
      : (preset?.line ?? (options.inTable ? 240 : 360))
  const beforeTwips =
    typeof attrs.spaceBeforePt === 'number'
      ? Math.round(attrs.spaceBeforePt * 20)
      : preset?.beforeTwips
  const afterTwips =
    typeof attrs.spaceAfterPt === 'number'
      ? Math.round(attrs.spaceAfterPt * 20)
      : (preset?.afterTwips ?? (options.inTable ? 40 : 160))
  const spacing =
    `<w:spacing${beforeTwips !== undefined ? ` w:before="${beforeTwips}"` : ''}` +
    ` w:after="${afterTwips}" w:line="${line}" w:lineRule="auto"/>`

  const firstLine =
    typeof attrs.firstLineIndent === 'boolean'
      ? attrs.firstLineIndent
      : (preset?.firstLineIndent ?? false)
  const leftIndent = Math.max(
    options.listKind ? 720 : 0,
    preset?.leftIndentTwips ?? 0
  )
  const indAttrs = [
    leftIndent > 0 ? `w:left="${leftIndent}"` : '',
    options.listKind ? 'w:hanging="360"' : '',
    firstLine ? `w:firstLine="${FIRST_LINE_INDENT_TWIPS}"` : '',
  ]
    .filter(Boolean)
    .join(' ')
  const indent = indAttrs ? `<w:ind ${indAttrs}/>` : ''

  // Ordem do schema CT_PPr: pStyle, keepNext, spacing, ind, jc.
  const pPr =
    `<w:pPr>${isHeading ? `<w:pStyle w:val="Heading${level}"/>` : ''}` +
    `${preset?.keepNext ? '<w:keepNext/>' : ''}${spacing}${indent}${align}</w:pPr>`
  // Lista sem numbering.xml: marcador literal, simples e previsível no Word.
  const marker = options.listKind === 'bullet' ? '•  ' : ''
  const markerRun = marker ? runXml(marker, {}) : ''
  const inline = inlineXml(node, {
    forceBold: options.headerCell || preset?.bold,
    defaultSizeHalfPoints: preset?.defaultSizeHalfPoints,
  })
  return `<w:p>${pPr}${markerRun}${inline}</w:p>`
}

function conditionalParagraphsXml(): string {
  // Expansão server-side do bloco "se menor" com etiquetas reais do motor.
  // Maior de idade: frase/qualificação/nome vazios (sobra a linha de
  // assinatura em branco, como nos modelos-semente). Menor: representado
  // (<16) ou assistido (16–18) conforme o cadastro — quem decide é o motor.
  const justify = '<w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr>'
  return [
    `<w:p>${justify}${runXml('[[representacao.frase]]', {})}</w:p>`,
    `<w:p>${justify}${runXml('[[responsavel.qualificacao]]', {})}</w:p>`,
    `<w:p><w:pPr><w:spacing w:before="480" w:after="40"/></w:pPr>${runXml('_________________________________________', {})}</w:p>`,
    `<w:p>${runXml('[[responsavel.nome]]', {})}</w:p>`,
  ].join('')
}

function signatureXml(node: EditorDocNode): string {
  const signer = node.attrs?.signer as SignatureSigner
  const base = fontFormat(node.attrs)
  const nameTag =
    signer === 'cliente'
      ? 'clients.name'
      : signer === 'advogado'
        ? 'lawyer.name'
        : 'responsavel.nome'
  const documentRuns =
    signer === 'cliente'
      ? runXml('CPF/CNPJ: ', base) + runXml('[[clients.document]]', base)
      : signer === 'advogado'
        ? runXml('OAB ', base) +
          runXml('[[lawyer.oab]]', base) +
          runXml('/', base) +
          runXml('[[lawyer.ufOab]]', base)
        : runXml('CPF: ', base) + runXml('[[responsavel.cpf]]', base)
  // Espaço para assinar, linha, nome (negrito) e documento — com etiquetas
  // reais, para a geração preencher e o checklist cobrar o cadastro.
  return [
    `<w:p><w:pPr><w:spacing w:before="720" w:after="40" w:line="240" w:lineRule="auto"/></w:pPr>${runXml('_________________________________________', base)}</w:p>`,
    `<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>${runXml(`[[${nameTag}]]`, { ...base, bold: true })}</w:p>`,
    `<w:p><w:pPr><w:spacing w:after="160" w:line="240" w:lineRule="auto"/></w:pPr>${documentRuns}</w:p>`,
  ].join('')
}

interface ResolvedPage {
  marginTopTwips: number
  marginRightTwips: number
  marginBottomTwips: number
  marginLeftTwips: number
  headerText: string
  footerText: string
  showPageNumber: boolean
}

function resolvePage(doc: EditorDocNode): ResolvedPage {
  const page = (isRecord(doc.attrs?.page) ? doc.attrs.page : {}) as EditorPageAttrs
  const margin = (value: unknown) =>
    Math.round((typeof value === 'number' ? value : DEFAULT_MARGIN_CM) * TWIPS_PER_CM)
  return {
    marginTopTwips: margin(page.marginTopCm),
    marginRightTwips: margin(page.marginRightCm),
    marginBottomTwips: margin(page.marginBottomCm),
    marginLeftTwips: margin(page.marginLeftCm),
    headerText: typeof page.headerText === 'string' ? page.headerText : '',
    footerText: typeof page.footerText === 'string' ? page.footerText : '',
    showPageNumber: page.showPageNumber === true,
  }
}

function tableXml(node: EditorDocNode, page: ResolvedPage): string {
  const rows = node.content ?? []
  const cols = Math.max(1, ...rows.map((row) => (row.content ?? []).length))
  const usableTwips = A4_WIDTH_TWIPS - page.marginLeftTwips - page.marginRightTwips
  const colTwips = Math.max(1, Math.floor(usableTwips / cols))
  const border = (edge: string) =>
    `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="B0B7C3"/>`
  const tblPr =
    `<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>` +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('') +
    `</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>`
  const grid = `<w:tblGrid>${`<w:gridCol w:w="${colTwips}"/>`.repeat(cols)}</w:tblGrid>`

  const rowsXml = rows
    .map((row, rowIndex) => {
      const cells = row.content ?? []
      const isHeaderRow =
        rowIndex === 0 &&
        cells.some((cell) => cell.type === 'tableHeader' || cell.attrs?.header === true)
      const cellsXml = cells
        .map((cell) => {
          const header = cell.type === 'tableHeader' || cell.attrs?.header === true
          const tcPr =
            `<w:tcPr><w:tcW w:w="${colTwips}" w:type="dxa"/>` +
            `${header ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F4F7"/>' : ''}` +
            `<w:vAlign w:val="center"/></w:tcPr>`
          const paragraphs = (cell.content ?? []).map((child) =>
            paragraphXml(child, { inTable: true, headerCell: header })
          )
          const body =
            paragraphs.join('') ||
            '<w:p><w:pPr><w:spacing w:after="40" w:line="240" w:lineRule="auto"/></w:pPr></w:p>'
          return `<w:tc>${tcPr}${body}</w:tc>`
        })
        .join('')
      const trPr = isHeaderRow ? '<w:trPr><w:tblHeader/></w:trPr>' : ''
      return `<w:tr>${trPr}${cellsXml}</w:tr>`
    })
    .join('')

  // Parágrafo enxuto depois da tabela: o Word exige um <w:p> após <w:tbl>
  // (principalmente quando a tabela é o último bloco, antes do sectPr).
  const after =
    '<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:p>'
  return `<w:tbl>${tblPr}${grid}${rowsXml}</w:tbl>${after}`
}

interface BlocksContext {
  page: ResolvedPage
  listKind?: 'bullet' | 'ordered'
}

function blocksXml(node: EditorDocNode, context: BlocksContext): string {
  let out = ''
  let orderedIndex = 0
  for (const child of node.content ?? []) {
    if (child.type === 'paragraph' || child.type === 'heading') {
      if (context.listKind === 'ordered') {
        orderedIndex += 1
        const xml = paragraphXml(child, { listKind: context.listKind })
        out += xml.replace('</w:pPr>', `</w:pPr>${runXml(`${orderedIndex}.  `, {})}`)
      } else {
        out += paragraphXml(child, { listKind: context.listKind })
      }
    } else if (child.type === CONDITIONAL_NODE) {
      out += conditionalParagraphsXml()
    } else if (child.type === SIGNATURE_NODE) {
      out += signatureXml(child)
    } else if (child.type === PAGE_BREAK_NODE) {
      out += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
    } else if (child.type === TABLE_NODE) {
      out += tableXml(child, context.page)
    } else if (child.type === 'bulletList') {
      out += blocksXml(child, { ...context, listKind: 'bullet' })
    } else if (child.type === 'orderedList') {
      out += blocksXml(child, { ...context, listKind: 'ordered' })
    } else if (child.type === 'listItem' || child.type === 'blockquote') {
      out += blocksXml(child, context)
    } else if (child.type === 'horizontalRule') {
      out += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="B0B7C3"/></w:pBdr></w:pPr></w:p>'
    }
    // Nós desconhecidos são ignorados (não inventam conteúdo no documento).
  }
  return out
}

const HEADER_FOOTER_FORMAT: RunFormat = { sizeHalfPoints: 20 } // 10pt

/** Campo PAGE de verdade (o Word numera; não é texto fixo). */
function pageNumberFieldXml(): string {
  const rPr = '<w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>'
  return (
    `<w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r>${rPr}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>` +
    `<w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r>` +
    `<w:r>${rPr}<w:t>1</w:t></w:r>` +
    `<w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`
  )
}

function headerXml(headerText: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${runXml(headerText, HEADER_FOOTER_FORMAT)}</w:p></w:hdr>`
  )
}

function footerXml(footerText: string, showPageNumber: boolean): string {
  const text = footerText.trim() ? runXml(footerText, HEADER_FOOTER_FORMAT) : ''
  const separator =
    text && showPageNumber ? runXml(' · ', HEADER_FOOTER_FORMAT) : ''
  const number = showPageNumber ? pageNumberFieldXml() : ''
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${text}${separator}${number}</w:p></w:ftr>`
  )
}

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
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
  const page = resolvePage(doc)
  const body = blocksXml(doc, { page }) || '<w:p/>'

  const hasHeader = page.headerText.trim().length > 0
  const hasFooter = page.footerText.trim().length > 0 || page.showPageNumber

  // rId1 = styles (como antes); cabeçalho/rodapé entram na sequência.
  const headerRelId = hasHeader ? 'rId2' : null
  const footerRelId = hasFooter ? (hasHeader ? 'rId3' : 'rId2') : null

  // Ordem do schema CT_SectPr: header/footerReference, pgSz, pgMar.
  const sectPr =
    `<w:sectPr>` +
    (headerRelId ? `<w:headerReference w:type="default" r:id="${headerRelId}"/>` : '') +
    (footerRelId ? `<w:footerReference w:type="default" r:id="${footerRelId}"/>` : '') +
    `<w:pgSz w:w="${A4_WIDTH_TWIPS}" w:h="${A4_HEIGHT_TWIPS}" w:orient="portrait"/>` +
    `<w:pgMar w:top="${page.marginTopTwips}" w:right="${page.marginRightTwips}" ` +
    `w:bottom="${page.marginBottomTwips}" w:left="${page.marginLeftTwips}" ` +
    `w:header="${HEADER_FOOTER_DISTANCE_TWIPS}" w:footer="${HEADER_FOOTER_DISTANCE_TWIPS}" w:gutter="0"/>` +
    `</w:sectPr>`

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}${sectPr}</w:body></w:document>`

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${
    hasHeader
      ? '\n  <Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'
      : ''
  }${
    hasFooter
      ? '\n  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
      : ''
  }
</Types>`

  const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${
    headerRelId
      ? `\n  <Relationship Id="${headerRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>`
      : ''
  }${
    footerRelId
      ? `\n  <Relationship Id="${footerRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>`
      : ''
  }
</Relationships>`

  const zip = new PizZip()
  zip.file('[Content_Types].xml', contentTypes)
  zip.file('_rels/.rels', ROOT_RELS)
  zip.file('word/_rels/document.xml.rels', documentRels)
  zip.file('word/styles.xml', STYLES)
  if (hasHeader) zip.file('word/header1.xml', headerXml(page.headerText))
  if (hasFooter) zip.file('word/footer1.xml', footerXml(page.footerText, page.showPageNumber))
  zip.file('word/document.xml', document)

  return {
    buffer: zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer,
    tags: editorDocTags(doc),
  }
}
