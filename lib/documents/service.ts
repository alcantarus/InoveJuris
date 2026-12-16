// Servico de geracao: junta versao do modelo, contexto do cliente e Acervo.
// Toda leitura e escopada por organization_id + environment da sessao.
//
// Fluxo em duas fases, reusado pela geracao avulsa, pelo checklist
// (readiness) e pelo lote:
//   prepareDocument  -> resolve modelo/cliente/vinculos/bindings, monta os
//                       dados e lista pendencias SEM gerar nada.
//   generatePrepared -> renderiza, registra em generated_documents, converte
//                       PDF se pedido e salva no Acervo se pedido.
// Geracao avulsa mantem compatibilidade: tag sem valor nao bloqueia, mas
// volta em missingTags. No lote, pendencia bloqueia o item.

import { createHash } from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { logAccessAudit } from '@/lib/access-audit'
import { serverCan, type SessionContext } from '@/lib/server-auth'
import { isMinorRow } from '@/lib/parceiros/privacy'
import { buildDocumentContext, type DocumentRow } from './context'
import { loadTemplateFromAcervo, type LoadedTemplate } from './acervo'
import { renderTemplate, DOCX_MIME } from './render'
import {
  persistCompletedClientData,
  tagSavesToRegistry,
  type SavedClientField,
} from './complete-client-data'
import { DOCUMENT_CATALOG, CATALOG_BY_SOURCE } from './catalog'
import { formatCpfCnpj, formatDateBR } from './format'
import { resolveRepresentation, type RepresentationContext } from './representation'
import { isCancelledContractStatus } from './contract-status'
import {
  waiverIsActive,
  type SharedCustodyWaiver,
} from '@/lib/parceiros/custody'

export { isCancelledContractStatus }
import { DocumentTemplateError } from './types'
import {
  applyBindings,
  bindingFromRow,
  isMissingColumnError,
  missingTemplateTags,
  sanitizeManualValues,
  unmappedTemplateTags,
  type TemplateBinding,
} from './bindings'
import { analyzeTemplate } from './analyze'
import { valoresNormaisParaDocumento } from '@/lib/cofre/server'
import { converterFromEnv, type DocumentConverter } from './converter'
import {
  PDF_MIME,
  dedupeFileName,
  listClientAcervoNames,
  normalizeRequestedFileName,
  saveGeneratedToAcervo,
  suggestDocumentFileName,
  withExtension,
  type GeneratedFileFormat,
  type SaveToAcervoFn,
} from './acervo-save'

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type BatchFormat = 'docx' | 'pdf' | 'both'
export type AcervoStatus = 'saved' | 'pending' | 'skipped' | 'failed'

export interface Pendency {
  code: string
  message: string
  field?: string
  /** Rótulo curto do campo (ex.: "Nacionalidade"), para a tela confirmar. */
  fieldLabel?: string
  /** Completar esta pendência grava o valor no cadastro (ver complete-client-data). */
  savesToRegistry?: boolean
}

export interface GenerateDocumentInput {
  /** Versao publicada (fluxo avulso atual). */
  templateVersionId?: string
  /** Modelo; o backend resolve a versao publicada (fluxo em lote). */
  templateId?: string
  clientId: number
  client2Id?: number | null
  secondClientId?: number | null
  processId?: number | null
  contractId?: number | null
  productId?: number | null
  lawyerId?: number | null
  overrides?: Record<string, string>
  manualValues?: Record<string, string>
  /** Chaves confirmadas explicitamente na tela; sem isso, nada grava no cadastro. */
  confirmedFields?: string[]
  mode?: 'preview' | 'final'
  referenceDate?: Date
  saveToAcervo?: boolean
  fileName?: string
  format?: BatchFormat
}

export interface GeneratedFileResult {
  format: GeneratedFileFormat
  fileName: string
  acervoFileId: string | null
  /** Sempre null: link direto do Drive nao e exposto (ver docs). */
  driveUrl: string | null
  downloadPath: string | null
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
  acervoStatus: AcervoStatus
  files: GeneratedFileResult[]
  /** Aviso/erro de PDF ou Acervo que nao impediu o DOCX. */
  error: string | null
  /** Campos completados na geração e gravados no cadastro. */
  savedClientData?: SavedClientField[]
}

/** Cache de leituras dentro de um lote (matriz modelo x cliente repete muito). */
export interface DocumentLoadCache {
  rows: Map<string, Promise<DocumentRow | null>>
  bindings: Map<string, Promise<TemplateBinding[]>>
  templates: Map<string, Promise<LoadedTemplate>>
  guardians: Map<
    string,
    Promise<{
      links: any[]
      partiesById: Map<number, DocumentRow>
      waivers: SharedCustodyWaiver[]
      waiverCheckFailed: boolean
    }>
  >
  organizationName: Promise<string> | null
}

export function createDocumentLoadCache(): DocumentLoadCache {
  return {
    rows: new Map(),
    bindings: new Map(),
    templates: new Map(),
    guardians: new Map(),
    organizationName: null,
  }
}

export interface DocumentServiceDeps {
  admin?: ReturnType<typeof createServiceRoleClient>
  loadTemplate?: typeof loadTemplateFromAcervo
  saveToAcervo?: SaveToAcervoFn
  converter?: DocumentConverter
  cache?: DocumentLoadCache
  /** Permissão clients.update conferida pela rota; sem ela, completar dado
   * do cadastro na geração é bloqueado (nada grava sem permissão). */
  canEditClients?: boolean
  /** A2: clients.minor.read já conferido (testes/rotas). Sem informar, o
   * serviço confere no servidor — fail-closed — quando há menor envolvido. */
  canReadMinor?: boolean
}

function fail(code: string, message: string): never {
  throw new DocumentTemplateError(message, [{ level: 'error', code, message }])
}

