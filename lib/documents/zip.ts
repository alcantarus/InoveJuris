// Validacao defensiva do DOCX antes de descompactar/processar.
//
// O arquivo vem de upload, entao tratamos como entrada nao confiavel:
//  - limite de tamanho e de numero de entradas;
//  - limite de tamanho descomprimido (zip bomb);
//  - rejeicao de macros e de caminhos com traversal.

import PizZip from 'pizzip'
import { DocumentTemplateError } from './types'
import type { TemplateStats } from './types'

export const MAX_TEMPLATE_BYTES = 10 * 1024 * 1024
export const MAX_ZIP_ENTRIES = 200
export const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
export const MAX_ENTRY_UNCOMPRESSED_BYTES = 20 * 1024 * 1024

interface ZipFileLike {
  dir?: boolean
  _data?: { uncompressedSize?: number }
  asUint8Array: () => Uint8Array
}

function fail(code: string, message: string): never {
  throw new DocumentTemplateError(message, [{ level: 'error', code, message }])
}

export function assertSafeDocxBuffer(input: Buffer): TemplateStats {
  if (!Buffer.isBuffer(input) || input.length === 0) {
    fail('EMPTY_FILE', 'Arquivo vazio.')
  }
  if (input.length > MAX_TEMPLATE_BYTES) {
    fail('FILE_TOO_LARGE', 'Arquivo maior que o limite de 10 MB.')
  }

  const isZip = input[0] === 0x50 && input[1] === 0x4b && input[2] === 0x03 && input[3] === 0x04
  if (!isZip) {
    fail('INVALID_DOCX', 'O arquivo nao e um .docx valido.')
  }

  let zip: PizZip
  try {
    zip = new PizZip(input)
  } catch {
    fail('INVALID_DOCX', 'Nao foi possivel ler o arquivo .docx.')
  }

  const names = Object.keys(zip.files)
  if (names.length > MAX_ZIP_ENTRIES) {
    fail('TOO_MANY_ENTRIES', 'O arquivo contem entradas demais para ser um modelo.')
  }

  const contentTypes = zip.file('[Content_Types].xml')?.asText() ?? ''
  if (/macroEnabled/i.test(contentTypes)) {
    fail('MACRO_NOT_ALLOWED', 'Modelos com macro (.docm) nao sao aceitos. Salve como .docx.')
  }

  let total = 0
  for (const name of names) {
    if (name.startsWith('/') || name.includes('..') || name.includes('\\')) {
      fail('INVALID_ENTRY_NAME', `Entrada invalida no arquivo: ${name}`)
    }

    const file = zip.files[name] as unknown as ZipFileLike
    if (file.dir) continue

    if (/vbaProject\.bin$/i.test(name)) {
      fail('MACRO_NOT_ALLOWED', 'Modelos com macro (.docm) nao sao aceitos. Salve como .docx.')
    }

    const size =
      typeof file._data?.uncompressedSize === 'number'
        ? file._data.uncompressedSize
        : file.asUint8Array().length

    if (size > MAX_ENTRY_UNCOMPRESSED_BYTES) {
      fail('ENTRY_TOO_LARGE', `A entrada ${name} e grande demais.`)
    }

    total += size
    if (total > MAX_UNCOMPRESSED_BYTES) {
      fail('UNCOMPRESSED_TOO_LARGE', 'O conteudo descomprimido excede o limite seguro.')
    }
  }

  return { bytes: input.length, entries: names.length, uncompressedBytes: total }
}
