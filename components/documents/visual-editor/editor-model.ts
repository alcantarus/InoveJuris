// Modelo puro do Editor Visual de modelos: vínculos, cenários de exemplo,
// bloco condicional de representação, prévia e checklist de publicação.
// Sem React/Tiptap — testável isoladamente.

import { EDITOR_FIELD_BY_KEY, fieldLabel } from './field-catalog'

/** Como uma etiqueta do modelo é preenchida na geração. */
export type FieldBinding =
  | { kind: 'catalog'; sourceKey: string }
  | { kind: 'fixed'; text: string }
  | { kind: 'manual'; label: string }
  | { kind: 'unbound' }

export type Bindings = Record<string, FieldBinding>

/** Nó do documento do editor (subconjunto do JSON do Tiptap). */
export interface EditorNode {
  type: string
  attrs?: Record<string, unknown>
  content?: EditorNode[]
  text?: string
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
}

export const FIELD_NODE = 'variableField'
export const CONDITIONAL_NODE = 'representationBlock'
export const PAGE_BREAK_NODE = 'pageBreak'
export const SIGNATURE_NODE = 'signatureBlock'
export const TABLE_NODE = 'table'

// ---------------------------------------------------------------------------
// Página (A4 fixo), fontes e estilos de parágrafo
//
// Contrato do editor_content (a geração do DOCX lê exatamente isto):
// - doc.attrs.page = PageSettings
// - mark 'textStyle' em texto: attrs { fontFamily?, fontSizePt? }
// - variableField attrs: bold/italic/underline + fontFamily/fontSizePt
// - paragraph/heading attrs: textAlign, lineSpacing (1|1.5|2),
//   spaceBeforePt, spaceAfterPt, firstLineIndent (boolean),
//   stylePreset ('titulo'|'clausula'|'paragrafo'|'citacao'|null)
// - pageBreak e signatureBlock (attrs.signer) são átomos de bloco;
//   table > tableRow > tableCell (attrs.header boolean, conteúdo paragraph+)
// ---------------------------------------------------------------------------

export const FONT_FAMILIES = [
  'Times New Roman',
  'Arial',
  'Calibri',
  'Garamond',
  'Cambria',
  'Georgia',
  'Verdana',
  'Courier New',
] as const

export const FONT_SIZES_PT = [10, 11, 12, 13, 14, 15, 16, 17, 18] as const

export interface PageSettings {
  marginTopCm: number
  marginRightCm: number
  marginBottomCm: number
  marginLeftCm: number
  headerText: string
  footerText: string
  showPageNumber: boolean
}

/** Padrão = margens "Normal" do Word (2,54 cm), sem cabeçalho/rodapé/número. */
export const DEFAULT_PAGE_SETTINGS: PageSettings = {
  marginTopCm: 2.54,
  marginRightCm: 2.54,
  marginBottomCm: 2.54,
  marginLeftCm: 2.54,
  headerText: '',
  footerText: '',
  showPageNumber: false,
}

export type MarginPreset = 'estreita' | 'normal' | 'larga'

/** Presets de margem do Word: estreita 1,27 cm; normal 2,54 cm; larga 2,54/5,08 cm. */
export const MARGIN_PRESETS: Record<
  MarginPreset,
  { label: string; margins: Pick<PageSettings, 'marginTopCm' | 'marginRightCm' | 'marginBottomCm' | 'marginLeftCm'> }
> = {
  estreita: {
    label: 'Estreita',
    margins: { marginTopCm: 1.27, marginRightCm: 1.27, marginBottomCm: 1.27, marginLeftCm: 1.27 },
  },
  normal: {
    label: 'Normal',
    margins: { marginTopCm: 2.54, marginRightCm: 2.54, marginBottomCm: 2.54, marginLeftCm: 2.54 },
  },
  larga: {
    label: 'Larga',
    margins: { marginTopCm: 2.54, marginRightCm: 5.08, marginBottomCm: 2.54, marginLeftCm: 5.08 },
  },
}

function clampMargin(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(6, Math.max(0.5, Math.round(parsed * 100) / 100))
}

/** Normaliza doc.attrs.page vindo de rascunho/servidor (pode faltar ou vir parcial). */
export function normalizePageSettings(input: unknown): PageSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  return {
    marginTopCm: clampMargin(raw.marginTopCm, DEFAULT_PAGE_SETTINGS.marginTopCm),
    marginRightCm: clampMargin(raw.marginRightCm, DEFAULT_PAGE_SETTINGS.marginRightCm),
    marginBottomCm: clampMargin(raw.marginBottomCm, DEFAULT_PAGE_SETTINGS.marginBottomCm),
    marginLeftCm: clampMargin(raw.marginLeftCm, DEFAULT_PAGE_SETTINGS.marginLeftCm),
    headerText: typeof raw.headerText === 'string' ? raw.headerText : '',
    footerText: typeof raw.footerText === 'string' ? raw.footerText : '',
    showPageNumber: raw.showPageNumber === true,
  }
}

export function pageSettingsFromDoc(doc: EditorNode): PageSettings {
  return normalizePageSettings(doc.attrs?.page)
}

/** Devolve cópia do documento com attrs.page normalizado (vai no rascunho local). */
export function withPageSettings(doc: EditorNode, page?: PageSettings): EditorNode {
  return { ...doc, attrs: { ...(doc.attrs ?? {}), page: normalizePageSettings(page ?? doc.attrs?.page) } }
}

