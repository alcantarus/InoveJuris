// Modelo-semente: gera um DOCX inicial com as tags do catalogo ja posicionadas.
// Sem dependencia nova: monta o OpenXML minimo com PizZip.

import PizZip from 'pizzip'
import { CATALOG_BY_SOURCE } from './catalog'
import { DocumentTemplateError } from './types'

interface SeedBlock {
  kind: 'title' | 'paragraph'
  text: string
}

interface SeedPreset {
  key: string
  title: string
  description: string
  blocks: SeedBlock[]
}

const PRESETS: Record<string, SeedPreset> = {
  'contrato-honorarios': {
    key: 'contrato-honorarios',
    title: 'Contrato de Honorarios',
    description: 'Contrato de prestacao de servicos advocaticios com representacao.',
    blocks: [
      { kind: 'title', text: 'CONTRATO DE PRESTACAO DE SERVICOS ADVOCATICIOS' },
      { kind: 'paragraph', text: 'CONTRATANTE: [[clients.name]], portador(a) do CPF no [[clients.document]], [[clients.nationality]], [[clients.civilStatus]], [[clients.profession]], residente em [[clients.address]], [[clients.addressNumber]], [[clients.neighborhood]], [[clients.city]]/[[clients.uf]].[[representacao.frase]]' },
      { kind: 'paragraph', text: 'OBJETO: prestacao de servicos advocaticios referentes ao processo no [[process.number]], em tramite na [[process.court]].' },
      { kind: 'paragraph', text: 'DO VALOR: o(a) CONTRATANTE pagara o valor de [[contract.contractValue]], em [[contract.installmentsCount]] parcelas.' },
      { kind: 'paragraph', text: 'Local, [[currentDateExt]].' },
      { kind: 'paragraph', text: '_________________________________________\n[[clients.name]]' },
      { kind: 'paragraph', text: '_________________________________________\n[[responsavel.nome]] - [[responsavel.relacao]]' },
    ],
  },
  'procuracao-ad-judicia': {
    key: 'procuracao-ad-judicia',
    title: 'Procuracao Ad Judicia',
    description: 'Instrumento de mandato para representacao em juizo.',
    blocks: [
      { kind: 'title', text: 'PROCURACAO AD JUDICIA ET EXTRA' },
      { kind: 'paragraph', text: 'OUTORGANTE: [[clients.name]], portador(a) do CPF no [[clients.document]], residente em [[clients.address]], [[clients.city]]/[[clients.uf]].[[representacao.frase]]' },
      { kind: 'paragraph', text: 'OUTORGADO: Inove Tecnologia Juridica Ltda., OAB/[[lawyer.ufOab]] no [[lawyer.oab]].' },
      { kind: 'paragraph', text: 'PODERES: representar o(a) outorgante em juizo, foro [[process.comarca]], processo no [[process.number]].' },
      { kind: 'paragraph', text: 'Local, [[currentDateExt]].' },
      { kind: 'paragraph', text: '_________________________________________\n[[clients.name]]' },
      { kind: 'paragraph', text: '_________________________________________\n[[responsavel.nome]] - [[responsavel.relacao]]' },
    ],
  },
}

export function seedPresetKeys(): string[] {
  return Object.keys(PRESETS)
}

function fail(code: string, message: string): never {
  throw new DocumentTemplateError(message, [{ level: 'error', code, message }])
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function filterTags(text: string, allowed: Set<string> | null): string {
  if (!allowed) return text
  return text.replace(/\[\[([^\]]+)\]\]/g, (match, tag: string) =>
    allowed.has(tag.trim()) ? match : ''
  )
}

function paragraphXml(block: SeedBlock): string {
  const text = escapeXml(block.text).replace(/\n/g, '</w:t><w:br/><w:t xml:space="preserve">')
  const align = block.kind === 'title' ? '<w:pPr><w:jc w:val="center"/></w:pPr>' : ''
  const bold = block.kind === 'title' ? '<w:rPr><w:b/></w:rPr>' : ''
  return `<w:p>${align}<w:r>${bold}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
}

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

export function buildSeedDocx(input: { preset: string; fields?: string[] }): { buffer: Buffer; title: string } {
  const preset = PRESETS[input.preset]
  if (!preset) fail('UNKNOWN_PRESET', `Preset desconhecido: ${input.preset}`)

  const fields = input.fields ?? []
  if (fields.length > 100) fail('TOO_MANY_FIELDS', 'Campos demais no modelo-semente.')
  for (const field of fields) {
    if (!CATALOG_BY_SOURCE.has(field)) fail('UNKNOWN_FIELD', `Campo fora do catalogo: ${field}`)
  }

  const allowed = fields.length > 0 ? new Set(fields) : null
  const body = preset.blocks
    .map((block) => ({ ...block, text: filterTags(block.text, allowed) }))
    .filter((block) => block.kind === 'title' || /\[\[[^\]]+\]\]/.test(block.text))
    .map(paragraphXml)
    .join('')

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`

  const zip = new PizZip()
  zip.file('[Content_Types].xml', CONTENT_TYPES)
  zip.file('_rels/.rels', ROOT_RELS)
  zip.file('word/document.xml', document)

  return {
    buffer: zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer,
    title: preset.title,
  }
}
