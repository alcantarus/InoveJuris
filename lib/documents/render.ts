// Renderizacao do modelo no servidor. Entrada e saida sao .docx reais:
// toda a formatacao do Word (estilos, tabelas, cabecalhos) e preservada.

import PizZip from 'pizzip'
import Docxtemplater from 'docxtemplater'
import { DEFAULT_DELIMITERS, canonicalizeTemplate } from './analyze'
import { DocumentTemplateError, issuesFromError } from './types'

export const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export interface RenderTemplateInput {
  template: Buffer
  data: Record<string, unknown>
  delimiters?: { start: string; end: string }
}

export interface RenderTemplateResult {
  buffer: Buffer
  /** Tags pedidas pelo modelo que nao tinham valor no contexto. */
  missingTags: string[]
}

export function renderTemplate(input: RenderTemplateInput): RenderTemplateResult {
  const { normalized } = canonicalizeTemplate(input.template)
  const missing = new Set<string>()

  let doc: Docxtemplater
  try {
    doc = new Docxtemplater(new PizZip(normalized), {
      paragraphLoop: true,
      linebreaks: true,
      delimiters: input.delimiters ?? { ...DEFAULT_DELIMITERS },
      nullGetter: (part: { value?: unknown }) => {
        const tag = typeof part?.value === 'string' ? part.value : ''
        if (tag) missing.add(tag)
        return ''
      },
    })
    doc.render(input.data)
  } catch (error) {
    throw new DocumentTemplateError('Falha ao renderizar o modelo.', issuesFromError(error))
  }

  const buffer = doc.getZip().generate({ type: 'nodebuffer', mimeType: DOCX_MIME }) as Buffer

  return { buffer, missingTags: [...missing].sort() }
}
