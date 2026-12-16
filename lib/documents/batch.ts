// Checklist (readiness), geracao em lote e reenvio ao Acervo.
// Contrato fixo com o frontend: nao renomear campos.
//
// Item do lote: { templateId, clientId, secondClientId?, processId?,
// contractId?, productId?, lawyerId?, manualValues?, fileName? }
// templateId e o id do modelo; o backend resolve a versao publicada
// (tambem aceita id da versao, por compatibilidade).

import { randomUUID } from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { logAccessAudit } from '@/lib/access-audit'
import type { SessionContext } from '@/lib/server-auth'
import { DocumentTemplateError } from './types'
import {
  ACERVO_META_KEY,
  acervoMetaFromSnapshot,
  createDocumentLoadCache,
  generatePrepared,
  loadTemplateBuffer,
  prepareDocument,
  updateGeneratedAcervoState,
  type AcervoMeta,
  type AcervoStatus,
  type BatchFormat,
  type DocumentServiceDeps,
  type GeneratedFileResult,
  type MinorInfo,
  type Pendency,
  type PreparedDocument,
} from './service'
import { renderTemplate, DOCX_MIME } from './render'
import type { SavedClientField } from './complete-client-data'
import { converterFromEnv } from './converter'
import {
  PDF_MIME,
  dedupeFileName,
  findClientAcervoFileByName,
  listClientAcervoNames,
  saveGeneratedToAcervo,
} from './acervo-save'

export const MAX_BATCH_ITEMS = 100

export interface BatchItemInput {
  templateId: string
  clientId: number
  secondClientId?: number | null
  processId?: number | null
  contractId?: number | null
  productId?: number | null
  lawyerId?: number | null
  manualValues?: Record<string, string>
  confirmedFields?: string[]
  fileName?: string
}

export interface ReadinessItem {
  index: number
  ready: boolean
  pendencies: Pendency[]
  missingTags: string[]
  fileNameSuggestion: string
  minor?: MinorInfo
}

export interface BatchResultItem {
  index: number
  status: 'generated' | 'blocked' | 'error'
  generatedDocumentId?: string
  fileName?: string
  files: GeneratedFileResult[]
  missingTags: string[]
  error?: string
  acervoStatus: AcervoStatus
  /** Campos completados na geração e gravados no cadastro. */
  savedClientData?: SavedClientField[]
}

function intOrNull(value: unknown): number | null | undefined {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : undefined
}

/** Valida a lista de itens do lote; erro de formato e da requisicao inteira. */
export function parseBatchItems(body: unknown): BatchItemInput[] {
  const items = (body as { items?: unknown })?.items
  if (!Array.isArray(items) || items.length === 0) {
    throw new DocumentTemplateError('Informe ao menos um documento para gerar.', [
      { level: 'error', code: 'EMPTY_BATCH', message: 'Informe ao menos um documento para gerar.' },
    ])
  }
  if (items.length > MAX_BATCH_ITEMS) {
    const message = `Limite de ${MAX_BATCH_ITEMS} documentos por lote; divida em lotes menores.`
    throw new DocumentTemplateError(message, [{ level: 'error', code: 'BATCH_TOO_LARGE', message }])
  }

  return items.map((raw, index) => {
    const item = (raw ?? {}) as Record<string, unknown>
    const templateId = typeof item.templateId === 'string' ? item.templateId.trim() : ''
    const clientId = intOrNull(item.clientId)
    const secondClientId = intOrNull(item.secondClientId ?? item.client2Id)
    const processId = intOrNull(item.processId)
    const contractId = intOrNull(item.contractId)
    const productId = intOrNull(item.productId)
    const lawyerId = intOrNull(item.lawyerId)

    if (
      !templateId ||
      !clientId ||
      [secondClientId, processId, contractId, productId, lawyerId].some((id) => id === undefined)
    ) {
      const message = `Item ${index + 1} do lote está inválido (modelo/cliente/identificadores).`
      throw new DocumentTemplateError(message, [
        { level: 'error', code: 'INVALID_BATCH_ITEM', message },
      ])
    }

    return {
      templateId,
      clientId,
      secondClientId,
      processId,
      contractId,
      productId,
      lawyerId,
      manualValues:
        item.manualValues && typeof item.manualValues === 'object' && !Array.isArray(item.manualValues)
          ? (item.manualValues as Record<string, string>)
          : undefined,
      confirmedFields: Array.isArray(item.confirmedFields)
        ? item.confirmedFields.filter((field): field is string => typeof field === 'string')
        : undefined,
      fileName: typeof item.fileName === 'string' ? item.fileName.slice(0, 160) : undefined,
    }
  })
}

