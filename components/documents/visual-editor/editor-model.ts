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
  marks?: Array<{ type: string }>
}

export const FIELD_NODE = 'variableField'
export const CONDITIONAL_NODE = 'representationBlock'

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
  /** 'missing' = [FALTA: ...]; 'manual' = perguntar ao gerar; 'field' = valor de exemplo. */
  kind: 'text' | 'field' | 'missing' | 'manual' | 'fixed'
}

export interface PreviewBlock {
  align: 'left' | 'center' | 'right' | 'justify'
  heading: number | null
  listItem: boolean
  segments: PreviewSegment[]
}

function fieldSegment(
  tag: string,
  binding: FieldBinding | undefined,
  context: Record<string, string>,
  format: { bold?: boolean; italic?: boolean; underline?: boolean }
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
        })
      } else if (child.type === FIELD_NODE) {
        const tag = String(child.attrs?.tag ?? '')
        const marks = new Set((child.marks ?? []).map((m) => m.type))
        segments.push(
          fieldSegment(tag, bindings[tag], context, {
            bold: child.attrs?.bold === true || marks.has('bold'),
            italic: child.attrs?.italic === true || marks.has('italic'),
            underline: child.attrs?.underline === true || marks.has('underline'),
          })
        )
      } else if (child.type === 'hardBreak') {
        segments.push({ kind: 'text', text: '\n' })
      }
    }
    return segments
  }

  const walkBlocks = (node: EditorNode, inList: boolean) => {
    for (const child of node.content ?? []) {
      if (child.type === 'paragraph' || child.type === 'heading') {
        const align = (child.attrs?.textAlign as PreviewBlock['align']) || 'left'
        blocks.push({
          align: ['left', 'center', 'right', 'justify'].includes(align) ? align : 'left',
          heading: child.type === 'heading' ? Number(child.attrs?.level ?? 1) : null,
          listItem: inList,
          segments: inlineSegments(child),
        })
      } else if (child.type === CONDITIONAL_NODE) {
        const lines = conditionalPreviewText(scenario)
        if (lines) {
          for (const line of lines) {
            blocks.push({
              align: 'justify',
              heading: null,
              listItem: false,
              segments: [{ kind: 'field', text: line }],
            })
          }
        }
      } else if (child.type === 'bulletList' || child.type === 'orderedList' || child.type === 'listItem' || child.type === 'blockquote') {
        walkBlocks(child, inList || child.type !== 'blockquote')
      }
    }
  }

  walkBlocks(doc, false)
  return blocks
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