/** Mantem apenas chaves do catalogo (nao calculadas), texto e tamanho razoavel. */
export function sanitizeOverrides(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object') return {}
  const allowed = new Set(
    DOCUMENT_CATALOG.filter((variable) => !variable.computed).map((variable) => variable.sourceKey)
  )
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

export interface MinorInfo {
  isMinor: boolean
  kind: 'impubere' | 'pubere' | 'curatelado'
  guardianName?: string
  guardianRelation?: string
}

export interface PreparedDocument {
  organizationId: string
  environment: string
  input: Required<Pick<GenerateDocumentInput, 'clientId'>> & GenerateDocumentInput
  secondClientId: number | null
  template: DocumentRow | null
  version: DocumentRow | null
  client: DocumentRow | null
  client2: DocumentRow | null
  process: DocumentRow | null
  contract: DocumentRow | null
  data: Record<string, string>
  tags: string[]
  bindings: TemplateBinding[]
  missingTags: string[]
  pendencies: Pendency[]
  representation: RepresentationContext | null
  minor: MinorInfo | null
  fileNameSuggestion: string
  referenceDate: Date
  optionalTags: ReadonlySet<string>
}


/**
 * Vinculo processo/contrato x cliente (e 2o cliente). Processo/contrato de
 * outro cliente dentro da mesma organizacao e erro juridico silencioso:
 * bloqueia com mensagem clara. Sem client_id vinculado tambem bloqueia,
 * porque nao ha como conferir. Contrato Cancelado tambem bloqueia
 * (contencao Fase 0): nao gera documento a partir dele, nem no lote nem
 * avulso — a pendencia entra na prontidao/matriz e no servidor.
 */
export function validateEntityLinks(input: {
  clientId: number
  secondClientId?: number | null
  process?: DocumentRow | null
  contract?: DocumentRow | null
  productId?: number | null
  lawyerId?: number | null
}): Pendency[] {
  const pendencies: Pendency[] = []
  const clientIds = new Set([input.clientId, input.secondClientId].filter(Boolean) as number[])

  if (input.secondClientId && input.secondClientId === input.clientId) {
    pendencies.push({
      code: 'SAME_CLIENT',
      message: 'O segundo cliente é o mesmo cliente principal.',
      field: 'secondClientId',
    })
  }

  if (input.process) {
    const owner = input.process.client_id == null ? null : Number(input.process.client_id)
    if (!owner) {
      pendencies.push({
        code: 'PROCESS_CLIENT_UNLINKED',
        message: 'O processo selecionado não tem cliente vinculado; vincule o cliente ao processo antes de gerar.',
        field: 'processId',
      })
    } else if (!clientIds.has(owner)) {
      pendencies.push({
        code: 'PROCESS_CLIENT_MISMATCH',
        message: 'O processo selecionado pertence a outro cliente.',
        field: 'processId',
      })
    }
  }

  if (input.contract) {
    if (isCancelledContractStatus(input.contract.status)) {
      pendencies.push({
        code: 'CONTRACT_CANCELLED',
        message:
          'Este contrato está cancelado, então não dá para gerar documento a partir dele. ' +
          'Escolha outro contrato ou tire o contrato da seleção.',
        field: 'contractId',
      })
    }

    const owner = input.contract.client_id == null ? null : Number(input.contract.client_id)
    if (!owner) {
      pendencies.push({
        code: 'CONTRACT_CLIENT_UNLINKED',
        message: 'O contrato selecionado não tem cliente vinculado; vincule o cliente ao contrato antes de gerar.',
        field: 'contractId',
      })
    } else if (!clientIds.has(owner)) {
      pendencies.push({
        code: 'CONTRACT_CLIENT_MISMATCH',
        message: 'O contrato selecionado pertence a outro cliente.',
        field: 'contractId',
      })
    }

    if (
      input.productId &&
      input.contract.product_id != null &&
      Number(input.contract.product_id) !== input.productId
    ) {
      pendencies.push({
        code: 'CONTRACT_PRODUCT_MISMATCH',
        message: 'O produto selecionado não é o produto do contrato.',
        field: 'productId',
      })
    }
    if (
      input.lawyerId &&
      input.contract.lawyer_id != null &&
      Number(input.contract.lawyer_id) !== input.lawyerId
    ) {
      pendencies.push({
        code: 'LAWYER_MISMATCH',
        message: 'O advogado selecionado não é o advogado do contrato.',
        field: 'lawyerId',
      })
    }
  }

  if (
    input.lawyerId &&
    input.process?.lawyer_id != null &&
    Number(input.process.lawyer_id) !== input.lawyerId
  ) {
    pendencies.push({
      code: 'LAWYER_MISMATCH',
      message: 'O advogado selecionado não é o advogado do processo.',
      field: 'lawyerId',
    })
  }

  return pendencies
}

/**
 * Escopo da dispensa de guarda (D5) pelo modelo: procuração ou contrato
 * quando o nome/categoria diz isso; nos demais documentos só dispensa
 * geral (sem escopo) libera — dispensa de procuração não libera contrato
 * nem documento genérico silenciosamente.
 */
export function sharedCustodyScopeForTemplate(
  template: DocumentRow | null
): 'procuracao' | 'contrato' | undefined {
  const text = `${String(template?.name ?? '')} ${String(template?.category ?? '')}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  if (text.includes('procuracao')) return 'procuracao'
  if (text.includes('contrato')) return 'contrato'
  return undefined
}

/** Primeira dispensa vigente que vale para este documento, ou null. */
export function pickSharedCustodyWaiver(
  waivers: SharedCustodyWaiver[],
  scope: 'procuracao' | 'contrato' | undefined,
  reference: Date
): SharedCustodyWaiver | null {
  const onDate = [
    reference.getFullYear(),
    String(reference.getMonth() + 1).padStart(2, '0'),
    String(reference.getDate()).padStart(2, '0'),
  ].join('-')
  return (
    waivers.find(
      (waiver) =>
        (!waiver.scope || waiver.scope === scope) &&
        waiverIsActive(waiver, onDate, scope)
    ) ?? null
  )
}

function minorInfo(
  client: DocumentRow,
  representation: RepresentationContext
): MinorInfo | null {
  const idade = representation.menor.idade
  const isMinorFlag = Boolean(client.isMinor)
  if (representation.curatelado) {
    return {
      isMinor: idade !== null && idade < 18,
      kind: 'curatelado',
      guardianName: representation.responsavel?.nome || undefined,
      guardianRelation: representation.responsavel?.relacao || undefined,
    }
  }
  if (idade !== null && idade >= 18) return null
  if (idade === null && !isMinorFlag) return null
  return {
    isMinor: true,
    // Sem data de nascimento, conservador: trata como impubere ate regularizar.
    kind: idade !== null && idade >= 16 ? 'pubere' : 'impubere',
    guardianName: representation.responsavel?.nome || undefined,
    guardianRelation: representation.responsavel?.relacao || undefined,
  }
}

export async function prepareDocument(
  ctx: SessionContext,
  input: GenerateDocumentInput,
  deps: DocumentServiceDeps = {}
): Promise<PreparedDocument> {
  if (!ctx.organizationId) fail('ORG_REQUIRED', 'Sessão sem organização ativa.')
  const organizationId = ctx.organizationId as string
  const environment = ctx.environment
  const admin = deps.admin ?? createServiceRoleClient()
  const cache = deps.cache
  const referenceDate = input.referenceDate ?? new Date()
  const secondClientId = input.secondClientId ?? input.client2Id ?? null
  const pendencies: Pendency[] = []

  const scoped = (query: any) => query.eq('organization_id', organizationId).eq('environment', environment)

  async function loadRow(table: string, id: number | null | undefined): Promise<DocumentRow | null> {
    if (!id) return null
    const key = `${table}:${id}`
    const cached = cache?.rows.get(key)
    if (cached) return cached
    const promise = (async () => {
      const { data } = await scoped(admin.from(table).select('*').eq('id', id)).maybeSingle()
      return (data as DocumentRow) ?? null
    })()
    cache?.rows.set(key, promise)
    return promise
  }

  // --- Modelo e versao publicada -------------------------------------------
  let template: DocumentRow | null = null
  let version: DocumentRow | null = null

  async function loadVersionById(id: string): Promise<DocumentRow | null> {
    const { data } = await scoped(
      admin
        .from('document_template_versions')
        .select('id, template_id, version, storage_path, sha256, status, environment, organization_id')
        .eq('id', id)
    ).maybeSingle()
    return (data as DocumentRow) ?? null
  }

  async function loadTemplateById(id: string): Promise<DocumentRow | null> {
    const { data } = await scoped(
      admin.from('document_templates').select('id, name, category, organization_id, environment').eq('id', id)
    ).maybeSingle()
    return (data as DocumentRow) ?? null
  }

  if (input.templateVersionId) {
    if (!UUID_RE.test(input.templateVersionId)) {
      pendencies.push({ code: 'INVALID_VERSION', message: 'Versão de modelo inválida.', field: 'templateId' })
    } else {
      version = await loadVersionById(input.templateVersionId)
      if (!version) {
        pendencies.push({ code: 'TEMPLATE_NOT_FOUND', message: 'Versão de modelo não encontrada.', field: 'templateId' })
      } else {
        template = await loadTemplateById(String(version.template_id))
        if (!template) {
          pendencies.push({ code: 'TEMPLATE_NOT_FOUND', message: 'Modelo não encontrado.', field: 'templateId' })
        }
      }
    }
  } else if (input.templateId) {
    if (!UUID_RE.test(input.templateId)) {
      pendencies.push({ code: 'INVALID_TEMPLATE', message: 'Modelo inválido.', field: 'templateId' })
    } else {
      template = await loadTemplateById(input.templateId)
      if (template) {
        const { data } = await scoped(
          admin
            .from('document_template_versions')
            .select('id, template_id, version, storage_path, sha256, status, environment, organization_id')
            .eq('template_id', input.templateId)
            .eq('status', 'published')
            .order('version', { ascending: false })
            .limit(1)
        ).maybeSingle()
        version = (data as DocumentRow) ?? null
        if (!version) {
          pendencies.push({
            code: 'TEMPLATE_NOT_PUBLISHED',
            message: `O modelo "${String(template.name ?? '')}" não tem versão publicada.`,
            field: 'templateId',
          })
        }
      } else {
        // Compatibilidade: aceita id da versao no campo templateId.
        version = await loadVersionById(input.templateId)
        if (version) template = await loadTemplateById(String(version.template_id))
        if (!template || !version) {
          pendencies.push({ code: 'TEMPLATE_NOT_FOUND', message: 'Modelo não encontrado.', field: 'templateId' })
          template = null
          version = null
        }
      }
    }
  } else {
    pendencies.push({ code: 'INVALID_TEMPLATE', message: 'Modelo não informado.', field: 'templateId' })
  }

  if (version && version.status !== 'published') {
    pendencies.push({
      code: 'TEMPLATE_NOT_PUBLISHED',
      message: 'O modelo não está publicado.',
      field: 'templateId',
    })
  }

  // --- Entidades -------------------------------------------------------------
  if (!Number.isInteger(input.clientId) || input.clientId <= 0) {
    pendencies.push({ code: 'INVALID_CLIENT', message: 'Cliente inválido.', field: 'clientId' })
  }

  const [client, client2, processRow, contract] = await Promise.all([
    loadRow('clients', input.clientId),
    loadRow('clients', secondClientId),
    loadRow('processes', input.processId),
    loadRow('contracts', input.contractId),
  ])

  if (Number.isInteger(input.clientId) && input.clientId > 0 && !client) {
    pendencies.push({ code: 'CLIENT_NOT_FOUND', message: 'Cliente não encontrado.', field: 'clientId' })
  }
  if (secondClientId && !client2) {
    pendencies.push({ code: 'CLIENT_NOT_FOUND', message: 'Segundo cliente não encontrado.', field: 'secondClientId' })
  }
  if (input.processId && !processRow) {
    pendencies.push({ code: 'PROCESS_NOT_FOUND', message: 'Processo não encontrado.', field: 'processId' })
  }
  if (input.contractId && !contract) {
    pendencies.push({ code: 'CONTRACT_NOT_FOUND', message: 'Contrato não encontrado.', field: 'contractId' })
  }

  // A2 (auditoria 16/12/2026): documento de menor (principal ou segundo
  // cliente) exige clients.minor.read, além de doc_generation.create da
  // rota. Sem a permissão, a preparação para aqui: pendência bloqueante
  // (lote e avulso), nenhum dado do menor montado em `data`, nome fora da
  // sugestão de arquivo e readiness sem o bloco do menor/responsável.
  const minorInvolved = isMinorRow(client as any, referenceDate) || isMinorRow(client2 as any, referenceDate)
  if (minorInvolved) {
    const allowed = deps.canReadMinor ?? (await serverCan(ctx, 'clients.minor.read'))
    if (!allowed) {
      pendencies.push({
        code: 'MINOR_READ_REQUIRED',
        message:
          'Este documento envolve cadastro de menor de idade. ' +
          'É necessária a permissão de ver cadastro de menor (clients.minor.read) para gerar.',
        field: 'clientId',
      })
      return {
        organizationId,
        environment,
        input,
        secondClientId,
        template,
        version,
        client: null,
        client2: null,
        process: processRow,
        contract,
        data: {},
        tags: [],
        bindings: [],
        missingTags: [],
        pendencies,
        representation: null,
        minor: null,
        fileNameSuggestion: suggestDocumentFileName(
          String(template?.name ?? 'Documento'),
          'Cliente'
        ),
        referenceDate,
        optionalTags: new Set<string>(),
      }
    }
  }

  pendencies.push(
    ...validateEntityLinks({
      clientId: input.clientId,
      secondClientId,
      process: processRow,
      contract,
      productId: input.productId,
      lawyerId: input.lawyerId,
    })
  )

  // Produto/advogado derivados do contrato/processo quando nao informados.
  const effectiveProductId =
    input.productId ?? (contract?.product_id != null ? Number(contract.product_id) : null)
  const effectiveLawyerId =
    input.lawyerId ??
    (contract?.lawyer_id != null
      ? Number(contract.lawyer_id)
      : processRow?.lawyer_id != null
        ? Number(processRow.lawyer_id)
        : null)

  const [product, lawyer] = await Promise.all([
    loadRow('products', effectiveProductId),
    loadRow('lawyers', effectiveLawyerId),
  ])
  if (input.productId && !product) {
    pendencies.push({ code: 'PRODUCT_NOT_FOUND', message: 'Produto não encontrado.', field: 'productId' })
  }
  if (input.lawyerId && !lawyer) {
    pendencies.push({ code: 'LAWYER_NOT_FOUND', message: 'Advogado não encontrado.', field: 'lawyerId' })
  }

  let productRow = product
  if (product?.law_area_id) {
    const area = await loadRow('law_areas', Number(product.law_area_id))
    productRow = { ...product, lawArea: area?.name ?? '' }
  }

  let lawyerRow = lawyer
  if (lawyer?.user_id) {
    const user = await loadRow('users', Number(lawyer.user_id))
    lawyerRow = { ...lawyer, email: user?.email ?? '' }
  }

  // --- Bindings da versao -----------------------------------------------------
  let bindings: TemplateBinding[] = []
  if (version) {
    const versionId = String(version.id)
    const loadBindings = async (): Promise<TemplateBinding[]> => {
      // binding_kind/fixed_text/manual_label são SQL opcional (editor):
      // pré-SQL a consulta com as colunas falha e degrada para catalog.
      let result = await scoped(
        admin
          .from('template_variable_bindings')
          .select('tag, source_key, is_required, formatter, binding_kind, fixed_text, manual_label')
          .eq('version_id', versionId)
      )
      if (result.error && isMissingColumnError(result.error)) {
        result = await scoped(
          admin
            .from('template_variable_bindings')
            .select('tag, source_key, is_required, formatter')
            .eq('version_id', versionId)
        )
      }
      const { data, error } = result
      if (error) {
        throw new DocumentTemplateError('Não foi possível consultar as variáveis do modelo.', [
          { level: 'error', code: 'BINDINGS_QUERY_FAILED', message: 'Não foi possível consultar as variáveis do modelo.' },
        ])
      }
      return (data ?? []).map((row: Record<string, unknown>) => bindingFromRow(row)).filter((b: TemplateBinding) => b.tag)
    }
    try {
      const cached = cache?.bindings.get(versionId)
      if (cached) {
        bindings = await cached
      } else {
        const promise = loadBindings()
        cache?.bindings.set(versionId, promise)
        bindings = await promise
      }
    } catch (error) {
      cache?.bindings.delete(versionId)
      pendencies.push({
        code: 'BINDINGS_QUERY_FAILED',
        message: 'Não foi possível consultar as variáveis do modelo.',
        field: 'templateId',
      })
    }
  }

  // --- Tags do modelo ---------------------------------------------------------
  let tags: string[] = [...new Set(bindings.map((binding) => binding.tag))].sort()
  if (version && version.status === 'published') {
    try {
      const loaded = await loadTemplateBuffer(ctx, version, deps)
      const analyzed = analyzeTemplate(loaded.buffer).tags
      tags = [...new Set([...tags, ...analyzed])].sort()
    } catch {
      if (tags.length === 0) {
        pendencies.push({
          code: 'TEMPLATE_UNAVAILABLE',
          message: 'Não foi possível carregar o arquivo do modelo no Acervo.',
          field: 'templateId',
        })
      }
      // Com bindings, o checklist segue; a geracao reporta a falha do Acervo.
    }
  }

  // --- Representacao legal ------------------------------------------------------
  let representation: RepresentationContext | null = null
  let minor: MinorInfo | null = null
  if (client) {
    const guardians = await loadGuardians(ctx, input.clientId, admin, cache)
    const custodyScope = sharedCustodyScopeForTemplate(template)
    representation = resolveRepresentation({
      menor: { ...(client as any), isMinorFlag: Boolean(client.isMinor) },
      links: guardians.links,
      partiesById: guardians.partiesById,
      reference: referenceDate,
      legacyRepresentative: client.legalRepresentative ? String(client.legalRepresentative) : null,
      sharedCustodyWaiver: pickSharedCustodyWaiver(guardians.waivers, custodyScope, referenceDate),
      sharedCustodyScope: custodyScope,
    })
    minor = minorInfo(client, representation)

    for (const issue of representation.issues.filter((item) => item.level === 'error')) {
      pendencies.push({ code: issue.code, message: issue.message, field: 'clientId' })
    }
    if (
      guardians.waiverCheckFailed &&
      representation.issues.some((item) => item.code === 'SHARED_CUSTODY_SECOND_MISSING')
    ) {
      // Sem conseguir conferir a dispensa, não libera no escuro: o item já
      // está bloqueado acima e esta mensagem explica o que fazer.
      pendencies.push({
        code: 'SHARED_CUSTODY_WAIVER_CHECK_FAILED',
        message:
          'Não foi possível conferir se já existe dispensa registrada para a guarda compartilhada. ' +
          'Confira de novo; se continuar, avise o suporte antes de gerar.',
        field: 'clientId',
      })
    }
    if (Boolean(client.isMinor) && representation.menor.idade === null) {
      pendencies.push({
        code: 'BIRTH_DATE_MISSING',
        message: 'Cliente marcado como menor, mas sem data de nascimento; não dá para definir representação ou assistência.',
        field: 'clientId',
      })
    }
  }

  // --- Dados finais -------------------------------------------------------------
  const manualValues = sanitizeManualValues({ ...(input.overrides ?? {}), ...(input.manualValues ?? {}) })
  let data: Record<string, string> = {}
  if (client) {
    const guardianVars = (party: RepresentationContext['responsavel']) => ({
      nome: party?.nome ?? '',
      cpf: party?.cpf ?? '',
      rg: party?.rg ?? '',
      relacao: party?.relacao ?? '',
      qualificacao: party?.qualificacao ?? '',
      endereco: party?.endereco ?? '',
    })
    const responsavel = guardianVars(representation?.responsavel ?? null)
    const responsavel2 = guardianVars(representation?.responsavel2 ?? null)

    // Campos personalizados NORMAIS marcados como variável (Dados por
    // Área). Sensível/cofre nunca entram no contexto do documento.
    const valoresArea = await valoresNormaisParaDocumento(
      { organizationId, environment }, input.clientId, admin
    )
    const context: Record<string, string> = {
      ...valoresArea,
      ...buildDocumentContext({
        client,
        client2,
        process: processRow,
        contract,
        product: productRow,
        lawyer: lawyerRow,
        referenceDate,
      }),
      'representacao.frase': representation?.representacao.frase ?? '',
      'representacao.tipo': representation?.representacao.tipo ?? 'nenhuma',
      'responsavel.nome': responsavel.nome,
      'responsavel.cpf': responsavel.cpf,
      'responsavel.rg': responsavel.rg,
      'responsavel.relacao': responsavel.relacao,
      'responsavel.qualificacao': responsavel.qualificacao,
      'responsavel.endereco': responsavel.endereco,
      'responsavel2.nome': responsavel2.nome,
      'responsavel2.cpf': responsavel2.cpf,
      'responsavel2.rg': responsavel2.rg,
      'responsavel2.relacao': responsavel2.relacao,
      'responsavel2.qualificacao': responsavel2.qualificacao,
      'responsavel2.endereco': responsavel2.endereco,
      'menor.nome': representation?.menor.nome ?? String(client.name ?? ''),
      'menor.cpf': representation?.menor.cpf ?? formatCpfCnpj(client.document ?? ''),
      'menor.idade':
        representation?.menor.idade === null || representation?.menor.idade === undefined
          ? ''
          : String(representation.menor.idade),
      'menor.nascimento': client.birthDate ? formatDateBR(client.birthDate) : '',
      'menor.qualificacao': representation?.menor.qualificacao ?? '',
    }

    // Overrides legados so de catalogo nao calculado; manual do checklist
    // pode preencher tag livre. Ambos passam por applyBindings.
    const legacy = sanitizeOverrides(input.overrides)
    data = applyBindings(context, bindings, { ...legacy, ...manualValues })
  }

  // Tags cujo vazio e legitimo neste documento.
  const optional = new Set<string>()
  const optionalPrefixes: string[] = []
  if (!representation?.representacao.precisa) {
    optionalPrefixes.push('responsavel.', 'responsavel2.')
    optional.add('representacao.frase')
  } else if (!representation.responsavel2) {
    optionalPrefixes.push('responsavel2.')
  }
  for (const tag of tags) {
    if (optionalPrefixes.some((prefix) => tag.startsWith(prefix))) optional.add(tag)
  }
  for (const binding of bindings) {
    if (
      binding.sourceKey &&
      (optional.has(binding.sourceKey) ||
        optionalPrefixes.some((prefix) => binding.sourceKey!.startsWith(prefix)))
    ) {
      optional.add(binding.tag)
    }
  }

  const missingTags = client ? missingTemplateTags({ tags, data, bindings, optionalTags: optional }) : []
  const unmapped = new Set(unmappedTemplateTags({ tags, bindings, manualValues }))

  for (const tag of missingTags) {
    const binding = bindings.find((item) => item.tag === tag)
    if (binding?.kind === 'manual') {
      // "Perguntar ao gerar": pendência preenchível na conferência do lote;
      // o valor digitado volta em manualValues[tag].
      pendencies.push({
        code: 'MANUAL_VALUE_REQUIRED',
        message: `Preencha: ${binding.manualLabel || tag}`,
        field: tag,
        fieldLabel: binding.manualLabel || tag,
      })
      continue
    }
    const sourceKey = binding?.sourceKey ?? tag
    const label = CATALOG_BY_SOURCE.get(sourceKey)?.label
    pendencies.push({
      code: unmapped.has(tag) ? 'UNMAPPED_TAG' : 'MISSING_TAG',
      message: unmapped.has(tag)
        ? `A variável [[${tag}]] não está mapeada para nenhum campo; mapeie no modelo ou preencha manualmente.`
        : `Falta valor para ${label ? `${label} ([[${tag}]])` : `[[${tag}]]`}.`,
      field: tag,
      fieldLabel: label || tag,
      savesToRegistry: tagSavesToRegistry(tag, bindings),
    })
  }

  return {
    organizationId,
    environment,
    input,
    secondClientId,
    template,
    version,
    client,
    client2,
    process: processRow,
    contract,
    data,
    tags,
    bindings,
    missingTags,
    pendencies,
    representation,
    minor,
    fileNameSuggestion: suggestDocumentFileName(
      String(template?.name ?? 'Documento'),
      String(client?.name ?? 'Cliente')
    ),
    referenceDate,
    optionalTags: optional,
  }
}

async function loadGuardians(
  ctx: SessionContext,
  clientId: number,
  admin: ReturnType<typeof createServiceRoleClient>,
  cache?: DocumentLoadCache
): Promise<{
  links: any[]
  partiesById: Map<number, DocumentRow>
  waivers: SharedCustodyWaiver[]
  waiverCheckFailed: boolean
}> {
  const key = `guardians:${clientId}`
  const cached = cache?.guardians.get(key)
  if (cached) return cached

  const promise = (async () => {
    // v_client_guardians nao tem organization_id (risco ja registrado no
    // diagnostico v2); os responsaveis sao reconferidos em clients com
    // organizacao+ambiente logo abaixo.
    const { data: guardianRows } = await admin
      .from('v_client_guardians')
      .select('relationship_id, client_id, guardian_id, guardian_name, guardian_document, relationship_type, relationship_label, guardianship_type, is_primary, valid_from, valid_until')
      .eq('client_id', clientId)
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
          .eq('organization_id', ctx.organizationId)
          .eq('environment', ctx.environment)
      : { data: [] as DocumentRow[] }

    const partiesById = new Map<number, DocumentRow>(
      (guardianClients ?? []).map((row: any) => [Number(row.id), row as DocumentRow])
    )

    // Dispensas de guarda compartilhada (D5) deste cliente, sempre no
    // escopo organization_id + environment da sessão. Erro na consulta
    // não libera nada: volta waiverCheckFailed e a prontidão bloqueia
    // com mensagem legível se a guarda estiver incompleta.
    const { data: waiverRows, error: waiverError } = await admin
      .from('shared_custody_waivers')
      .select('id, client_id, reason, scope, valid_from, valid_until, created_by, created_at')
      .eq('organization_id', ctx.organizationId)
      .eq('environment', ctx.environment)
      .eq('client_id', clientId)
      .order('created_at', { ascending: false })

    return {
      links,
      partiesById,
      waivers: waiverError ? [] : ((waiverRows ?? []) as SharedCustodyWaiver[]),
      waiverCheckFailed: Boolean(waiverError),
    }
  })()

  cache?.guardians.set(key, promise)
  return promise
}

export async function loadTemplateBuffer(
  ctx: SessionContext,
  version: DocumentRow,
  deps: DocumentServiceDeps = {}
): Promise<LoadedTemplate> {
  const load = deps.loadTemplate ?? loadTemplateFromAcervo
  const key = String(version.id)
  const cached = deps.cache?.templates.get(key)
  if (cached) return cached
  const promise = load({
    storagePath: String(version.storage_path || ''),
    organizationId: String(ctx.organizationId),
    environment: ctx.environment,
    expectedSha256: version.sha256 as string | null,
  })
  deps.cache?.templates.set(key, promise)
  try {
    return await promise
  } catch (error) {
    deps.cache?.templates.delete(key)
    throw error
  }
}

export interface AcervoMetaFile {
  format: GeneratedFileFormat
  fileName: string
  acervoFileId: string | null
  sha256: string | null
}

export interface AcervoMeta {
  v: 1
  batchId: string | null
  format: BatchFormat
  saveToAcervo: boolean
  acervoStatus: AcervoStatus
  /** Nomes alocados contra o indice antes do upload (retry idempotente). */
  allocated: boolean
  fileName: string
  files: AcervoMetaFile[]
}

export const ACERVO_META_KEY = '__acervo'

export function acervoMetaFromSnapshot(snapshot: unknown): AcervoMeta | null {
  if (!snapshot || typeof snapshot !== 'object') return null
  const meta = (snapshot as Record<string, unknown>)[ACERVO_META_KEY]
  if (!meta || typeof meta !== 'object') return null
  const candidate = meta as Partial<AcervoMeta>
  if (!Array.isArray(candidate.files)) return null
  return candidate as AcervoMeta
}

async function organizationName(
  ctx: SessionContext,
  admin: ReturnType<typeof createServiceRoleClient>,
  cache?: DocumentLoadCache
): Promise<string> {
  if (cache?.organizationName) return cache.organizationName
  const promise = (async () => {
    const { data } = await admin
      .from('organizations')
      .select('id, name')
      .eq('id', ctx.organizationId)
      .maybeSingle()
    if (!data?.name) fail('ORG_NOT_FOUND', 'Organização não encontrada.')
    return String(data.name)
  })()
  if (cache) cache.organizationName = promise
  return promise
}

/**
 * Atualiza o registro gerado degradando sem as colunas novas de lote/Acervo
 * (SQL em docs/SQL-DOCUMENTOS-LOTE-ACERVO-20261216.md, ainda nao executado):
 * tenta com colunas, depois so com storage_path/status, depois so snapshot.
 */
export async function updateGeneratedAcervoState(
  admin: ReturnType<typeof createServiceRoleClient>,
  input: {
    documentId: string
    organizationId: string
    environment: string
    meta: AcervoMeta
    snapshot: Record<string, unknown>
  }
): Promise<void> {
  const docx = input.meta.files.find((file) => file.format === 'docx')
  const pdf = input.meta.files.find((file) => file.format === 'pdf')
  const primary = docx?.acervoFileId ? docx : pdf?.acervoFileId ? pdf : null

  const attempts: Array<Record<string, unknown>> = [
    {
      storage_path: primary ? `drive://${primary.acervoFileId}` : null,
      status: input.meta.acervoStatus === 'saved' ? 'attached' : 'acervo_pending',
      acervo_status: input.meta.acervoStatus,
      acervo_file_id: docx?.acervoFileId ?? null,
      acervo_pdf_file_id: pdf?.acervoFileId ?? null,
      batch_id: input.meta.batchId,
      file_name: input.meta.fileName,
      output_format: input.meta.format,
      data_snapshot: input.snapshot,
    },
    {
      storage_path: primary ? `drive://${primary.acervoFileId}` : null,
      status: input.meta.acervoStatus === 'saved' ? 'attached' : 'acervo_pending',
      data_snapshot: input.snapshot,
    },
    { data_snapshot: input.snapshot },
  ]

  for (const payload of attempts) {
    const { error } = await admin
      .from('generated_documents')
      .update(payload)
      .eq('id', input.documentId)
      .eq('organization_id', input.organizationId)
      .eq('environment', input.environment)
    if (!error) return
  }
}

