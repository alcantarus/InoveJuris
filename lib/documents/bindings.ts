// Bindings do modelo: tag livre do DOCX -> variavel do catalogo.
// Gravados em template_variable_bindings na criacao da versao; a geracao
// PRECISA le-los, senao tag mapeada na tela sai em branco (achado P1 v2).
// Modulo puro, sem banco.

import { CATALOG_BY_SOURCE } from './catalog'
import { chaveProibidaEmDocumento, ehVariavelDeArea } from '@/lib/cofre/logic'

export type BindingKind = 'catalog' | 'fixed' | 'manual'

export interface TemplateBinding {
  tag: string
  sourceKey: string | null
  required: boolean
  formatter?: string | null
  /**
   * catalog: valor vem do cadastro (sourceKey). fixed: texto fixo do modelo.
   * manual: "perguntar ao gerar" — pendência preenchível no lote.
   * Colunas binding_kind/fixed_text/manual_label são SQL opcional
   * (docs/SQL-DOCUMENTOS-EDITOR-20261216.md); pré-SQL, kind='catalog'.
   */
  kind: BindingKind
  fixedText?: string | null
  manualLabel?: string | null
}

/** Linha crua de template_variable_bindings -> binding tipado. */
export function bindingFromRow(row: Record<string, unknown>): TemplateBinding {
  const rawKind = typeof row.binding_kind === 'string' ? row.binding_kind : null
  const kind: BindingKind = rawKind === 'fixed' || rawKind === 'manual' ? rawKind : 'catalog'
  return {
    tag: String(row.tag ?? '').trim(),
    sourceKey: kind === 'catalog' && row.source_key != null ? String(row.source_key) : null,
    required: row.is_required === true,
    formatter: typeof row.formatter === 'string' ? row.formatter : null,
    kind,
    fixedText: typeof row.fixed_text === 'string' ? row.fixed_text : null,
    manualLabel: typeof row.manual_label === 'string' ? row.manual_label : null,
  }
}

/** Entrada de binding vinda da API/editor, já normalizada e validada. */
export interface BindingWriteInput {
  tag: string
  sourceKey: string | null
  required: boolean
  formatter: string | null
  kind: BindingKind
  fixedText: string | null
  manualLabel: string | null
}

/**
 * Normaliza bindings recebidos (editor/API). Retorna null se algum item for
 * inválido. Tag duplicada: fica a última ocorrência (editor emite uma por tag).
 */
export function normalizeBindingInputs(input: unknown): BindingWriteInput[] | null {
  if (input == null) return []
  if (!Array.isArray(input) || input.length > 200) return null
  const byTag = new Map<string, BindingWriteInput>()
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') return null
    const item = raw as Record<string, unknown>
    const tag = typeof item.tag === 'string' ? item.tag.trim() : ''
    if (!tag || tag.length > 200 || /[\[\]]/.test(tag)) return null
    const rawKind = typeof item.kind === 'string' ? item.kind : 'catalog'
    if (rawKind !== 'catalog' && rawKind !== 'fixed' && rawKind !== 'manual') return null
    const kind = rawKind as BindingKind
    const sourceKey =
      kind === 'catalog' && item.sourceKey != null ? String(item.sourceKey).trim() : null
    // Variável de área (campo personalizado Normal) é dinâmica: aceita o
    // padrão area.<area>.<campo>. Cofre/senha nunca é variável: bloqueia.
    if (sourceKey && chaveProibidaEmDocumento(sourceKey)) return null
    if (sourceKey && !CATALOG_BY_SOURCE.has(sourceKey) && !ehVariavelDeArea(sourceKey)) return null
    const fixedText =
      kind === 'fixed' && typeof item.fixedText === 'string' ? item.fixedText.slice(0, 5000) : null
    const manualLabel =
      kind === 'manual'
        ? (typeof item.manualLabel === 'string' && item.manualLabel.trim()
            ? item.manualLabel.trim().slice(0, 200)
            : tag)
        : null
    byTag.set(tag, {
      tag,
      sourceKey: sourceKey || null,
      required: item.required === true,
      formatter: typeof item.formatter === 'string' ? item.formatter.slice(0, 100) : null,
      kind,
      fixedText,
      manualLabel,
    })
  }
  return [...byTag.values()]
}

/** Linha para insert em template_variable_bindings (com ou sem colunas novas). */
export function bindingToRow(
  binding: BindingWriteInput,
  scope: { versionId: string; organizationId: string; environment: string },
  withKindColumns: boolean
): Record<string, unknown> {
  const catalog = binding.sourceKey ? CATALOG_BY_SOURCE.get(binding.sourceKey) : undefined
  const row: Record<string, unknown> = {
    version_id: scope.versionId,
    tag: binding.tag,
    source_key: binding.kind === 'catalog' ? binding.sourceKey : null,
    data_type: catalog?.type ?? 'text',
    is_required: binding.required,
    formatter: binding.formatter,
    environment: scope.environment,
    organization_id: scope.organizationId,
  }
  if (withKindColumns) {
    row.binding_kind = binding.kind
    row.fixed_text = binding.fixedText
    row.manual_label = binding.manualLabel
  }
  return row
}