/** Preset de margem que bate com os valores atuais, ou null (personalizada). */
export function marginPresetFor(page: PageSettings): MarginPreset | null {
  for (const key of Object.keys(MARGIN_PRESETS) as MarginPreset[]) {
    const margins = MARGIN_PRESETS[key].margins
    if (
      Math.abs(page.marginTopCm - margins.marginTopCm) < 0.01 &&
      Math.abs(page.marginRightCm - margins.marginRightCm) < 0.01 &&
      Math.abs(page.marginBottomCm - margins.marginBottomCm) < 0.01 &&
      Math.abs(page.marginLeftCm - margins.marginLeftCm) < 0.01
    ) {
      return key
    }
  }
  return null
}

export type StylePreset = 'titulo' | 'clausula' | 'paragrafo' | 'citacao'

export interface StylePresetDef {
  label: string
  description: string
  nodeType: 'heading' | 'paragraph'
  paragraph: {
    textAlign: 'left' | 'center' | 'right' | 'justify'
    lineSpacing: 1 | 1.5 | 2
    spaceBeforePt: number
    spaceAfterPt: number
    firstLineIndent: boolean
    stylePreset: StylePreset
  }
  /** Aplicado ao texto e às etiquetas do parágrafo (sublinhado é preservado). */
  inline: { bold: boolean; italic: boolean; fontSizePt: number }
  /** Recuo esquerdo derivado do preset (citação), em cm — não é attr gravado. */
  indentLeftCm: number
}

/**
 * Estilos de um clique (decisão registrada):
 * - Título: título (heading 1) centralizado, negrito, 14 pt, espaço 12/12.
 * - Cláusula: parágrafo à esquerda, negrito, 12 pt, 1,5, espaço antes 12
 *   (separa a cláusula anterior) e depois 6, sem recuo de primeira linha.
 * - Parágrafo comum: justificado, 1,5, recuo de primeira linha, 12 pt,
 *   sem negrito/itálico (reseta o destaque do trecho), espaço depois 6.
 * - Citação/recuo: justificado, simples, itálico, 11 pt, recuo esquerdo de
 *   4 cm (padrão ABNT, igual ao DOCX) (derivado do stylePreset), espaço 6/6, sem recuo de primeira linha.
 */
export const STYLE_PRESETS: Record<StylePreset, StylePresetDef> = {
  titulo: {
    label: 'Título',
    description: 'Centralizado, negrito, maior (14 pt)',
    nodeType: 'heading',
    paragraph: {
      textAlign: 'center',
      lineSpacing: 1,
      spaceBeforePt: 12,
      spaceAfterPt: 12,
      firstLineIndent: false,
      stylePreset: 'titulo',
    },
    inline: { bold: true, italic: false, fontSizePt: 14 },
    indentLeftCm: 0,
  },
  clausula: {
    label: 'Cláusula',
    description: 'Negrito, 12 pt, espaço antes para separar',
    nodeType: 'paragraph',
    paragraph: {
      textAlign: 'left',
      lineSpacing: 1.5,
      spaceBeforePt: 12,
      spaceAfterPt: 6,
      firstLineIndent: false,
      stylePreset: 'clausula',
    },
    inline: { bold: true, italic: false, fontSizePt: 12 },
    indentLeftCm: 0,
  },
  paragrafo: {
    label: 'Parágrafo comum',
    description: 'Justificado, 1,5, recuo de primeira linha, 12 pt',
    nodeType: 'paragraph',
    paragraph: {
      textAlign: 'justify',
      lineSpacing: 1.5,
      spaceBeforePt: 0,
      spaceAfterPt: 6,
      firstLineIndent: true,
      stylePreset: 'paragrafo',
    },
    inline: { bold: false, italic: false, fontSizePt: 12 },
    indentLeftCm: 0,
  },
  citacao: {
    label: 'Citação/recuo',
    description: 'Recuo à esquerda, itálico, menor (11 pt)',
    nodeType: 'paragraph',
    paragraph: {
      textAlign: 'justify',
      lineSpacing: 1,
      spaceBeforePt: 6,
      spaceAfterPt: 6,
      firstLineIndent: false,
      stylePreset: 'citacao',
    },
    inline: { bold: false, italic: true, fontSizePt: 11 },
    indentLeftCm: 4,
  },
}

export type Signer = 'cliente' | 'advogado' | 'responsavel'

export const SIGNER_LABELS: Record<Signer, string> = {
  cliente: 'Cliente',
  advogado: 'Advogado(a)',
  responsavel: 'Responsável',
}

/** Etiquetas reais que cada bloco de assinatura usa na geração. */
export const SIGNATURE_FIELD_TAGS: Record<Signer, string[]> = {
  cliente: ['clients.name', 'clients.document'],
  advogado: ['lawyer.name', 'lawyer.oab', 'lawyer.ufOab'],
  responsavel: ['responsavel.nome', 'responsavel.cpf'],
}

export function createPageBreakNode(): EditorNode {
  return { type: PAGE_BREAK_NODE }
}

export function createSignatureBlockNode(signer: Signer): EditorNode {
  return { type: SIGNATURE_NODE, attrs: { signer } }
}

