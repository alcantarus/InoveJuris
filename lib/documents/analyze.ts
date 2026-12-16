// Analise de modelo .docx no servidor: valida, normaliza e extrai as tags.
// Substitui a leitura feita no navegador em app/documentos/page.tsx.

import PizZip from 'pizzip'
import Docxtemplater from 'docxtemplater'
import { assertSafeDocxBuffer } from './zip'
import { canonicalizeTemplateZip } from './normalize'
import { issuesFromError } from './types'
import type { DocumentIssue, TemplateAnalysis, TemplateStats } from './types'

export const DEFAULT_DELIMITERS = { start: '[[', end: ']]' }

export interface CanonicalTemplate {
  normalized: Buffer
  changedParts: string[]
  stats: TemplateStats
}

/** Valida e devolve o DOCX canonico (tags quebradas reunidas). */
export function canonicalizeTemplate(buffer: Buffer): CanonicalTemplate {
  const stats = assertSafeDocxBuffer(buffer)

  const zip = new PizZip(buffer)
  const changedParts = canonicalizeTemplateZip(zip)

  const normalized = zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer

  return { normalized, changedParts, stats }
}

/** Tags do documento, cabecalhos e rodapes (Docxtemplater >= 3.62). */
interface DocxTagsResult {
  document?: { tags?: Record<string, unknown> }
  headers?: Array<{ tags?: Record<string, unknown> }>
  footers?: Array<{ tags?: Record<string, unknown> }>
}

export function collectTemplateTags(doc: Docxtemplater): string[] {
  // getTags existe no runtime, mas nao nos tipos publicados do pacote.
  const result = (doc as Docxtemplater & { getTags: () => DocxTagsResult }).getTags()

  const tags = new Set<string>()
  const add = (entry?: { tags?: Record<string, unknown> }) => {
    for (const tag of Object.keys(entry?.tags ?? {})) tags.add(tag)
  }

  add(result.document)
  result.headers?.forEach(add)
  result.footers?.forEach(add)

  return [...tags].sort()
}

export function analyzeTemplate(buffer: Buffer): TemplateAnalysis {
  const { normalized, changedParts, stats } = canonicalizeTemplate(buffer)
  const issues: DocumentIssue[] = []
  let tags: string[] = []

  try {
    const doc = new Docxtemplater(new PizZip(normalized), {
      paragraphLoop: true,
      linebreaks: true,
      delimiters: { ...DEFAULT_DELIMITERS },
      nullGetter: () => '',
    })

    tags = collectTemplateTags(doc)
    const text = doc.getFullText()

    if (tags.length === 0) {
      issues.push({
        level: 'warning',
        code: 'NO_TAGS',
        message: 'Nenhuma variavel [[...]] foi encontrada no modelo.',
      })
    }

    const withoutDoubleBrackets = text.replace(/\[\[[^\]]+\]\]/g, '')
    if (/\[[^\[\]]+\]/.test(withoutDoubleBrackets)) {
      issues.push({
        level: 'warning',
        code: 'SINGLE_BRACKETS',
        message: 'Ha colchetes simples no texto. O padrao do sistema e [[variavel]].',
      })
    }
  } catch (error) {
    issues.push(...issuesFromError(error))
  }

  if (changedParts.length > 0) {
    issues.push({
      level: 'warning',
      code: 'TEMPLATE_NORMALIZED',
      message: `Tags quebradas pelo Word foram reunidas em: ${changedParts.join(', ')}.`,
    })
  }

  return { tags, issues, normalized, stats }
}
