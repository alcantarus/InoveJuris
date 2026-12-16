// Lógica pura da geração em lote (sem React), testável isoladamente.
// Kits: fonte única em lib/documents/kits.ts (mesma lista que o backend
// resolve em GET /api/documents/templates). Aqui só adaptamos o formato
// para a tela; nada de preset duplicado.

import {
  DOCUMENT_KITS as KIT_PRESETS,
  resolveDocumentKits,
  type DocumentKit as KitPreset,
} from '@/lib/documents/kits'

export interface BatchTemplateOption {
  id: string
  name: string
  category: string | null
  published: boolean
}

export interface BatchClientOption {
  id: number
  name: string
}

export interface ClientExtras {
  secondClientId?: number | null
  processId?: number | null
  contractId?: number | null
  productId?: number | null
  lawyerId?: number | null
}

/**
 * Estado de completar campo faltante, compartilhado entre o lote
 * (BatchGenerate) e a geração avulsa (GenerateDocumentForm): digitar é só
 * rascunho; nada grava no cadastro nem entra no documento sem o clique
 * explícito em Confirmar. Corrigir depois de confirmar reabre a confirmação.
 */
export interface CompletionState {
  /** Rascunho digitado na conferência; NÃO grava nem gera sem confirmar. */
  manualValues: Record<string, string>
  /** Valores confirmados explicitamente (botão Confirmar). Só estes geram/gravam. */
  confirmedValues: Record<string, string>
  /** Rótulo/origem dos campos confirmados, para continuar editáveis após confirmar. */
  confirmedMeta: Record<string, { label: string; savesToRegistry: boolean }>
}

export function emptyCompletionState(): CompletionState {
  return { manualValues: {}, confirmedValues: {}, confirmedMeta: {} }
}

export interface CompletionField {
  field: string
  label: string
  savesToRegistry: boolean
}

export interface MatrixItem extends CompletionState {
  key: string
  templateId: string
  templateName: string
  clientId: number
  clientName: string
  extras: ClientExtras
  fileName: string
}

export interface DocumentKit {
  id: string
  name: string
  description: string
  /** Rótulos das peças do kit (para a tela mostrar "2/3 modelos"). */
  pieces: string[]
  preset: KitPreset
}

export const DOCUMENT_KITS: DocumentKit[] = KIT_PRESETS.map((preset) => ({
  id: preset.key,
  name: preset.label,
  description: preset.description,
  pieces: preset.pieces.map((piece) => piece.label),
  preset,
}))

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

/** Modelos publicados que um kit seleciona (resolução do backend/kits.ts). */
export function matchKitTemplates(
  kit: DocumentKit,
  templates: BatchTemplateOption[]
): BatchTemplateOption[] {
  const published = templates.filter((template) => template.published)
  const resolved = resolveDocumentKits(
    published.map((template) => ({
      id: template.id,
      name: template.name,
      category: template.category,
    }))
  ).find((item) => item.key === kit.id)
  if (!resolved) return []
  const chosenIds = new Set(
    resolved.pieces.map((piece) => piece.templateId).filter(Boolean) as string[]
  )
  return published.filter((template) => chosenIds.has(template.id))
}

/** Nome final padrão: "Tipo - Nome do Cliente" (extensão entra no formato). */
export function suggestFileName(templateName: string, clientName: string): string {
  const clean = (value: string) =>
    value.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()
  return `${clean(templateName) || 'Documento'} - ${clean(clientName) || 'Cliente'}`
}

export function buildMatrix(
  templates: BatchTemplateOption[],
  clients: BatchClientOption[],
  extrasByClient: Record<number, ClientExtras>,
  previous: Record<string, Partial<MatrixItem>> = {}
): MatrixItem[] {
  const items: MatrixItem[] = []
  for (const client of clients) {
    for (const template of templates) {
      const key = `${template.id}:${client.id}`
      const before = previous[key]
      items.push({
        key,
        templateId: template.id,
        templateName: template.name,
        clientId: client.id,
        clientName: client.name,
        extras: extrasByClient[client.id] ?? {},
        manualValues: before?.manualValues ?? {},
        confirmedValues: before?.confirmedValues ?? {},
        confirmedMeta: before?.confirmedMeta ?? {},
        fileName: before?.fileName || suggestFileName(template.name, client.name),
      })
    }
  }
  return items
}

/**
 * Filtra processos/contratos pelo cliente quando a linha traz o vínculo
 * (client_id). Sem vínculo conhecido, devolve tudo e a tela avisa que a
 * conferência final é do servidor (readiness/generate-batch).
 */
export function filterByClient<T extends { client_id?: number | null }>(
  rows: T[],
  clientId: number
): { rows: T[]; filtered: boolean } {
  const linked = rows.filter((row) => row.client_id != null)
  if (linked.length === 0) return { rows, filtered: false }
  return { rows: linked.filter((row) => Number(row.client_id) === clientId), filtered: true }
}

export interface MinorInfo {
  isMinor: boolean
  kind?: string
  guardianName?: string | null
  guardianRelation?: string | null
}

