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

export interface MatrixItem {
  key: string
  templateId: string
  templateName: string
  clientId: number
  clientName: string
  extras: ClientExtras
  manualValues: Record<string, string>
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
  savesToRegistry?: boolean
}

/** Pendências que a pessoa pode completar na hora (têm campo). */
export function fillablePendencies(pendencies: Pendency[]): Pendency[] {
  return pendencies.filter((pendency) => Boolean(pendency.field))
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
