// Normalizacao do XML do DOCX antes da renderizacao.
//
// O Word costuma quebrar uma tag em varios "runs" (pedacos de texto), as vezes
// com tags de formatacao no meio: [[  vira [ </w:t></w:r><w:r><w:t> [.
// Aqui reunimos esses pedacos para o Docxtemplater enxergar a tag inteira.
//
// Limite importante: nunca reunimos atraves de fronteiras de bloco
// (paragrafo, celula, linha ou tabela), para nao juntar texto de lugares
// diferentes do documento.

import PizZip from 'pizzip'

const NOISE = /<w:(proofErr|lastRenderedPageBreak)\b[^>]*\/>/g

const BLOCK_BOUNDARY = /<\/?w:(p|tc|tr|tbl|sectPr|body)\b/

export function normalizeDocxXml(xml: string): string {
  let result = xml.replace(NOISE, '')

  let previous = ''
  while (previous !== result) {
    previous = result

    result = result.replace(/\[((?:<[^>]+>|\s)+)\[/g, (match, between: string) =>
      BLOCK_BOUNDARY.test(between) ? match : '[['
    )
    result = result.replace(/\]((?:<[^>]+>|\s)+)\]/g, (match, between: string) =>
      BLOCK_BOUNDARY.test(between) ? match : ']]'
    )
  }

  // Colchetes repetidos ([[[[ -> [[) tambem confundem o parser.
  return result.replace(/\[\[+/g, '[[').replace(/\]\]+/g, ']]')
}

/** Normaliza todos os XMLs do documento e devolve os que mudaram. */
export function canonicalizeTemplateZip(zip: PizZip): string[] {
  const changed: string[] = []

  for (const name of Object.keys(zip.files)) {
    if (!/^word\/.*\.xml$/i.test(name)) continue

    const file = zip.file(name)
    if (!file) continue

    const before = file.asText()
    const after = normalizeDocxXml(before)

    if (after !== before) {
      zip.file(name, after)
      changed.push(name)
    }
  }

  return changed
}