function toGenerateInput(item: BatchItemInput) {
  return {
    templateId: item.templateId,
    clientId: item.clientId,
    secondClientId: item.secondClientId,
    processId: item.processId,
    contractId: item.contractId,
    productId: item.productId,
    lawyerId: item.lawyerId,
    manualValues: item.manualValues,
    confirmedFields: item.confirmedFields,
    fileName: item.fileName,
  }
}

export async function checkReadiness(
  ctx: SessionContext,
  items: BatchItemInput[],
  deps: DocumentServiceDeps = {}
): Promise<{ items: ReadinessItem[] }> {
  const cache = deps.cache ?? createDocumentLoadCache()
  const prepared = await prepareAll(ctx, items, { ...deps, cache })
  return {
    items: prepared.map((entry, index) => ({
      index,
      ready: entry.pendencies.length === 0,
      pendencies: entry.pendencies,
      missingTags: entry.missingTags,
      fileNameSuggestion: entry.fileNameSuggestion,
      ...(entry.minor ? { minor: entry.minor } : {}),
    })),
  }
}

async function prepareAll(
  ctx: SessionContext,
  items: BatchItemInput[],
  deps: DocumentServiceDeps
): Promise<PreparedDocument[]> {
  const results: PreparedDocument[] = []
  // Sequencial com cache: a matriz repete modelo/cliente, e sequencial evita
  // tempestade de consultas/Drive. Ordem dos itens e preservada.
  for (const item of items) {
    results.push(await prepareDocument(ctx, toGenerateInput(item), deps))
  }
  return results
}

export async function generateBatch(
  ctx: SessionContext,
  input: { items: BatchItemInput[]; format: BatchFormat; saveToAcervo: boolean },
  deps: DocumentServiceDeps = {}
): Promise<{ batchId: string; results: BatchResultItem[] }> {
  const batchId = randomUUID()
  const cache = deps.cache ?? createDocumentLoadCache()
  const scopedDeps = { ...deps, cache }
  const prepared = await prepareAll(ctx, input.items, scopedDeps)
  const allocatedNames = new Set<string>()
  const results: BatchResultItem[] = []

  for (let index = 0; index < prepared.length; index += 1) {
    const entry = prepared[index]
    const item = input.items[index]

    // Lote nao gera em branco silencioso: pendencia bloqueia o item.
    if (entry.pendencies.length > 0) {
      results.push({
        index,
        status: 'blocked',
        files: [],
        missingTags: entry.missingTags,
        error: entry.pendencies[0].message,
        acervoStatus: 'skipped',
      })
      continue
    }

    try {
      const generated = await generatePrepared(ctx, entry, {
        format: input.format,
        saveToAcervo: input.saveToAcervo,
        fileName: item.fileName,
        batchId,
        allocatedNames,
        deps: scopedDeps,
      })

      const pdfOnlyFailed =
        input.format === 'pdf' && generated.files.length === 0 && generated.error
      results.push({
        index,
        status: pdfOnlyFailed ? 'error' : 'generated',
        generatedDocumentId: generated.documentId,
        fileName: generated.fileName,
        files: generated.files,
        missingTags: generated.missingTags,
        ...(generated.error ? { error: generated.error } : {}),
        acervoStatus: pdfOnlyFailed ? 'skipped' : generated.acervoStatus,
        ...(generated.savedClientData?.length
          ? { savedClientData: generated.savedClientData }
          : {}),
      })
    } catch (error) {
      results.push({
        index,
        status: 'error',
        files: [],
        missingTags: entry.missingTags,
        error:
          error instanceof DocumentTemplateError
            ? error.message
            : 'Falha ao gerar o documento.',
        acervoStatus: 'skipped',
      })
    }
  }

  return { batchId, results }
}