/** "menor representado por mãe" / "menor assistido por pai" etc. */
export function minorLabel(minor?: MinorInfo | null): string | null {
  if (!minor?.isMinor) return null
  const kind = normalizeText(minor.kind ?? '')
  const verb = kind.includes('assist') ? 'assistido' : 'representado'
  const who = minor.guardianRelation?.trim() || minor.guardianName?.trim()
  return who ? `menor ${verb} por ${who}` : `menor ${verb}`
}

export interface Pendency {
  code: string
  message: string
  field?: string
  fieldLabel?: string
  savesToRegistry?: boolean
}

/** Confirmado = rascunho igual ao valor confirmado (editar reabre a confirmação). */
export function isValueConfirmed(state: CompletionState, field: string): boolean {
  const draft = (state.manualValues[field] ?? '').trim()
  return draft !== '' && draft === (state.confirmedValues[field] ?? '').trim()
}

/** Campos digitados (ou alterados após confirmar) aguardando confirmação. */
export function unconfirmedFields(state: CompletionState): string[] {
  const fields = new Set([...Object.keys(state.manualValues), ...Object.keys(state.confirmedValues)])
  return [...fields].filter((field) => {
    const draft = (state.manualValues[field] ?? '').trim()
    return draft !== '' && !isValueConfirmed(state, field)
  })
}

export function hasUnconfirmedValues(state: CompletionState): boolean {
  return unconfirmedFields(state).length > 0
}

/**
 * Só valores confirmados vão para prontidão/geração. Se a pessoa editou
 * depois de confirmar, o valor antigo NÃO é enviado: a pendência volta e
 * nada gera/grava com valor velho ou não confirmado.
 */
export function confirmedManualValues(state: CompletionState): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of Object.keys(state.confirmedValues)) {
    if (isValueConfirmed(state, field)) values[field] = state.confirmedValues[field]
  }
  return values
}

/** Digitar só mexe no rascunho: não confirma, não grava, não gera. */
export function setCompletionDraft(
  state: CompletionState,
  field: string,
  value: string
): CompletionState {
  return { ...state, manualValues: { ...state.manualValues, [field]: value } }
}

/** Clique em Confirmar: congela o rascunho (aparado) como valor confirmado. */
export function confirmCompletionValue(
  state: CompletionState,
  entry: CompletionField
): CompletionState {
  const value = (state.manualValues[entry.field] ?? '').trim()
  if (!value) return state
  return {
    manualValues: { ...state.manualValues, [entry.field]: value },
    confirmedValues: { ...state.confirmedValues, [entry.field]: value },
    confirmedMeta: {
      ...state.confirmedMeta,
      [entry.field]: { label: entry.label, savesToRegistry: entry.savesToRegistry },
    },
  }
}

export function confirmAllCompletionValues(
  state: CompletionState,
  fields: CompletionField[]
): CompletionState {
  return fields.reduce((current, entry) => confirmCompletionValue(current, entry), state)
}

/** Texto do botão: diz explicitamente se o clique grava no cadastro. */
export function confirmButtonLabel(savesToRegistry: boolean): string {
  return savesToRegistry ? 'Confirmar e gravar no cadastro' : 'Confirmar valor'
}

const NATIONALITY_DEMONYMS: Record<string, [string, string]> = {
  angola: ['Angolano', 'Angolana'],
  brasil: ['Brasileiro', 'Brasileira'],
  portugal: ['Português', 'Portuguesa'],
  mocambique: ['Moçambicano', 'Moçambicana'],
  'cabo verde': ['Cabo-verdiano', 'Cabo-verdiana'],
  'guine-bissau': ['Guineense', 'Guineense'],
  'sao tome e principe': ['São-tomense', 'São-tomense'],
  argentina: ['Argentino', 'Argentina'],
  bolivia: ['Boliviano', 'Boliviana'],
  chile: ['Chileno', 'Chilena'],
  colombia: ['Colombiano', 'Colombiana'],
  equador: ['Equatoriano', 'Equatoriana'],
  paraguai: ['Paraguaio', 'Paraguaia'],
  peru: ['Peruano', 'Peruana'],
  uruguai: ['Uruguaio', 'Uruguaia'],
  venezuela: ['Venezuelano', 'Venezuelana'],
  espanha: ['Espanhol', 'Espanhola'],
  franca: ['Francês', 'Francesa'],
  italia: ['Italiano', 'Italiana'],
  alemanha: ['Alemão', 'Alemã'],
  china: ['Chinês', 'Chinesa'],
  japao: ['Japonês', 'Japonesa'],
  'estados unidos': ['Norte-americano', 'Norte-americana'],
  eua: ['Norte-americano', 'Norte-americana'],
  canada: ['Canadense', 'Canadense'],
  mexico: ['Mexicano', 'Mexicana'],
  haiti: ['Haitiano', 'Haitiana'],
  cuba: ['Cubano', 'Cubana'],
  nigeria: ['Nigeriano', 'Nigeriana'],
  senegal: ['Senegalês', 'Senegalesa'],
  congo: ['Congolês', 'Congolesa'],
  libano: ['Libanês', 'Libanesa'],
  siria: ['Sírio', 'Síria'],
  ucrania: ['Ucraniano', 'Ucraniana'],
  russia: ['Russo', 'Russa'],
}

