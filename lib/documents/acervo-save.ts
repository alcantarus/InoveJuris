// Salvamento automatico do documento gerado no Acervo (Google Drive),
// feito pelo servidor: pasta do cliente, nome "Tipo - Nome do Cliente.ext",
// duplicidade com sufixo (2)/(3) sem sobrescrever, indice `files` gravado
// na mesma operacao logica.
//
// Idempotencia: quem chama aloca o nome final ANTES do upload e o persiste
// no registro do documento gerado. Se o processo cair no meio, o retry
// procura esse nome exato no indice e reaproveita o arquivo em vez de
// enviar outro.

import { createHash, randomUUID } from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { ensureFolderPath, trashOnDrive, uploadToDrive } from '@/lib/files/drive'
import { sanitizeSegment } from '@/lib/files/path'
import {
  resolveGoogleAcervoDrive,
  type ResolvedGoogleAcervoDrive,
} from '@/lib/google/acervo-drive'
import { GoogleConnectionError } from '@/lib/google/connection'
import {
  documentoGeradoDocType,
  documentosGeradosRoute,
  MSG_DOCUMENTOS_GERADOS_SEM_CONEXAO,
} from '@/lib/google/routine-switch'
import { DocumentTemplateError } from './types'

export type GeneratedFileFormat = 'docx' | 'pdf'

export const PDF_MIME = 'application/pdf'

/** Nome sugerido sem extensao: "Tipo - Nome do Cliente". */
export function suggestDocumentFileName(templateName: string, clientName: string): string {
  const tipo = sanitizeSegment(templateName || 'Documento', 70)
  const cliente = sanitizeSegment(clientName || 'Cliente', 70)
  return `${tipo === 'sem-nome' ? 'Documento' : tipo} - ${cliente === 'sem-nome' ? 'Cliente' : cliente}`
}

/** Nome pedido pelo usuario -> base limpa, sem caminho e sem extensao. */
export function normalizeRequestedFileName(
  requested: string | null | undefined,
  fallbackBase: string
): string {
  const raw = String(requested ?? '')
    .split(/[\\/]/)
    .pop()!
    .replace(/\.(docx|pdf)$/i, '')
    .trim()
  if (!raw) return fallbackBase
  const clean = sanitizeSegment(raw, 140)
  return clean === 'sem-nome' ? fallbackBase : clean
}

export function withExtension(baseName: string, format: GeneratedFileFormat): string {
  return `${baseName}.${format}`
}

/**
 * Primeiro nome livre: "Nome.docx", "Nome (2).docx", "Nome (3).docx"...
 * Comparacao sem diferenciar maiusculas (Drive/Windows tratam igual).
 */
export function dedupeFileName(fileName: string, existingNames: Iterable<string>): string {
  const taken = new Set([...existingNames].map((name) => name.toLowerCase()))
  if (!taken.has(fileName.toLowerCase())) return fileName
  const dot = fileName.lastIndexOf('.')
  const base = dot > 0 ? fileName.slice(0, dot) : fileName
  const ext = dot > 0 ? fileName.slice(dot) : ''
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base} (${suffix})${ext}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  return `${base} (${Date.now()})${ext}`
}

export interface SaveToAcervoInput {
  organizationId: string
  environment: string
  organizationName: string
  clientId: number
  clientName: string
  /** Nome final ja alocado (com extensao), unico na pasta do cliente. */
  fileName: string
  format: GeneratedFileFormat
  mime: string
  buffer: Buffer
  /** Legado de chamada: o marcador de origem é decidido no servidor. */
  documentType?: string | null
  uploadedBy: number
}

export interface SavedAcervoFile {
  acervoFileId: string
  fileName: string
  sha256: string
  size: number
  /** Rota interna com permissao checada; nunca link direto do Drive. */
  downloadPath: string
}

export type SaveToAcervoFn = (input: SaveToAcervoInput) => Promise<SavedAcervoFile>