/** Tabela simples editável: primeira linha é cabeçalho quando header=true. */
export function createTableNode(rows = 3, cols = 3, header = true): EditorNode {
  const cell = (isHeader: boolean, text: string): EditorNode => ({
    type: 'tableCell',
    attrs: { header: isHeader },
    content: [
      {
        type: 'paragraph',
        attrs: { textAlign: null, lineSpacing: 1, spaceBeforePt: 0, spaceAfterPt: 0, firstLineIndent: false, stylePreset: null },
        content: text ? [{ type: 'text', text }] : undefined,
      },
    ],
  })
  return {
    type: TABLE_NODE,
    content: Array.from({ length: Math.max(1, rows) }, (_, rowIndex) => ({
      type: 'tableRow',
      content: Array.from({ length: Math.max(1, cols) }, (_, colIndex) =>
        cell(header && rowIndex === 0, header && rowIndex === 0 ? `Coluna ${colIndex + 1}` : '')
      ),
    })),
  }
}

/** Quem assina nos blocos de assinatura do documento, sem repetir. */
export function collectSigners(doc: EditorNode): Signer[] {
  const signers: Signer[] = []
  const walk = (node: EditorNode) => {
    if (node.type === SIGNATURE_NODE) {
      const signer = node.attrs?.signer
      if ((signer === 'cliente' || signer === 'advogado' || signer === 'responsavel') && !signers.includes(signer)) {
        signers.push(signer)
      }
    }
    node.content?.forEach(walk)
  }
  walk(doc)
  return signers
}

/** Etiquetas (tags) presentes no documento, na ordem, sem repetir. */
export function collectTags(doc: EditorNode): string[] {
  const tags: string[] = []
  const walk = (node: EditorNode) => {
    if (node.type === FIELD_NODE && typeof node.attrs?.tag === 'string') {
      if (!tags.includes(node.attrs.tag)) tags.push(node.attrs.tag)
    }
    node.content?.forEach(walk)
  }
  walk(doc)
  return tags
}

/** Quantas vezes cada etiqueta aparece no documento. */
export function countTagOccurrences(doc: EditorNode): Record<string, number> {
  const counts: Record<string, number> = {}
  const walk = (node: EditorNode) => {
    if (node.type === FIELD_NODE && typeof node.attrs?.tag === 'string') {
      counts[node.attrs.tag] = (counts[node.attrs.tag] ?? 0) + 1
    }
    node.content?.forEach(walk)
  }
  walk(doc)
  return counts
}

export function hasConditionalBlock(doc: EditorNode): boolean {
  let found = false
  const walk = (node: EditorNode) => {
    if (node.type === CONDITIONAL_NODE) found = true
    node.content?.forEach(walk)
  }
  walk(doc)
  return found
}

/**
 * Vínculo inicial de uma etiqueta vinda do Word: se ela já é o nome oficial
 * de um campo, vincula sozinha; senão fica pendente para sugestão/busca.
 */
export function initialBinding(tag: string): FieldBinding {
  return EDITOR_FIELD_BY_KEY.has(tag)
    ? { kind: 'catalog', sourceKey: tag }
    : { kind: 'unbound' }
}

export function initialBindings(tags: string[]): Bindings {
  const bindings: Bindings = {}
  for (const tag of tags) bindings[tag] = initialBinding(tag)
  return bindings
}

/** Rótulo amigável da etiqueta para a tela (nunca só o nome técnico). */
export function tagDisplayLabel(tag: string, binding: FieldBinding | undefined): string {
  if (!binding || binding.kind === 'unbound') return tag
  if (binding.kind === 'catalog') return fieldLabel(binding.sourceKey)
  if (binding.kind === 'fixed') return binding.text || 'Texto fixo'
  return binding.label || 'Perguntar ao gerar'
}

// ---------------------------------------------------------------------------
// Cenários de exemplo (cliente fictício) e bloco condicional de menor
// ---------------------------------------------------------------------------

export type ExampleScenario = 'maior' | 'impubere-mae' | 'pubere-pai' | 'impubere-pai' | 'pubere-mae'

export const SCENARIO_LABELS: Record<ExampleScenario, string> = {
  maior: 'Cliente maior de idade',
  'impubere-mae': 'Menor de 9 anos, representado pela mãe',
  'impubere-pai': 'Menor de 9 anos, representado pelo pai',
  'pubere-pai': 'Menor de 17 anos, assistido pelo pai',
  'pubere-mae': 'Menor de 17 anos, assistido pela mãe',
}

interface ScenarioData {
  clientName: string
  clientDocument: string
  birthDate: string
  isMinor: string
  guardianName: string | null
  guardianRelation: 'mãe' | 'pai' | null
  guardianDocument: string | null
  representationType: 'representacao' | 'assistencia' | 'nenhuma'
  age: number | null
}

const SCENARIOS: Record<ExampleScenario, ScenarioData> = {
  maior: {
    clientName: 'Maria Exemplo da Silva',
    clientDocument: '123.456.789-09',
    birthDate: '10/03/1990',
    isMinor: 'Não',
    guardianName: null,
    guardianRelation: null,
    guardianDocument: null,
    representationType: 'nenhuma',
    age: 36,
  },
  'impubere-mae': {
    clientName: 'Pedro Exemplo da Silva',
    clientDocument: '111.222.333-44',
    birthDate: '05/06/2017',
    isMinor: 'Sim',
    guardianName: 'Ana Exemplo da Silva',
    guardianRelation: 'mãe',
    guardianDocument: '987.654.321-00',
    representationType: 'representacao',
    age: 9,
  },
  'impubere-pai': {
    clientName: 'Pedro Exemplo da Silva',
    clientDocument: '111.222.333-44',
    birthDate: '05/06/2017',
    isMinor: 'Sim',
    guardianName: 'Carlos Exemplo da Silva',
    guardianRelation: 'pai',
    guardianDocument: '555.666.777-88',
    representationType: 'representacao',
    age: 9,
  },
  'pubere-pai': {
    clientName: 'Lucas Exemplo de Souza',
    clientDocument: '222.333.444-55',
    birthDate: '20/09/2009',
    isMinor: 'Sim',
    guardianName: 'Carlos Exemplo de Souza',
    guardianRelation: 'pai',
    guardianDocument: '555.666.777-88',
    representationType: 'assistencia',
    age: 17,
  },
  'pubere-mae': {
    clientName: 'Lucas Exemplo de Souza',
    clientDocument: '222.333.444-55',
    birthDate: '20/09/2009',
    isMinor: 'Sim',
    guardianName: 'Ana Exemplo de Souza',
    guardianRelation: 'mãe',
    guardianDocument: '987.654.321-00',
    representationType: 'assistencia',
    age: 17,
  },
}

