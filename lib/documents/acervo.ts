// Carrega o binario do modelo a partir do Acervo (Google Drive), com
// verificacao de integridade. Somente servidor.

import { createHash } from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { downloadFromDrive } from '@/lib/files/drive'
import { googleTokenForIndexedFile } from '@/lib/google/acervo-drive'
import { GoogleConnectionError } from '@/lib/google/connection'
import { MSG_MODELOS_VERSOES_SEM_CONEXAO } from '@/lib/google/routine-switch'
import { DocumentTemplateError } from './types'

export const DRIVE_PREFIX = 'drive://'

const DRIVE_ID_RE =
  /^drive:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

export interface AcervoFileRow {
  id: string
  organization_id: string
  environment: string
  name: string
  mime: string
  size: number
  sha256: string
  drive_file_id: string
  status: string
  module?: string | null
  document_type?: string | null
  client_id?: number | string | null
}

export interface LoadedTemplate {
  buffer: Buffer
  sha256: string
  name: string
  mime: string
  fileId: string
}

function fail(code: string, message: string): never {
  throw new DocumentTemplateError(message, [{ level: 'error', code, message }])
}

/** Extrai o id do indice de arquivos de um caminho drive://. */
export function driveFileId(storagePath: string): string | null {
  const match = String(storagePath || '').trim().match(DRIVE_ID_RE)
  return match ? match[1] : null
}

/** Calcula o SHA-256 e compara com o esperado (quando houver). */
export function verifyTemplateHash(buffer: Buffer, expected: string | null | undefined): string {
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  if (expected && sha256 !== expected) {
    fail(
      'INTEGRITY_MISMATCH',
      'O arquivo do modelo nao corresponde ao hash registrado. Ele pode ter sido alterado.'
    )
  }
  return sha256
}

export async function loadTemplateFromAcervo(input: {
  storagePath: string
  organizationId: string
  environment: string
  expectedSha256?: string | null
}): Promise<LoadedTemplate> {
  const fileId = driveFileId(input.storagePath)
  if (!fileId) {
    fail('TEMPLATE_NOT_IN_ACERVO', 'O modelo nao esta no Acervo do Google Drive.')
  }

  const admin = createServiceRoleClient()
  const { data, error } = await admin
    .from('files')
    .select('id, organization_id, environment, name, mime, size, sha256, drive_file_id, status, module, document_type, client_id')
    .eq('id', fileId)
    .maybeSingle()

  if (error) fail('ACERVO_QUERY_FAILED', 'Nao foi possivel consultar o Acervo.')
  if (!data) fail('TEMPLATE_NOT_FOUND', 'Arquivo do modelo nao encontrado.')

  const file = data as AcervoFileRow

  // Mesmo arquivo pode existir em outra organizacao/ambiente: nao vaza.
  if (file.organization_id !== input.organizationId || file.environment !== input.environment) {
    fail('TEMPLATE_NOT_FOUND', 'Arquivo do modelo nao encontrado.')
  }
  if (file.status !== 'active') {
    fail('TEMPLATE_UNAVAILABLE', 'Arquivo do modelo indisponivel no Acervo.')
  }

  let token: string
  try {
    token = await googleTokenForIndexedFile(file, MSG_MODELOS_VERSOES_SEM_CONEXAO)
  } catch (error) {
    if (error instanceof GoogleConnectionError) {
      fail(error.code.toUpperCase(), error.message)
    }
    throw error
  }
  const response = await downloadFromDrive(file.drive_file_id, token)
  const buffer = Buffer.from(await response.arrayBuffer())

  const sha256 = verifyTemplateHash(buffer, file.sha256)
  verifyTemplateHash(buffer, input.expectedSha256)

  return { buffer, sha256, name: file.name, mime: file.mime, fileId: file.id }
}
