// Conversao DOCX -> PDF desacoplada da implantacao.
//
// O padrao e Noop: o sistema entrega DOCX e a previa HTML. Quando houver um
// servico de conversao (Gotenberg/LibreOffice), basta configurar GOTENBERG_URL.
// A Vercel nao roda LibreOffice, por isso o servico fica fora dela.

import { DocumentTemplateError } from './types'
import { DOCX_MIME } from './render'

export interface DocumentConverter {
  readonly name: string
  toPdf(input: { docx: Buffer; fileName: string }): Promise<Buffer>
}

function pdfError(code: string, message: string): never {
  throw new DocumentTemplateError(message, [{ level: 'error', code, message }])
}

export class NoopDocumentConverter implements DocumentConverter {
  readonly name = 'noop'

  async toPdf(_input: { docx: Buffer; fileName: string }): Promise<Buffer> {
    pdfError('PDF_NOT_CONFIGURED', 'PDF indisponível: conversor não configurado (GOTENBERG_URL ausente).')
  }
}

export class GotenbergDocumentConverter implements DocumentConverter {
  readonly name = 'gotenberg'

  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  async toPdf(input: { docx: Buffer; fileName: string }): Promise<Buffer> {
    const form = new FormData()
    const name = input.fileName.toLowerCase().endsWith('.docx') ? input.fileName : `${input.fileName}.docx`
    form.append('files', new Blob([new Uint8Array(input.docx)], { type: DOCX_MIME }), name)

    const response = await this.fetchImpl(`${this.baseUrl.replace(/\/+$/, '')}/forms/libreoffice/convert`, {
      method: 'POST',
      body: form,
    })

    if (!response.ok) {
      pdfError('PDF_CONVERSION_FAILED', `O servico de conversao respondeu ${response.status}.`)
    }

    return Buffer.from(await response.arrayBuffer())
  }
}

export function converterFromEnv(env: NodeJS.ProcessEnv = process.env): DocumentConverter {
  const url = String(env.GOTENBERG_URL || '').trim()
  return url ? new GotenbergDocumentConverter(url) : new NoopDocumentConverter()
}