function guardianQualification(data: ScenarioData): string {
  if (!data.guardianName) return ''
  const civil = data.guardianRelation === 'mãe' ? 'casada, enfermeira' : 'casado, comerciante'
  return `${data.guardianName}, brasileiro(a), ${civil}, portador(a) do CPF nº ${data.guardianDocument}, residente e domiciliado(a) em Rua das Flores, 123, Centro, São Paulo/SP, CEP 01001-000`
}

function representationPhrase(data: ScenarioData): string {
  if (!data.guardianName || data.representationType === 'nenhuma') return ''
  const verb = data.representationType === 'assistencia' ? 'assistido' : 'representado'
  const possessive = data.guardianRelation === 'mãe' ? 'sua mãe' : 'seu pai'
  return `, neste ato ${verb} por ${possessive}, ${data.guardianName}, portador(a) do CPF nº ${data.guardianDocument}`
}

/**
 * Valores de exemplo de todos os campos para o cenário escolhido.
 * É o que a prévia "Como fica" mostra no lugar de cada etiqueta.
 */
export function exampleContext(scenario: ExampleScenario): Record<string, string> {
  const data = SCENARIOS[scenario]
  const context: Record<string, string> = {}
  for (const field of EDITOR_FIELD_BY_KEY.values()) context[field.sourceKey] = field.example

  context['clients.name'] = data.clientName
  context['clients.document'] = data.clientDocument
  context['clients.birthDate'] = data.birthDate
  context['clients.isMinor'] = data.isMinor
  context['responsavel.nome'] = data.guardianName ?? ''
  context['responsavel.cpf'] = data.guardianDocument ?? ''
  context['responsavel.qualificacao'] = guardianQualification(data)
  context['representacao.frase'] = representationPhrase(data)
  context['representacao.tipo'] = data.representationType
  context['menor.idade'] = data.age === null ? '' : String(data.age)
  context['menor.qualificacao'] =
    data.representationType === 'nenhuma'
      ? `${data.clientName}, brasileiro(a), portador(a) do CPF nº ${data.clientDocument}`
      : `${data.clientName}, menor, CPF nº ${data.clientDocument}`
  return context
}

/**
 * Texto do bloco condicional "se menor" na prévia do cenário.
 * Maior de idade: o trecho some (retorna null). Impúbere (<16): representado
 * e só o responsável assina. Púbere (16–18): assistido e os dois assinam.
 */
export function conditionalPreviewText(scenario: ExampleScenario): string[] | null {
  const data = SCENARIOS[scenario]
  if (data.representationType === 'nenhuma' || !data.guardianName) return null

  const possessive = data.guardianRelation === 'mãe' ? 'sua mãe' : 'seu pai'
  if (data.representationType === 'representacao') {
    return [
      `${data.clientName}, menor absolutamente incapaz, neste ato representado por ${possessive}, ${guardianQualification(data)}.`,
      `Assinatura: ${data.guardianName} (${data.guardianRelation} e representante legal)`,
    ]
  }
  return [
    `${data.clientName}, menor relativamente incapaz, neste ato assistido por ${possessive}, ${guardianQualification(data)}.`,
    `Assinaturas: ${data.clientName} (menor assistido) e ${data.guardianName} (${data.guardianRelation})`,
  ]
}

/** Descrição do bloco condicional na visão "Modelo". */
export const CONDITIONAL_MODEL_TEXT =
  'Se o cliente for menor: entra a qualificação e a assinatura do responsável (representado, se menor de 16; assistido, se de 16 a 18). Se for maior de idade, este trecho é omitido.'

// ---------------------------------------------------------------------------
// Prévia "Como fica"
// ---------------------------------------------------------------------------

export interface PreviewSegment {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  fontFamily?: string
  fontSizePt?: number
  /** 'missing' = [FALTA: ...]; 'manual' = perguntar ao gerar; 'field' = valor de exemplo. */
  kind: 'text' | 'field' | 'missing' | 'manual' | 'fixed'
}

export interface PreviewSignature {
  signer: Signer
  signerLabel: string
  /** Nome de exemplo (valor final do campo); [FALTA: ...] se o cenário não tem. */
  name: string
  /** CPF (cliente/responsável) ou OAB (advogado) de exemplo. */
  detail: string
  missing: boolean
}

export interface PreviewTableCell {
  header: boolean
  blocks: PreviewBlock[]
}

