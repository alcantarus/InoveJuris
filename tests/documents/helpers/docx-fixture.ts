// Gera DOCX minimos para os testes do motor de documentos, sem depender de
// arquivos binarios no repositorio.

import PizZip from 'pizzip'

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

const DOCUMENT_OPEN = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>`
const DOCUMENT_CLOSE = `</w:body></w:document>`

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function paragraph(text: string): string {
  return `<w:p><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`
}

/** Um paragrafo com varios runs, simulando o Word quebrando a tag. */
export function runs(...parts: string[]): string {
  const content = parts
    .map((part) => `<w:r><w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`)
    .join('')
  return `<w:p>${content}</w:p>`
}

export interface DocxFixtureOptions {
  macro?: boolean
  extra?: Record<string, string>
}

export function buildDocx(bodyXml: string, options: DocxFixtureOptions = {}): Buffer {
  const zip = new PizZip()
  zip.file('[Content_Types].xml', CONTENT_TYPES)
  zip.file('_rels/.rels', ROOT_RELS)
  zip.file('word/document.xml', `${DOCUMENT_OPEN}${bodyXml}${DOCUMENT_CLOSE}`)

  if (options.macro) zip.file('word/vbaProject.bin', Buffer.from('macro-fake'))
  for (const [name, content] of Object.entries(options.extra ?? {})) zip.file(name, content)

  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer
}

export function readDocumentXml(buffer: Buffer): string {
  const file = new PizZip(buffer).file('word/document.xml')
  if (!file) throw new Error('word/document.xml ausente no DOCX de teste')
  return file.asText()
}
