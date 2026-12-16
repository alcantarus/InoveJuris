// Servico de geracao: junta versao do modelo, contexto do cliente e Acervo.
// Toda leitura e escopada por organization_id + environment da sessao.

import { createHash } from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { logAccessAudit } from '@/lib/access-audit'
import type { SessionContext } from '@/lib/server-auth'
import { buildDocumentContext, type DocumentRow } from './context'
import { loadTemplateFromAcervo } from './acervo'
import { renderTemplate } from './render'
import { DOCUMENT_CATALOG } from './catalog'
import { formatDateBR } from './format'
import { resolveRepresentation } from './representation'
import { DocumentTemplateError } from './types'

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface GenerateDocumentInput {
  templateVersionId: string
  clientId: number
  client2Id?: number | null
  processId?: number | null
  contractId?: number | null
  productId?: number | null
  lawyerId?: number | null
  overrides?: Record<string, string>
  mode?: 'preview' | 'final'
  referenceDate?: Date
}

export interface GeneratedDocument {
  documentId: string
  buffer: Buffer
  missingTags: string[]
  fileName: string
  templateName: string
  templateVersion: number
  templateSha256: string
  data: Record<string, string>
}

function fail(code: string, message: string): never {
  throw new DocumentTemplateError(message, [{ level: 'error', code, message }])
}

/** Mantem apenas chaves do catalogo, texto e tamanho razoavel. */
export function sanitizeOverrides(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object') return {}
  const allowed = new Set(DOCUMENT_CATALOG.map((variable) => variable.sourceKey))
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!allowed.has(key) || typeof value !== 'string') continue
    result[key] = value.slice(0, 5000)
  }
  return result
}

export function documentFileName(templateName: string, clientName: string, date: Date): string {
  const safe = (text: string) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/gi, '_')
      .replace(/^_+|_+$/g, '')
  const stamp = formatDateBR(date).replace(/\//g, '-')
  return `${safe(templateName) || 'Documento'}_${safe(clientName) || 'Cliente'}_${stamp}.docx`
}