export interface PreviewBlock {
  kind: 'paragraph' | 'table' | 'signature' | 'pageBreak'
  align: 'left' | 'center' | 'right' | 'justify'
  heading: number | null
  listItem: boolean
  segments: PreviewSegment[]
  lineSpacing: number | null
  spaceBeforePt: number | null
  spaceAfterPt: number | null
  firstLineIndent: boolean
  stylePreset: StylePreset | null
  indentLeftCm: number
  table?: { rows: PreviewTableCell[][] }
  signature?: PreviewSignature
}

function paragraphPreviewAttrs(node: EditorNode): Pick<
  PreviewBlock,
  'align' | 'lineSpacing' | 'spaceBeforePt' | 'spaceAfterPt' | 'firstLineIndent' | 'stylePreset' | 'indentLeftCm'
> {
  const align = node.attrs?.textAlign as PreviewBlock['align']
  const presetRaw = node.attrs?.stylePreset
  const stylePreset =
    presetRaw === 'titulo' || presetRaw === 'clausula' || presetRaw === 'paragrafo' || presetRaw === 'citacao'
      ? presetRaw
      : null
  const numberOrNull = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null
  return {
    align: ['left', 'center', 'right', 'justify'].includes(align) ? align : 'left',
    lineSpacing: numberOrNull(node.attrs?.lineSpacing),
    spaceBeforePt: numberOrNull(node.attrs?.spaceBeforePt),
    spaceAfterPt: numberOrNull(node.attrs?.spaceAfterPt),
    firstLineIndent: node.attrs?.firstLineIndent === true,
    stylePreset,
    indentLeftCm: stylePreset ? STYLE_PRESETS[stylePreset].indentLeftCm : 0,
  }
}

function emptyPreviewBlock(kind: PreviewBlock['kind']): PreviewBlock {
  return {
    kind,
    align: 'left',
    heading: null,
    listItem: false,
    segments: [],
    lineSpacing: null,
    spaceBeforePt: null,
    spaceAfterPt: null,
    firstLineIndent: false,
    stylePreset: null,
    indentLeftCm: 0,
  }
}

/** Nome/documento de exemplo do bloco de assinatura, via campos do cenário. */
export function signaturePreview(signer: Signer, scenario: ExampleScenario): PreviewSignature {
  const context = exampleContext(scenario)
  if (signer === 'advogado') {
    const oab = context['lawyer.oab']
    const uf = context['lawyer.ufOab']
    return {
      signer,
      signerLabel: SIGNER_LABELS[signer],
      name: context['lawyer.name'] || '[FALTA: Nome do advogado]',
      detail: oab ? `OAB ${oab}${uf ? `/${uf}` : ''}` : '',
      missing: !context['lawyer.name'],
    }
  }
  if (signer === 'responsavel') {
    const name = context['responsavel.nome']
    return {
      signer,
      signerLabel: SIGNER_LABELS[signer],
      name: name || '[FALTA: Nome do responsável]',
      detail: context['responsavel.cpf'] ? `CPF ${context['responsavel.cpf']}` : '',
      missing: !name,
    }
  }
  const name = context['clients.name']
  return {
    signer,
    signerLabel: SIGNER_LABELS[signer],
    name: name || '[FALTA: Nome do cliente]',
    detail: context['clients.document'] ? `CPF ${context['clients.document']}` : '',
    missing: !name,
  }
}

interface SegmentFormat {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  fontFamily?: string
  fontSizePt?: number
}

function fieldSegment(
  tag: string,
  binding: FieldBinding | undefined,
  context: Record<string, string>,
  format: SegmentFormat
): PreviewSegment {
  if (!binding || binding.kind === 'unbound') {
    return { ...format, kind: 'missing', text: `[FALTA: ${tag}]` }
  }
  if (binding.kind === 'fixed') {
    return { ...format, kind: 'fixed', text: binding.text || '[texto fixo vazio]' }
  }
  if (binding.kind === 'manual') {
    return { ...format, kind: 'manual', text: `[perguntar ao gerar: ${binding.label || tag}]` }
  }
  const value = context[binding.sourceKey]
  if (value === undefined || value === '') {
    return { ...format, kind: 'missing', text: `[FALTA: ${fieldLabel(binding.sourceKey)}]` }
  }
  return { ...format, kind: 'field', text: value }
}