/**
 * Reenvia ao Acervo um documento gerado que ficou pendente. Idempotente:
 * arquivo ja indexado com o nome alocado e reaproveitado, sem duplicar no
 * Drive. O buffer e reemitido do snapshot gravado na geracao.
 */
export async function retryAcervoSave(
  ctx: SessionContext,
  generatedDocumentId: string,
  deps: DocumentServiceDeps = {}
): Promise<BatchResultItem> {
  if (!ctx.organizationId) {
    throw new DocumentTemplateError('Sessão sem organização ativa.', [
      { level: 'error', code: 'ORG_REQUIRED', message: 'Sessão sem organização ativa.' },
    ])
  }
  const admin = deps.admin ?? createServiceRoleClient()
  const organizationId = ctx.organizationId

  const { data: row } = await admin
    .from('generated_documents')
    .select('*')
    .eq('id', generatedDocumentId)
    .eq('organization_id', organizationId)
    .eq('environment', ctx.environment)
    .maybeSingle()
  if (!row) {
    throw new DocumentTemplateError('Documento não encontrado.', [
      { level: 'error', code: 'DOCUMENT_NOT_FOUND', message: 'Documento não encontrado.' },
    ])
  }

  const snapshot = (row.data_snapshot ?? {}) as Record<string, unknown>
  const meta: AcervoMeta =
    acervoMetaFromSnapshot(snapshot) ?? {
      v: 1,
      batchId: (row.batch_id as string) ?? null,
      format: ((row.output_format as BatchFormat) ?? 'docx') as BatchFormat,
      saveToAcervo: true,
      acervoStatus: 'pending',
      allocated: false,
      fileName: String(row.file_name ?? 'Documento'),
      files: [
        {
          format: 'docx',
          fileName: `${String(row.file_name ?? 'Documento')}.docx`,
          acervoFileId: (row.acervo_file_id as string) ?? null,
          sha256: (row.sha256 as string) ?? null,
        },
      ],
    }

  const clientId = Number(row.client_id)
  const { data: client } = await admin
    .from('clients')
    .select('id, name')
    .eq('id', clientId)
    .eq('organization_id', organizationId)
    .eq('environment', ctx.environment)
    .maybeSingle()
  if (!client) {
    throw new DocumentTemplateError('Cliente do documento não encontrado.', [
      { level: 'error', code: 'CLIENT_NOT_FOUND', message: 'Cliente do documento não encontrado.' },
    ])
  }

  const { data: version } = await admin
    .from('document_template_versions')
    .select('id, template_id, version, storage_path, sha256, status')
    .eq('id', row.template_version_id)
    .eq('organization_id', organizationId)
    .eq('environment', ctx.environment)
    .maybeSingle()
  if (!version) {
    throw new DocumentTemplateError('Versão do documento não encontrada.', [
      { level: 'error', code: 'TEMPLATE_NOT_FOUND', message: 'Versão do documento não encontrada.' },
    ])
  }

  const { data: org } = await admin
    .from('organizations')
    .select('id, name')
    .eq('id', organizationId)
    .maybeSingle()

  // Buffers reemitidos do snapshot (sem o meta interno).
  const { [ACERVO_META_KEY]: _meta, ...renderData } = snapshot
  let docxBuffer: Buffer | null = null
  let pdfBuffer: Buffer | null = null
  let pdfError: string | null = null

  async function ensureDocx(): Promise<Buffer> {
    if (docxBuffer) return docxBuffer
    const loaded = await loadTemplateBuffer(ctx, version as any, deps)
    docxBuffer = renderTemplate({ template: loaded.buffer, data: renderData }).buffer
    return docxBuffer
  }

  const files: GeneratedFileResult[] = []
  let saveError: string | null = null
  const allocatedNames = new Set<string>()

  for (const metaFile of meta.files) {
    // Ja salvo: devolve o existente, sem tocar no Drive.
    if (metaFile.acervoFileId) {
      files.push({
        format: metaFile.format,
        fileName: metaFile.fileName,
        acervoFileId: metaFile.acervoFileId,
        driveUrl: null,
        downloadPath: `/api/files/${metaFile.acervoFileId}`,
      })
      continue
    }

    // Nome alocado na geracao ja indexado = upload anterior deu certo e so a
    // confirmacao se perdeu. Reaproveita (idempotente por nome+cliente).
    if (meta.allocated) {
      const existing = await findClientAcervoFileByName({
        organizationId,
        environment: ctx.environment,
        clientId,
        fileName: metaFile.fileName,
        admin,
      })
      if (existing) {
        metaFile.acervoFileId = existing.id
        files.push({
          format: metaFile.format,
          fileName: existing.name,
          acervoFileId: existing.id,
          driveUrl: null,
          downloadPath: `/api/files/${existing.id}`,
        })
        continue
      }
    } else {
      // Nome nao foi alocado contra o indice: aloca agora, sem sobrescrever.
      const existingNames = await listClientAcervoNames({
        organizationId,
        environment: ctx.environment,
        clientId,
        admin,
      }).catch(() => [] as string[])
      metaFile.fileName = dedupeFileName(metaFile.fileName, [
        ...existingNames,
        ...allocatedNames,
      ])
      allocatedNames.add(metaFile.fileName)
      meta.allocated = true
    }

    try {
      let buffer: Buffer
      if (metaFile.format === 'docx') {
        buffer = await ensureDocx()
      } else {
        if (!pdfBuffer) {
          const converter = deps.converter ?? converterFromEnv()
          pdfBuffer = await converter.toPdf({
            docx: await ensureDocx(),
            fileName: metaFile.fileName.replace(/\.pdf$/i, '.docx'),
          })
        }
        buffer = pdfBuffer
      }

      const save = deps.saveToAcervo ?? saveGeneratedToAcervo
      const saved = await save({
        organizationId,
        environment: ctx.environment,
        organizationName: String(org?.name ?? organizationId),
        clientId,
        clientName: String(client.name ?? 'Cliente'),
        fileName: metaFile.fileName,
        format: metaFile.format,
        mime: metaFile.format === 'docx' ? DOCX_MIME : PDF_MIME,
        buffer,
        documentType: null,
        uploadedBy: ctx.userId,
      })
      metaFile.acervoFileId = saved.acervoFileId
      metaFile.fileName = saved.fileName
      files.push({
        format: metaFile.format,
        fileName: saved.fileName,
        acervoFileId: saved.acervoFileId,
        driveUrl: null,
        downloadPath: saved.downloadPath,
      })
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Não foi possível salvar no Acervo.'
      if (metaFile.format === 'pdf') pdfError = message
      else saveError = message
      files.push({
        format: metaFile.format,
        fileName: metaFile.fileName,
        acervoFileId: null,
        driveUrl: null,
        downloadPath: `/api/documents/generated/${generatedDocumentId}/download?format=${metaFile.format}`,
      })
    }
  }

  meta.saveToAcervo = true
  meta.acervoStatus = meta.files.every((file) => file.acervoFileId) ? 'saved' : 'pending'
  snapshot[ACERVO_META_KEY] = meta
  await updateGeneratedAcervoState(admin, {
    documentId: generatedDocumentId,
    organizationId,
    environment: ctx.environment,
    meta,
    snapshot,
  })

  await logAccessAudit({
    action: 'DOCUMENT_ACERVO_RETRY',
    resource: 'generated_documents',
    resourceId: generatedDocumentId,
    actorId: ctx.userId,
    environment: ctx.environment,
    organizationId,
    ok: meta.acervoStatus === 'saved',
    meta: { acervo_status: meta.acervoStatus, batch_id: meta.batchId },
  })

  return {
    index: 0,
    status: meta.acervoStatus === 'saved' ? 'generated' : 'error',
    generatedDocumentId,
    fileName: meta.files.find((file) => file.format === 'docx')?.fileName ?? meta.fileName,
    files,
    missingTags: Array.isArray(row.missing_tags) ? (row.missing_tags as string[]) : [],
    ...(saveError ?? pdfError ? { error: (saveError ?? pdfError) as string } : {}),
    acervoStatus: meta.acervoStatus,
  }
}