export interface GeneratePreparedOptions {
  format?: BatchFormat
  saveToAcervo?: boolean
  fileName?: string
  batchId?: string | null
  mode?: 'preview' | 'final'
  /** Nomes ja alocados neste lote, para nao repetir na mesma pasta. */
  allocatedNames?: Set<string>
  deps?: DocumentServiceDeps
}

export async function generatePrepared(
  ctx: SessionContext,
  prepared: PreparedDocument,
  options: GeneratePreparedOptions = {}
): Promise<GeneratedDocument> {
  const deps = options.deps ?? {}
  const admin = deps.admin ?? createServiceRoleClient()
  const format: BatchFormat = options.format ?? 'docx'
  const saveToAcervo = options.saveToAcervo === true
  const { version, template, client } = prepared
  if (!version || !template || !client) {
    fail('TEMPLATE_NOT_FOUND', 'Modelo ou cliente não encontrado.')
  }

  // Completar dado faltante grava no cadastro ANTES de gerar: se a gravação
  // falhar (permissão, validação, banco), o item não gera fingindo que salvou.
  // Prévia não grava nada.
  const savedClientData =
    options.mode === 'preview'
      ? []
      : await persistCompletedClientData({
          admin,
          environment: prepared.environment,
          organizationId: prepared.organizationId,
          actorId: ctx.userId,
          canEditClients: deps.canEditClients === true,
          bindings: prepared.bindings,
          manualValues: {
            ...(prepared.input.overrides ?? {}),
            ...(prepared.input.manualValues ?? {}),
          },
          confirmedFields: prepared.input.confirmedFields ?? [],
          client: prepared.client,
          client2: prepared.client2,
          guardianClientIds: (prepared.representation?.vinculos ?? []).map(
            (vinculo) => vinculo.clientId
          ),
          batchId: options.batchId ?? null,
          templateId: String(version!.template_id ?? ''),
        })

  const loaded = await loadTemplateBuffer(ctx, version!, deps)
  const { buffer, missingTags: renderMissing } = renderTemplate({
    template: loaded.buffer,
    data: prepared.data,
  })
  const missingTags = [
    ...new Set([...prepared.missingTags, ...renderMissing.filter((tag) => !prepared.optionalTags.has(tag))]),
  ].sort()
  const sha256 = createHash('sha256').update(buffer).digest('hex')

  const baseName = normalizeRequestedFileName(options.fileName, prepared.fileNameSuggestion)
  const wantedFormats: GeneratedFileFormat[] =
    format === 'both' ? ['docx', 'pdf'] : [format]

  // PDF: converte antes de registrar para gravar hash/nome no meta; falha de
  // conversao nao derruba o DOCX quando o formato e "both".
  let pdfBuffer: Buffer | null = null
  let pdfError: string | null = null
  if (wantedFormats.includes('pdf')) {
    try {
      const converter = deps.converter ?? converterFromEnv()
      pdfBuffer = await converter.toPdf({ docx: buffer, fileName: withExtension(baseName, 'docx') })
    } catch (error) {
      pdfError =
        error instanceof DocumentTemplateError
          ? error.message
          : 'PDF indisponível: conversor não configurado.'
    }
  }

  // Aloca nomes finais contra o indice antes do upload (idempotencia).
  const finalNames = new Map<GeneratedFileFormat, string>()
  let allocated = false
  if (saveToAcervo) {
    let existing: string[] = []
    try {
      existing = await listClientAcervoNames({
        organizationId: prepared.organizationId,
        environment: prepared.environment,
        clientId: prepared.input.clientId,
        admin,
      })
      allocated = true
    } catch {
      allocated = false
    }
    const taken = new Set([...existing, ...(options.allocatedNames ?? [])])
    for (const fileFormat of wantedFormats) {
      const finalName = dedupeFileName(withExtension(baseName, fileFormat), taken)
      finalNames.set(fileFormat, finalName)
      taken.add(finalName)
      options.allocatedNames?.add(finalName)
    }
  } else {
    for (const fileFormat of wantedFormats) {
      finalNames.set(fileFormat, withExtension(baseName, fileFormat))
    }
  }

  const meta: AcervoMeta = {
    v: 1,
    batchId: options.batchId ?? null,
    format,
    saveToAcervo,
    acervoStatus: saveToAcervo ? 'pending' : 'skipped',
    allocated,
    fileName: baseName,
    files: wantedFormats.map((fileFormat) => ({
      format: fileFormat,
      fileName: finalNames.get(fileFormat)!,
      acervoFileId: null,
      sha256:
        fileFormat === 'docx'
          ? sha256
          : pdfBuffer
            ? createHash('sha256').update(pdfBuffer).digest('hex')
            : null,
    })),
  }

  const snapshot: Record<string, unknown> = { ...prepared.data, [ACERVO_META_KEY]: meta }

  // Sem registro nao ha documento: a geracao so termina se a trilha existir.
  const { data: registered, error: registerError } = await admin
    .from('generated_documents')
    .insert({
      template_version_id: version!.id,
      client_id: prepared.input.clientId,
      client2_id: prepared.secondClientId,
      process_id: prepared.input.processId ?? null,
      contract_id: prepared.input.contractId ?? null,
      sha256,
      size: buffer.length,
      data_snapshot: snapshot,
      missing_tags: missingTags,
      generated_by: ctx.userId,
      organization_id: prepared.organizationId,
      environment: prepared.environment,
    })
    .select('id')
    .single()

  if (registerError || !registered) {
    fail('REGISTER_FAILED', 'O documento não foi registrado; a geração foi cancelada.')
  }
  const documentId = String(registered.id)

  const files: GeneratedFileResult[] = []
  let acervoError: string | null = null

  for (const fileFormat of wantedFormats) {
    const fileName = finalNames.get(fileFormat)!
    const fileBuffer = fileFormat === 'docx' ? buffer : pdfBuffer
    if (!fileBuffer) continue // PDF indisponivel: reportado em error.

    let acervoFileId: string | null = null
    let downloadPath: string | null =
      `/api/documents/generated/${documentId}/download?format=${fileFormat}`

    if (saveToAcervo) {
      try {
        const orgName = await organizationName(ctx, admin, deps.cache)
        const save = deps.saveToAcervo ?? saveGeneratedToAcervo
        const saved = await save({
          organizationId: prepared.organizationId,
          environment: prepared.environment,
          organizationName: orgName,
          clientId: prepared.input.clientId,
          clientName: String(client!.name ?? 'Cliente'),
          fileName,
          format: fileFormat,
          mime: fileFormat === 'docx' ? DOCX_MIME : PDF_MIME,
          buffer: fileBuffer,
          documentType: String(template!.category ?? template!.name ?? ''),
          uploadedBy: ctx.userId,
        })
        acervoFileId = saved.acervoFileId
        downloadPath = saved.downloadPath
        const metaFile = meta.files.find((file) => file.format === fileFormat)
        if (metaFile) {
          metaFile.acervoFileId = saved.acervoFileId
          metaFile.fileName = saved.fileName
        }
      } catch (error) {
        acervoError =
          error instanceof Error
            ? error.message
            : 'Não foi possível salvar no Acervo; o documento ficou pendente para reenvio.'
      }
    }

    files.push({ format: fileFormat, fileName, acervoFileId, driveUrl: null, downloadPath })
  }

  if (saveToAcervo) {
    const wanted = meta.files.filter(
      (file) => file.format === 'docx' || pdfBuffer !== null
    )
    meta.acervoStatus =
      wanted.length > 0 && wanted.every((file) => file.acervoFileId) ? 'saved' : 'pending'
    snapshot[ACERVO_META_KEY] = meta
    await updateGeneratedAcervoState(admin, {
      documentId,
      organizationId: prepared.organizationId,
      environment: prepared.environment,
      meta,
      snapshot,
    })
  }

  await logAccessAudit({
    action: 'DOCUMENT_GENERATE',
    resource: 'document_template_versions',
    resourceId: String(version!.id),
    actorId: ctx.userId,
    environment: prepared.environment,
    organizationId: prepared.organizationId,
    ok: true,
    meta: {
      template_id: version!.template_id,
      client_id: prepared.input.clientId,
      document_id: documentId,
      sha256,
      mode: options.mode ?? 'final',
      missing_tags: missingTags,
      format,
      batch_id: options.batchId ?? null,
      acervo_status: meta.acervoStatus,
    },
  })

  return {
    documentId,
    buffer,
    missingTags,
    fileName: finalNames.get('docx') ?? withExtension(baseName, 'docx'),
    templateName: String(template!.name ?? ''),
    templateVersion: Number(version!.version),
    templateSha256: loaded.sha256,
    data: prepared.data,
    acervoStatus: meta.acervoStatus,
    files,
    error: pdfError ?? acervoError,
    savedClientData,
  }
}