/** Converte o documento do editor em blocos da prévia com valores de exemplo. */
export function buildPreview(
  doc: EditorNode,
  bindings: Bindings,
  scenario: ExampleScenario
): PreviewBlock[] {
  const context = exampleContext(scenario)
  const blocks: PreviewBlock[] = []

  const textStyleOf = (child: EditorNode): { fontFamily?: string; fontSizePt?: number } => {
    const mark = (child.marks ?? []).find((m) => m.type === 'textStyle')
    return {
      fontFamily: typeof mark?.attrs?.fontFamily === 'string' ? mark.attrs.fontFamily : undefined,
      fontSizePt: typeof mark?.attrs?.fontSizePt === 'number' ? mark.attrs.fontSizePt : undefined,
    }
  }

  const inlineSegments = (node: EditorNode): PreviewSegment[] => {
    const segments: PreviewSegment[] = []
    for (const child of node.content ?? []) {
      if (child.type === 'text') {
        const marks = new Set((child.marks ?? []).map((m) => m.type))
        segments.push({
          kind: 'text',
          text: child.text ?? '',
          bold: marks.has('bold'),
          italic: marks.has('italic'),
          underline: marks.has('underline'),
          ...textStyleOf(child),
        })
      } else if (child.type === FIELD_NODE) {
        const tag = String(child.attrs?.tag ?? '')
        const marks = new Set((child.marks ?? []).map((m) => m.type))
        const fromMark = textStyleOf(child)
        segments.push(
          fieldSegment(tag, bindings[tag], context, {
            bold: child.attrs?.bold === true || marks.has('bold'),
            italic: child.attrs?.italic === true || marks.has('italic'),
            underline: child.attrs?.underline === true || marks.has('underline'),
            fontFamily:
              typeof child.attrs?.fontFamily === 'string' ? child.attrs.fontFamily : fromMark.fontFamily,
            fontSizePt:
              typeof child.attrs?.fontSizePt === 'number' ? child.attrs.fontSizePt : fromMark.fontSizePt,
          })
        )
      } else if (child.type === 'hardBreak') {
        segments.push({ kind: 'text', text: '\n' })
      }
    }
    return segments
  }

  const paragraphBlock = (child: EditorNode, inList: boolean): PreviewBlock => ({
    ...emptyPreviewBlock('paragraph'),
    ...paragraphPreviewAttrs(child),
    heading: child.type === 'heading' ? Number(child.attrs?.level ?? 1) : null,
    listItem: inList,
    segments: inlineSegments(child),
  })

  const walkBlocks = (node: EditorNode, inList: boolean, out: PreviewBlock[]) => {
    for (const child of node.content ?? []) {
      if (child.type === 'paragraph' || child.type === 'heading') {
        out.push(paragraphBlock(child, inList))
      } else if (child.type === CONDITIONAL_NODE) {
        const lines = conditionalPreviewText(scenario)
        if (lines) {
          for (const line of lines) {
            out.push({
              ...emptyPreviewBlock('paragraph'),
              align: 'justify',
              lineSpacing: 1.5,
              segments: [{ kind: 'field', text: line }],
            })
          }
        }
      } else if (child.type === PAGE_BREAK_NODE) {
        out.push(emptyPreviewBlock('pageBreak'))
      } else if (child.type === SIGNATURE_NODE) {
        const signerRaw = child.attrs?.signer
        const signer: Signer =
          signerRaw === 'advogado' || signerRaw === 'responsavel' ? signerRaw : 'cliente'
        out.push({
          ...emptyPreviewBlock('signature'),
          signature: signaturePreview(signer, scenario),
        })
      } else if (child.type === TABLE_NODE) {
        const rows: PreviewTableCell[][] = (child.content ?? [])
          .filter((row) => row.type === 'tableRow')
          .map((row) =>
            (row.content ?? [])
              .filter((cell) => cell.type === 'tableCell')
              .map((cell) => {
                const cellBlocks: PreviewBlock[] = []
                walkBlocks(cell, false, cellBlocks)
                return { header: cell.attrs?.header === true, blocks: cellBlocks }
              })
          )
        out.push({ ...emptyPreviewBlock('table'), table: { rows } })
      } else if (child.type === 'bulletList' || child.type === 'orderedList' || child.type === 'listItem' || child.type === 'blockquote') {
        walkBlocks(child, inList || child.type !== 'blockquote', out)
      }
    }
  }

  walkBlocks(doc, false, blocks)
  return blocks
}

// ---------------------------------------------------------------------------
// Contagem, localizar/substituir e colar do Word (funções puras)
// ---------------------------------------------------------------------------

/** Palavras e caracteres do texto comum do modelo (etiquetas não contam). */
export function countWords(doc: EditorNode): { words: number; characters: number } {
  let words = 0
  let characters = 0
  const walk = (node: EditorNode) => {
    if (node.type === 'text' && node.text) {
      characters += node.text.length
      words += node.text.split(/\s+/).filter(Boolean).length
    }
    node.content?.forEach(walk)
  }
  walk(doc)
  return { words, characters }
}

/** Ocorrências literais (sem diferenciar maiúsculas) num texto. */
export function findOccurrencesInText(
  text: string,
  query: string
): Array<{ index: number; length: number }> {
  if (!query.trim()) return []
  const haystack = text.toLowerCase()
  const needle = query.toLowerCase()
  const found: Array<{ index: number; length: number }> = []
  let from = 0
  for (;;) {
    const index = haystack.indexOf(needle, from)
    if (index === -1) return found
    found.push({ index, length: needle.length })
    from = index + needle.length
  }
}

/**
 * Quantas vezes o texto aparece no modelo. Só texto comum: o conteúdo das
 * etiquetas (rótulo/valor) nunca é localizado nem substituído. Uma
 * ocorrência que atravessa dois trechos com formatações diferentes não é
 * contada — localizar trabalha trecho a trecho, como o editor.
 */
export function countTextOccurrences(doc: EditorNode, query: string): number {
  let total = 0
  const walk = (node: EditorNode) => {
    if (node.type === 'text' && node.text) total += findOccurrencesInText(node.text, query).length
    node.content?.forEach(walk)
  }
  walk(doc)
  return total
}

/** Substitui tudo no texto comum, preservando marks e etiquetas intactas. */
export function replaceTextInDoc(
  doc: EditorNode,
  query: string,
  replacement: string
): { doc: EditorNode; replacements: number } {
  if (!query.trim()) return { doc, replacements: 0 }
  let replacements = 0
  const walk = (node: EditorNode): EditorNode => {
    if (node.type === 'text' && node.text) {
      const occurrences = findOccurrencesInText(node.text, query)
      if (occurrences.length === 0) return node
      replacements += occurrences.length
      let text = ''
      let last = 0
      for (const occurrence of occurrences) {
        text += node.text.slice(last, occurrence.index) + replacement
        last = occurrence.index + occurrence.length
      }
      text += node.text.slice(last)
      return { ...node, text }
    }
    if (!node.content) return node
    return { ...node, content: node.content.map(walk) }
  }
  return { doc: walk(doc), replacements }
}

