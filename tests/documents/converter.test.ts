import { describe, expect, it, vi } from 'vitest'
import {
  GotenbergDocumentConverter,
  NoopDocumentConverter,
  converterFromEnv,
} from '@/lib/documents/converter'
import { DocumentTemplateError } from '@/lib/documents/types'

describe('conversor de documentos', () => {
  it('usa Noop quando GOTENBERG_URL nao esta configurada', () => {
    expect(converterFromEnv({} as unknown as NodeJS.ProcessEnv).name).toBe('noop')
    expect(converterFromEnv({ GOTENBERG_URL: '' } as unknown as NodeJS.ProcessEnv).name).toBe('noop')
  })

  it('usa Gotenberg quando configurada', () => {
    expect(converterFromEnv({ GOTENBERG_URL: 'http://gotenberg:3000' } as unknown as NodeJS.ProcessEnv).name).toBe('gotenberg')
  })

  it('Noop falha com codigo claro', async () => {
    const converter = new NoopDocumentConverter()
    await expect(converter.toPdf({ docx: Buffer.from('x'), fileName: 'a.docx' })).rejects.toMatchObject({
      issues: [expect.objectContaining({ code: 'PDF_NOT_CONFIGURED' })],
    })
  })

  it('Gotenberg envia o DOCX e devolve o PDF', async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
    const converter = new GotenbergDocumentConverter('http://gotenberg:3000/', fetchMock as unknown as typeof fetch)

    const pdf = await converter.toPdf({ docx: Buffer.from('docx'), fileName: 'contrato' })

    expect([...pdf]).toEqual([1, 2, 3])
    expect(fetchMock).toHaveBeenCalledWith(
      'http://gotenberg:3000/forms/libreoffice/convert',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('Gotenberg mapeia falha HTTP', async () => {
    const fetchMock = vi.fn(async () => new Response('erro', { status: 500 }))
    const converter = new GotenbergDocumentConverter('http://gotenberg:3000', fetchMock as unknown as typeof fetch)

    await expect(converter.toPdf({ docx: Buffer.from('docx'), fileName: 'a.docx' })).rejects.toBeInstanceOf(
      DocumentTemplateError
    )
  })
})