/** Pendencias que bloqueiam ate a geracao avulsa (tag sem valor nao bloqueia). */
export function blockingPendencies(pendencies: Pendency[]): Pendency[] {
  // Compatibilidade da geracao avulsa: tag sem valor e menor sem data de
  // nascimento avisam (missingTags/pendencia no checklist), mas nao bloqueiam
  // quem ja gerava assim. No lote, qualquer pendencia bloqueia o item.
  const nonBlocking = new Set(['MISSING_TAG', 'UNMAPPED_TAG', 'BIRTH_DATE_MISSING'])
  return pendencies.filter((pendency) => !nonBlocking.has(pendency.code))
}

export async function generateDocument(
  ctx: SessionContext,
  input: GenerateDocumentInput,
  deps: DocumentServiceDeps = {}
): Promise<GeneratedDocument> {
  const prepared = await prepareDocument(ctx, input, deps)
  const blocking = blockingPendencies(prepared.pendencies)
  if (blocking.length > 0) {
    throw new DocumentTemplateError(
      blocking[0].message,
      blocking.map((pendency) => ({
        level: 'error' as const,
        code: pendency.code,
        message: pendency.message,
        tag: pendency.field,
      }))
    )
  }

  return generatePrepared(ctx, prepared, {
    format: input.format ?? 'docx',
    saveToAcervo: input.saveToAcervo === true,
    fileName: input.fileName,
    mode: input.mode,
    deps,
  })
}