/**
 * Limpa o HTML colado do Word: remove comentários condicionais, XML do
 * Office, <o:p>, style/class/atributos mso e tags desnecessárias
 * (span/font desembrulhados), preservando negrito/itálico/sublinhado
 * (inclusive quando vêm só no style), listas, títulos e tabelas.
 * Colagem interna do próprio editor (data-pm-slice) passa intacta.
 */
export function cleanPastedHtml(html: string): string {
  if (html.includes('data-pm-slice')) return html
  let out = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<(style|script|head|title|xml)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?[a-z]+:[^>]*>/gi, '') // <o:p>, <w:...> etc.
    .replace(/<(meta|link|base)[^>]*>/gi, '')

  // Negrito/itálico/sublinhado que o Word põe só no style de span/font.
  const styleWraps: Array<[RegExp, string]> = [
    [/font-weight\s*:\s*(bold|[6-9]00)/i, 'strong'],
    [/font-style\s*:\s*italic/i, 'em'],
    [/text-decoration[^;"']*underline/i, 'u'],
  ]
  for (const [pattern, tag] of styleWraps) {
    const spanPattern = new RegExp(
      `<(span|font)\\b[^>]*style\\s*=\\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\\s\\S]*?)<\\/\\1>`,
      'gi'
    )
    out = out.replace(spanPattern, (match, _tag, doubleQuoted, singleQuoted, inner) =>
      pattern.test(doubleQuoted ?? singleQuoted ?? '') ? `<${tag}>${inner}</${tag}>` : match
    )
  }

  // Desembrulha span/font (repete para aninhados) e normaliza b/i.
  for (let pass = 0; pass < 5; pass++) {
    const next = out.replace(/<(span|font)\b[^>]*>([\s\S]*?)<\/\1>/gi, '$2')
    if (next === out) break
    out = next
  }
  out = out
    .replace(/<(\/?)b(\s[^>]*)?>/gi, '<$1strong>')
    .replace(/<(\/?)i(\s[^>]*)?>/gi, '<$1em>')

  // Remove todos os atributos (style/class/mso/...), menos href de link.
  out = out.replace(/<([a-z][a-z0-9]*)\b([^>]*)>/gi, (_match, tag: string, attrs: string) => {
    const name = tag.toLowerCase()
    if (name === 'a') {
      const href = attrs.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
      const value = href?.[1] ?? href?.[2]
      if (value && !/^\s*javascript:/i.test(value)) {
        return `<a href="${value.replace(/"/g, '&quot;')}">`
      }
      return '<a>'
    }
    return `<${name}>`
  })

  return out.replace(/&nbsp;/gi, ' ')
}

// ---------------------------------------------------------------------------
// Checklist antes de publicar + o que realmente persiste
// ---------------------------------------------------------------------------

export interface ChecklistItem {
  ok: boolean
  /** 'block' impede publicar; 'warn' avisa mas não impede. */
  severity: 'block' | 'warn' | 'info'
  label: string
  detail?: string
}

export interface ChecklistInput {
  doc: EditorNode
  bindings: Bindings
  /** Etiquetas que existem no arquivo Word enviado (análise do servidor). */
  fileTags: string[]
  /** Erros da análise do servidor, se houver. */
  analysisErrors?: string[]
  /** Já existe versão rascunho salva no servidor para publicar? */
  hasSavedDraft: boolean
}

export function buildChecklist(input: ChecklistInput): ChecklistItem[] {
  const tags = collectTags(input.doc)
  const fileTagSet = new Set(input.fileTags)
  const items: ChecklistItem[] = []

  const unbound = tags.filter((tag) => {
    const binding = input.bindings[tag]
    return !binding || binding.kind === 'unbound'
  })
  items.push({
    ok: unbound.length === 0,
    severity: 'block',
    label:
      unbound.length === 0
        ? `Todos os ${tags.length} campo(s) estão vinculados`
        : `${unbound.length} campo(s) sem vínculo sairiam em branco`,
    detail: unbound.length ? `Pendentes: ${unbound.map((t) => `[[${t}]]`).join(', ')}` : undefined,
  })

  const notInFile = tags.filter((tag) => !fileTagSet.has(tag))
  if (notInFile.length > 0 && input.fileTags.length > 0) {
    items.push({
      ok: false,
      severity: 'warn',
      label: `${notInFile.length} campo(s) inserido(s) no editor ainda não estão no arquivo Word`,
      detail:
        `Ao salvar o conteúdo do editor, ${notInFile.map((t) => `[[${t}]]`).join(', ')} entra(m) no documento ` +
        '(o Word da versão é regenerado do editor, com formatação simplificada). ' +
        'Se salvar só o arquivo Word enviado, esses campos não entram.',
    })
  }

  const removedFromEditor = input.fileTags.filter((tag) => !tags.includes(tag))
  if (removedFromEditor.length > 0) {
    items.push({
      ok: false,
      severity: 'warn',
      label: `${removedFromEditor.length} etiqueta(s) removida(s) aqui continuam no arquivo Word`,
      detail: `${removedFromEditor.map((t) => `[[${t}]]`).join(', ')} — sem vínculo, sairão em branco na geração. Remova também no Word para sumirem de vez.`,
    })
  }

  const fixedManual = tags.filter((tag) => {
    const binding = input.bindings[tag]
    return binding?.kind === 'fixed' || binding?.kind === 'manual'
  })
  if (fixedManual.length > 0) {
    items.push({
      ok: true,
      severity: 'info',
      label: 'Texto fixo / perguntar ao gerar são salvos com a versão',
      detail:
        'O servidor grava esse tipo de vínculo quando o SQL do editor já foi aplicado; ' +
        'se ainda não foi, a tela avisa ao salvar e eles ficam só no rascunho deste navegador.',
    })
  }

  if (hasConditionalBlock(input.doc)) {
    items.push({
      ok: true,
      severity: 'info',
      label: 'Bloco "se menor" entra na versão salva pelo editor',
      detail:
        'Ao salvar o conteúdo do editor, o bloco vira as etiquetas reais [[representacao.frase]], ' +
        '[[responsavel.qualificacao]] e a assinatura do responsável — para cliente maior de idade, somem na geração.',
    })
  }

  const signers = collectSigners(input.doc)
  if (signers.length > 0) {
    items.push({
      ok: true,
      severity: 'info',
      label: `Bloco de assinatura (${signers.map((s) => SIGNER_LABELS[s].toLowerCase()).join(', ')}) entra na versão salva pelo editor`,
      detail:
        'Na geração, a linha de assinatura vem com nome e CPF do cliente/responsável ou nome e OAB do advogado, direto do cadastro.',
    })
  }

  for (const message of input.analysisErrors ?? []) {
    items.push({ ok: false, severity: 'block', label: 'Problema no arquivo Word', detail: message })
  }

  items.push({
    ok: input.hasSavedDraft,
    severity: 'block',
    label: input.hasSavedDraft
      ? 'Rascunho salvo no servidor, pronto para publicar'
      : 'Salve a nova versão (rascunho) antes de publicar',
    detail: input.hasSavedDraft
      ? undefined
      : 'Publicar libera a versão salva para gerar documentos. Editar depois cria outra versão.',
  })

  return items
}

/** Pendências que impedem publicar (severity 'block' e não ok). */
export function blockingItems(items: ChecklistItem[]): ChecklistItem[] {
  return items.filter((item) => item.severity === 'block' && !item.ok)
}

export interface PersistableBinding {
  tag: string
  sourceKey: string | null
  kind: 'catalog' | 'fixed' | 'manual'
  fixedText?: string | null
  manualLabel?: string | null
}

/** Etiquetas reais da expansão do bloco condicional (espelho do servidor). */
export const CONDITIONAL_BINDING_TAGS = [
  'representacao.frase',
  'responsavel.qualificacao',
  'responsavel.nome',
] as const

/**
 * Vínculos para gravar na versão: todos os campos do documento (catálogo,
 * texto fixo e perguntar ao gerar) + etiquetas do arquivo sem campo no
 * editor (sourceKey null, para a leitura mostrar a etiqueta) + etiquetas
 * do bloco condicional vinculadas ao catálogo.
 * Etiqueta sem vínculo (unbound) vai com sourceKey null: quem bloqueia
 * publicar é o checklist, não o salvamento do rascunho.
 */
export function persistableBindings(
  bindings: Bindings,
  fileTags: string[],
  doc?: EditorNode
): PersistableBinding[] {
  const result = new Map<string, PersistableBinding>()
  const put = (binding: PersistableBinding) => result.set(binding.tag, binding)

  for (const tag of fileTags) {
    put({ tag, sourceKey: null, kind: 'catalog' })
  }
  if (doc && hasConditionalBlock(doc)) {
    for (const tag of CONDITIONAL_BINDING_TAGS) {
      put({ tag, sourceKey: tag, kind: 'catalog' })
    }
  }
  if (doc) {
    // Bloco de assinatura usa etiquetas reais do cadastro na geração.
    for (const signer of collectSigners(doc)) {
      for (const tag of SIGNATURE_FIELD_TAGS[signer]) {
        put({ tag, sourceKey: tag, kind: 'catalog' })
      }
    }
  }
  const docTags = doc ? collectTags(doc) : Object.keys(bindings)
  for (const tag of docTags) {
    const binding = bindings[tag]
    if (!binding || binding.kind === 'unbound') {
      if (!result.has(tag)) put({ tag, sourceKey: null, kind: 'catalog' })
    } else if (binding.kind === 'catalog') {
      put({ tag, sourceKey: binding.sourceKey, kind: 'catalog' })
    } else if (binding.kind === 'fixed') {
      put({ tag, sourceKey: null, kind: 'fixed', fixedText: binding.text })
    } else {
      put({ tag, sourceKey: null, kind: 'manual', manualLabel: binding.label })
    }
  }
  return [...result.values()]
}

/** Bindings vindos do servidor -> formato do editor. */
export function bindingsFromServer(
  rows: Array<{
    tag: string
    sourceKey?: string | null
    kind?: string
    fixedText?: string | null
    manualLabel?: string | null
  }>
): Bindings {
  const bindings: Bindings = {}
  for (const row of rows) {
    if (row.kind === 'fixed') bindings[row.tag] = { kind: 'fixed', text: row.fixedText ?? '' }
    else if (row.kind === 'manual') {
      bindings[row.tag] = { kind: 'manual', label: row.manualLabel ?? row.tag }
    } else if (row.sourceKey) bindings[row.tag] = { kind: 'catalog', sourceKey: row.sourceKey }
    else bindings[row.tag] = initialBinding(row.tag)
  }
  return bindings
}