/** Nomes ja indexados na pasta de Documentos do cliente (org+ambiente). */
export async function listClientAcervoNames(input: {
  organizationId: string
  environment: string
  clientId: number
  admin?: ReturnType<typeof createServiceRoleClient>
}): Promise<string[]> {
  const admin = input.admin ?? createServiceRoleClient()
  const { data, error } = await admin
    .from('files')
    .select('name')
    .eq('organization_id', input.organizationId)
    .eq('environment', input.environment)
    .eq('module', 'documentos')
    .eq('client_id', input.clientId)
    .eq('status', 'active')
    .limit(1000)
  if (error) {
    throw new DocumentTemplateError('Não foi possível consultar o Acervo do cliente.', [
      { level: 'error', code: 'ACERVO_QUERY_FAILED', message: 'Não foi possível consultar o Acervo do cliente.' },
    ])
  }
  return (data ?? []).map((row: { name: string }) => String(row.name))
}

/** Arquivo ja indexado com esse nome exato na pasta do cliente, se houver. */
export async function findClientAcervoFileByName(input: {
  organizationId: string
  environment: string
  clientId: number
  fileName: string
  admin?: ReturnType<typeof createServiceRoleClient>
}): Promise<{ id: string; name: string; sha256: string } | null> {
  const admin = input.admin ?? createServiceRoleClient()
  const { data } = await admin
    .from('files')
    .select('id, name, sha256')
    .eq('organization_id', input.organizationId)
    .eq('environment', input.environment)
    .eq('module', 'documentos')
    .eq('client_id', input.clientId)
    .eq('status', 'active')
    .eq('name', input.fileName)
    .limit(1)
    .maybeSingle()
  return data ? { id: String(data.id), name: String(data.name), sha256: String(data.sha256) } : null
}

/**
 * Envia o buffer ao Drive na pasta do cliente e indexa em `files`.
 * Se a indexacao falhar depois do upload, manda o arquivo para a lixeira do
 * Drive para nao deixar orfao fora do indice.
 */
export const saveGeneratedToAcervo: SaveToAcervoFn = async (input) => {
  const admin = createServiceRoleClient()
  let destino: ResolvedGoogleAcervoDrive
  try {
    destino = await resolveGoogleAcervoDrive({
      route: documentosGeradosRoute({
        environment: input.environment as 'production' | 'test',
        organizationId: input.organizationId,
      }),
      environment: input.environment,
      organizationId: input.organizationId,
      organizationName: input.organizationName,
      module: 'documentos',
      clientName: input.clientName,
      clientId: input.clientId,
      actorId: input.uploadedBy,
      blockedMessage: MSG_DOCUMENTOS_GERADOS_SEM_CONEXAO,
    })
  } catch (error) {
    if (error instanceof GoogleConnectionError) {
      throw new DocumentTemplateError(error.message, [
        { level: 'error', code: error.code.toUpperCase(), message: error.message },
      ])
    }
    throw error
  }
  const token = destino.token
  const { folderId } = await ensureFolderPath(
    { clientEmail: '', privateKey: '', rootFolderId: destino.rootFolderId },
    destino.segments,
    token,
    undefined,
    {
      organizationSegmentIndex: destino.organizationSegmentIndex,
      organizationId: input.organizationId,
      markerSeed: destino.markerSeed,
      folderCache: destino.folderCache,
    }
  )

  const uploaded = await uploadToDrive(
    { folderId, name: input.fileName, mime: input.mime, buffer: input.buffer },
    token
  )

  const fileId = randomUUID()
  const sha256 = createHash('sha256').update(input.buffer).digest('hex')
  const { error } = await admin.from('files').insert({
    id: fileId,
    organization_id: input.organizationId,
    // Ambiente da sessao (homologacao = 'test'), igual ao resto do modulo.
    // A rota manual /api/files usa organizations.is_demo; divergencia
    // documentada em docs/DOCUMENTOS-LOTE-ACERVO-20261216.md.
    environment: input.environment,
    module: 'documentos',
    document_type: documentoGeradoDocType(destino.route),
    client_id: input.clientId,
    name: input.fileName,
    mime: input.mime,
    size: input.buffer.length,
    sha256,
    drive_file_id: uploaded.id,
    drive_folder_id: folderId,
    uploaded_by: input.uploadedBy,
  })

  if (error) {
    await trashOnDrive(uploaded.id, token).catch(() => undefined)
    throw new DocumentTemplateError('Não foi possível indexar o arquivo no Acervo.', [
      { level: 'error', code: 'ACERVO_INDEX_FAILED', message: 'Não foi possível indexar o arquivo no Acervo.' },
    ])
  }

  return {
    acervoFileId: fileId,
    fileName: input.fileName,
    sha256,
    size: input.buffer.length,
    downloadPath: `/api/files/${fileId}`,
  }
}