/** true se o erro indica coluna/tabela ausente (SQL opcional não executado). */
export function isMissingColumnError(error: unknown): boolean {
  const candidate = error as { code?: unknown; message?: unknown } | null
  const code = String(candidate?.code ?? '')
  if (code === '42703' || code === 'PGRST204' || code === '42P01' || code === 'PGRST205') return true
  return /does not exist|schema cache|could not find/i.test(String(candidate?.message ?? ''))
}

/**
 * Valores manuais (checklist/lote): chave pode ser a tag do modelo ou a
 * sourceKey do catalogo. Variavel calculada de representacao nunca e
 * sobrescrita manualmente: responsavel/menor vem do cadastro, nao de texto
 * livre digitado na geracao.
 */
export function sanitizeManualValues(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const tag = key.trim()
    if (!tag || tag.length > 200 || typeof value !== 'string') continue
    if (CATALOG_BY_SOURCE.get(tag)?.computed) continue
    // Segredo do cofre nunca entra em documento, nem como valor manual
    // disfarçado de variável (ex.: clients.inssPassword, vault.*).
    if (chaveProibidaEmDocumento(tag)) continue
    result[tag] = value.slice(0, 5000)
    if (Object.keys(result).length >= 100) break
  }
  return result
}

/**
 * Monta os dados finais da renderizacao:
 *  1. contexto canonico (catalogo ja formatado);
 *  2. bindings: data[tag] = contexto[sourceKey] (tag livre mapeada preenche);
 *  3. valores manuais por cima (tag ou sourceKey), exceto calculadas.
 * Nao muta o contexto recebido.
 */
export function applyBindings(
  context: Record<string, string>,
  bindings: TemplateBinding[],
  manualValues: Record<string, string> = {}
): Record<string, string> {
  const data: Record<string, string> = { ...context }

  for (const binding of bindings) {
    if (!binding.tag) continue
    if (binding.kind === 'fixed') {
      // Texto fixo do modelo; valor manual do lote ainda pode sobrescrever.
      data[binding.tag] = binding.fixedText ?? ''
      continue
    }
    if (binding.kind === 'manual') continue // só manualValues preenche (abaixo)
    if (!binding.sourceKey) continue
    if (binding.tag === binding.sourceKey) continue
    if (!(binding.sourceKey in context)) continue
    data[binding.tag] = context[binding.sourceKey]
  }

  for (const [key, value] of Object.entries(manualValues)) {
    if (CATALOG_BY_SOURCE.get(key)?.computed) continue
    if (chaveProibidaEmDocumento(key)) continue
    data[key] = value
    // Valor manual pela sourceKey tambem alimenta as tags mapeadas para ela.
    for (const binding of bindings) {
      if (binding.sourceKey === key && binding.tag !== key && !(binding.tag in manualValues)) {
        data[binding.tag] = value
      }
    }
  }

  return data
}

/**
 * Tags do modelo sem valor nos dados finais. Nao depende do nullGetter do
 * render: contexto canonico traz '' para campo vazio, e '' nao dispara o
 * nullGetter, entao a conferencia e feita aqui, tag a tag.
 *
 * `optionalTags`: tags cujo vazio e legitimo neste documento (ex.:
 * representacao.frase de cliente adulto, responsavel2 sem guarda
 * compartilhada).
 *
 * Obs.: `is_required` do binding NAO vira opt-out aqui. A rota de versoes
 * grava false por padrao, entao tratar false como opcional desligaria o
 * checklist inteiro. Tag sem valor e pendencia; quem nao quer o campo tira
 * a tag do modelo ou preenche valor manual na conferencia.
 */
export function missingTemplateTags(input: {
  tags: string[]
  data: Record<string, string>
  bindings?: TemplateBinding[]
  optionalTags?: ReadonlySet<string>
}): string[] {
  return input.tags
    .filter((tag) => {
      if (input.optionalTags?.has(tag)) return false
      return !String(input.data[tag] ?? '').trim()
    })
    .sort()
}

/** Tag que nao e do catalogo, nao tem binding e nao recebeu valor manual. */
export function unmappedTemplateTags(input: {
  tags: string[]
  bindings?: TemplateBinding[]
  manualValues?: Record<string, string>
}): string[] {
  const bound = new Set(
    (input.bindings ?? [])
      .filter((binding) => binding.sourceKey || binding.kind === 'fixed' || binding.kind === 'manual')
      .map((binding) => binding.tag)
  )
  return input.tags
    .filter(
      (tag) =>
        !CATALOG_BY_SOURCE.has(tag) && !ehVariavelDeArea(tag) && !bound.has(tag) && !(tag in (input.manualValues ?? {}))
    )
    .sort()
}