/**
 * Sugestão de gentílico quando a pessoa digita o país em Nacionalidade
 * (ex.: "Angola" -> Angolano/Angolana). É só sugestão clicável: a palavra
 * final é sempre de quem está gerando; nada é trocado sozinho.
 */
export function suggestNationalityDemonyms(value: string): string[] {
  const key = normalizeText(value)
  const pair = NATIONALITY_DEMONYMS[key]
  if (!pair) return []
  return [...new Set(pair)].filter((option) => normalizeText(option) !== key)
}

export function isNationalityField(field: string, label?: string): boolean {
  return normalizeText(`${field} ${label ?? ''}`).includes('nationality') ||
    normalizeText(`${field} ${label ?? ''}`).includes('nacionalidade')
}

/**
 * Códigos de pendência que a pessoa completa digitando na conferência.
 * Pendência estrutural (processo de outro cliente, menor sem responsável,
 * modelo não publicado...) também traz `field` no servidor, mas NÃO é
 * caixinha de digitar: é bloqueio com mensagem, nunca campo completável.
 */
const FILLABLE_PENDENCY_CODES = new Set(['MANUAL_VALUE_REQUIRED', 'MISSING_TAG', 'UNMAPPED_TAG'])

/** Pendências que a pessoa pode completar na hora digitando e confirmando. */
export function fillablePendencies(pendencies: Pendency[]): Pendency[] {
  return pendencies.filter(
    (pendency) => Boolean(pendency.field) && FILLABLE_PENDENCY_CODES.has(pendency.code)
  )
}

/**
 * Campos da conferência: pendências preenchíveis + já confirmados (continuam
 * editáveis antes de gerar; editar reabre a confirmação), sem duplicar.
 */
export function completionFieldsFor(
  pendencies: Pendency[],
  confirmedMeta: CompletionState['confirmedMeta']
): CompletionField[] {
  const fields: CompletionField[] = []
  const seen = new Set<string>()
  for (const pendency of fillablePendencies(pendencies)) {
    const field = pendency.field as string
    if (seen.has(field)) continue
    seen.add(field)
    fields.push({
      field,
      label: pendency.fieldLabel || pendency.message,
      savesToRegistry: Boolean(pendency.savesToRegistry),
    })
  }
  for (const [field, meta] of Object.entries(confirmedMeta)) {
    if (seen.has(field)) continue
    seen.add(field)
    fields.push({ field, label: meta.label, savesToRegistry: meta.savesToRegistry })
  }
  return fields
}

/**
 * Por que a geração avulsa está bloqueada (null = pode gerar). Espelha o
 * lote: valor digitado sem confirmar ou pendência preenchível não
 * completada nunca gera; pendência estrutural bloqueia com a mensagem do
 * servidor (ele bloquearia de qualquer forma), exceto BIRTH_DATE_MISSING,
 * que o servidor trata como não bloqueante na geração avulsa.
 * `pendencies: null` = conferência ainda não feita ou falhou: não gera no
 * escuro, para campo faltante nunca passar despercebido.
 */
export function singleGenerateBlockReason(input: {
  selected: boolean
  checking: boolean
  pendencies: Pendency[] | null
  state: CompletionState
}): string | null {
  if (!input.selected) return 'Selecione o modelo e o cliente.'
  if (input.checking) return 'Conferindo os dados...'
  if (input.pendencies === null) {
    return 'Não foi possível conferir os dados. Tente de novo antes de gerar.'
  }
  if (hasUnconfirmedValues(input.state)) {
    return 'Confira e clique em Confirmar nos valores digitados antes de gerar.'
  }
  const fillable = fillablePendencies(input.pendencies)
  if (fillable.some((pendency) => !isValueConfirmed(input.state, pendency.field as string))) {
    return 'Complete e confirme os campos que faltam antes de gerar.'
  }
  const structural = input.pendencies.filter(
    (pendency) =>
      !FILLABLE_PENDENCY_CODES.has(pendency.code) && pendency.code !== 'BIRTH_DATE_MISSING'
  )
  if (structural.length > 0) return structural[0].message
  return null
}

export function summarizeReadiness(
  items: { ready: boolean }[]
): { total: number; ready: number; blocked: number } {
  const ready = items.filter((item) => item.ready).length
  return { total: items.length, ready, blocked: items.length - ready }
}

/** Nome único dentro do .zip (evita sobrescrever homônimos). */
export function uniqueZipName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name)
    return name
  }
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  let counter = 2
  let candidate = `${base} (${counter})${ext}`
  while (used.has(candidate)) {
    counter += 1
    candidate = `${base} (${counter})${ext}`
  }
  used.add(candidate)
  return candidate
}