export async function generateDocument(
  ctx: SessionContext,
  input: GenerateDocumentInput
): Promise<GeneratedDocument> {
  if (!ctx.organizationId) fail('ORG_REQUIRED', 'Sessao sem organizacao ativa.')
  if (!UUID_RE.test(String(input.templateVersionId || ''))) {
    fail('INVALID_VERSION', 'Versao de modelo invalida.')
  }
  if (!Number.isInteger(input.clientId) || input.clientId <= 0) {
    fail('INVALID_CLIENT', 'Cliente invalido.')
  }

  const organizationId = ctx.organizationId as string
  const admin = createServiceRoleClient()

  const { data: versionData, error: versionError } = await admin
    .from('document_template_versions')
    .select('id, template_id, version, storage_path, sha256, status, environment, organization_id')
    .eq('id', input.templateVersionId)
    .eq('organization_id', organizationId)
    .eq('environment', ctx.environment)
    .maybeSingle()

  if (versionError) fail('VERSION_QUERY_FAILED', 'Nao foi possivel consultar a versao do modelo.')
  if (!versionData) fail('TEMPLATE_NOT_FOUND', 'Versao de modelo nao encontrada.')
  if (versionData.status !== 'published') fail('TEMPLATE_NOT_PUBLISHED', 'O modelo nao esta publicado.')

  const { data: templateData } = await admin
    .from('document_templates')
    .select('id, name, category, organization_id, environment')
    .eq('id', versionData.template_id)
    .eq('organization_id', organizationId)
    .eq('environment', ctx.environment)
    .maybeSingle()

  if (!templateData) fail('TEMPLATE_NOT_FOUND', 'Modelo nao encontrado.')

  async function loadRow(table: string, id: number | null | undefined): Promise<DocumentRow | null> {
    if (!id) return null
    const { data } = await admin
      .from(table)
      .select('*')
      .eq('id', id)
      .eq('organization_id', organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    return (data as DocumentRow) ?? null
  }

  const [client, client2, processRow, contract, product, lawyer] = await Promise.all([
    loadRow('clients', input.clientId),
    loadRow('clients', input.client2Id),
    loadRow('processes', input.processId),
    loadRow('contracts', input.contractId),
    loadRow('products', input.productId),
    loadRow('lawyers', input.lawyerId),
  ])

  if (!client) fail('CLIENT_NOT_FOUND', 'Cliente nao encontrado.')
  if (input.processId && !processRow) fail('PROCESS_NOT_FOUND', 'Processo nao encontrado.')
  if (input.contractId && !contract) fail('CONTRACT_NOT_FOUND', 'Contrato nao encontrado.')
  if (input.productId && !product) fail('PRODUCT_NOT_FOUND', 'Produto nao encontrado.')
  if (input.lawyerId && !lawyer) fail('LAWYER_NOT_FOUND', 'Advogado nao encontrado.')
  if (input.client2Id && !client2) fail('CLIENT_NOT_FOUND', 'Segundo cliente nao encontrado.')

  // Joins necessarios pelo catalogo: area do produto e e-mail do advogado.
  let productRow = product
  if (product?.law_area_id) {
    const { data: area } = await admin
      .from('law_areas')
      .select('name')
      .eq('id', product.law_area_id)
      .eq('organization_id', organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    productRow = { ...product, lawArea: area?.name ?? '' }
  }

  let lawyerRow = lawyer
  if (lawyer?.user_id) {
    const { data: user } = await admin
      .from('users')
      .select('email')
      .eq('id', lawyer.user_id)
      .eq('organization_id', organizationId)
      .eq('environment', ctx.environment)
      .maybeSingle()
    lawyerRow = { ...lawyer, email: user?.email ?? '' }
  }

  // Responsavel legal: vinculos validos do menor/curatelado na data do documento.
  const { data: guardianRows } = await admin
    .from('v_client_guardians')
    .select('relationship_id, client_id, guardian_id, guardian_name, guardian_document, relationship_type, relationship_label, guardianship_type, is_primary, valid_from, valid_until')
    .eq('client_id', input.clientId)
    .eq('environment', ctx.environment)

  const links = (guardianRows ?? []).map((row: any) => ({
    id: Number(row.relationship_id),
    related_client_id: Number(row.guardian_id),
    guardian_name: row.guardian_name,
    guardian_document: row.guardian_document,
    relationship_type: row.relationship_type,
    relationship_label: row.relationship_label,
    guardianship_type: row.guardianship_type,
    is_primary: Boolean(row.is_primary),
    valid_from: row.valid_from,
    valid_until: row.valid_until,
  }))

  const guardianIds = [...new Set(links.map((link) => link.related_client_id))]
  const { data: guardianClients } = guardianIds.length
    ? await admin
        .from('clients')
        .select('*')
        .in('id', guardianIds)
        .eq('organization_id', organizationId)
        .eq('environment', ctx.environment)
    : { data: [] as DocumentRow[] }

  const partiesById = new Map<number, DocumentRow>(
    (guardianClients ?? []).map((row: any) => [Number(row.id), row as DocumentRow])
  )

  const referenceDate = input.referenceDate ?? new Date()
  const representation = resolveRepresentation({
    menor: { ...(client as any), isMinorFlag: Boolean(client.isMinor) },
    links,
    partiesById,
    reference: referenceDate,
    legacyRepresentative: client.legalRepresentative ? String(client.legalRepresentative) : null,
  })

  const blocking = representation.issues.filter((issue) => issue.level === 'error')
  if (blocking.length > 0) {
    throw new DocumentTemplateError(
      'Responsável legal incompleto para este documento.',
      blocking.map((issue) => ({ level: 'error' as const, code: issue.code, message: issue.message }))
    )
  }

  const data: Record<string, string> = {
    ...buildDocumentContext({
      client,
      client2,
      process: processRow,
      contract,
      product: productRow,
      lawyer: lawyerRow,
      referenceDate,
    }),
    'representacao.frase': representation.representacao.frase,
    'representacao.tipo': representation.representacao.tipo,
    'responsavel.nome': representation.responsavel?.nome ?? '',
    'responsavel.cpf': representation.responsavel?.cpf ?? '',
    'responsavel.qualificacao': representation.responsavel?.qualificacao ?? '',
    'menor.idade': representation.menor.idade === null ? '' : String(representation.menor.idade),
    'menor.qualificacao': representation.menor.qualificacao,
    ...sanitizeOverrides(input.overrides),
  }

  const loaded = await loadTemplateFromAcervo({
    storagePath: String(versionData.storage_path || ''),
    organizationId,
    environment: ctx.environment,
    expectedSha256: versionData.sha256,
  })

  const { buffer, missingTags } = renderTemplate({ template: loaded.buffer, data })
  const sha256 = createHash('sha256').update(buffer).digest('hex')

  // Sem registro nao ha documento: a geracao so termina se a trilha existir.
  const { data: registered, error: registerError } = await admin
    .from('generated_documents')
    .insert({
      template_version_id: versionData.id,
      client_id: input.clientId,
      client2_id: input.client2Id ?? null,
      process_id: input.processId ?? null,
      contract_id: input.contractId ?? null,
      sha256,
      size: buffer.length,
      data_snapshot: data,
      missing_tags: missingTags,
      generated_by: ctx.userId,
      organization_id: organizationId,
      environment: ctx.environment,
    })
    .select('id')
    .single()

  if (registerError || !registered) {
    fail('REGISTER_FAILED', 'O documento nao foi registrado; a geracao foi cancelada.')
  }

  await logAccessAudit({
    action: 'DOCUMENT_GENERATE',
    resource: 'document_template_versions',
    resourceId: versionData.id,
    actorId: ctx.userId,
    environment: ctx.environment,
    organizationId,
    ok: true,
    meta: {
      template_id: versionData.template_id,
      client_id: input.clientId,
      document_id: registered.id,
      sha256,
      mode: input.mode ?? 'final',
      missing_tags: missingTags,
    },
  })

  return {
    documentId: registered.id,
    buffer,
    missingTags,
    fileName: documentFileName(String(templateData.name || ''), String(client.name || ''), referenceDate),
    templateName: String(templateData.name || ''),
    templateVersion: Number(versionData.version),
    templateSha256: loaded.sha256,
    data,
  }
}
