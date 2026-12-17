// Salvar/ler versões de modelo (Editor Visual + upload de Word).
//
// Fecha o caminho que faltava: o arquivo da versão precisa estar no Acervo
// (drive://<files.id>) para o motor gerar; o upload antigo ia para o bucket
// "templates" do Storage e a rota de versões rejeitava. Aqui o servidor
// recebe o DOCX (enviado ou regenerado do conteúdo do editor), guarda na
// pasta Acervo/<Organização>/Produção|Homologação/Modelos, indexa em `files` e cria a versão
// rascunho + bindings na mesma operação lógica.
//
// Colunas opcionais (docs/SQL-DOCUMENTOS-EDITOR-20261216.md):
// document_template_versions.editor_content e
// template_variable_bindings.binding_kind/fixed_text/manual_label.
// Pré-SQL o código degrada e AVISA no retorno (nunca finge que gravou):
// sem editor_content, reabrir a versão relê o DOCX; sem binding_kind,
// texto fixo/"perguntar ao gerar" não persistem (só vínculo de catálogo).

import { createHash, randomUUID } from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { logAccessAudit } from '@/lib/access-audit'
import { safeErrorLabel } from '@/lib/safe-log'
import type { SessionContext } from '@/lib/server-auth'
import { ensureFolderPath, trashOnDrive, uploadToDrive } from '@/lib/files/drive'
import { sanitizeSegment } from '@/lib/files/path'
import {
  resolveGoogleAcervoDrive,
  type ResolvedGoogleAcervoDrive,
} from '@/lib/google/acervo-drive'
import { GoogleConnectionError } from '@/lib/google/connection'
import {
  modeloVersaoDocType,
  modelosVersoesRoute,
  MSG_MODELOS_VERSOES_SEM_CONEXAO,
} from '@/lib/google/routine-switch'
import { analyzeTemplate } from './analyze'
import { DOCX_MIME } from './render'
import { buildDocxFromEditorDoc, validateEditorDoc, type EditorDocNode } from './editor-docx'
import {
  bindingFromRow,
  bindingToRow,
  isMissingColumnError,
  normalizeBindingInputs,
  type BindingWriteInput,
  type TemplateBinding,
} from './bindings'
import { DocumentTemplateError } from './types'
import { CATALOG_BY_SOURCE } from './catalog'

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Admin = ReturnType<typeof createServiceRoleClient>

export interface SaveTemplateFileInput {
  organizationId: string
  environment: string
  organizationName: string
  templateName: string
  version: number
  buffer: Buffer
  uploadedBy: number
}

export interface SavedTemplateFile {
  fileId: string
  storagePath: string
  sha256: string
  fileName: string
}

export type SaveTemplateFileFn = (input: SaveTemplateFileInput) => Promise<SavedTemplateFile>

export interface TemplateVersionDeps {
  admin?: Admin
  saveTemplateFile?: SaveTemplateFileFn
}

function fail(code: string, message: string): never {
  throw new DocumentTemplateError(message, [{ level: 'error', code, message }])
}

/** Erro de banco nunca genérico: loga a causa e devolve o motivo legível. */
function dbFail(code: string, message: string, error: unknown): never {
  const detail =
    error && typeof error === 'object'
      ? String((error as { message?: unknown }).message ?? '')
      : String(error ?? '')
  console.error(`[documents/template-versions] ${code}:`, safeErrorLabel(error))
  const reason = detail.trim().slice(0, 300)
  fail(code, reason ? `${message} Motivo: ${reason}` : message)
}

async function organizationName(admin: Admin, organizationId: string): Promise<string> {
  const { data } = await admin
    .from('organizations')
    .select('id, name')
    .eq('id', organizationId)
    .maybeSingle()
  if (!data?.name) fail('ORG_NOT_FOUND', 'Organização não encontrada.')
  return String(data.name)
}

/** Upload do DOCX do modelo para Acervo/<Organização>/Produção|Homologação/Modelos + índice. */
export const saveTemplateFileToAcervo: SaveTemplateFileFn = async (input) => {
  const admin = createServiceRoleClient()
  let destino: ResolvedGoogleAcervoDrive
  try {
    destino = await resolveGoogleAcervoDrive({
      route: modelosVersoesRoute({
        environment: input.environment as 'production' | 'test',
        organizationId: input.organizationId,
      }),
      environment: input.environment,
      organizationId: input.organizationId,
      organizationName: input.organizationName,
      module: 'documentos',
      actorId: input.uploadedBy,
      blockedMessage: MSG_MODELOS_VERSOES_SEM_CONEXAO,
    })
  } catch (error) {
    if (error instanceof GoogleConnectionError) {
      fail(error.code.toUpperCase(), error.message)
    }
    throw error
  }
  const token = destino.token
  // Sem cliente, módulo documentos = Modelos na árvore nova, tanto na
  // conta do escritório quanto na legada.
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
  const fileName = `${sanitizeSegment(input.templateName, 90)} - v${input.version}.docx`
  const uploaded = await uploadToDrive(
    { folderId, name: fileName, mime: DOCX_MIME, buffer: input.buffer },
    token
  )

  const fileId = randomUUID()
  const sha256 = createHash('sha256').update(input.buffer).digest('hex')
  const { error } = await admin.from('files').insert({
    id: fileId,
    organization_id: input.organizationId,
    environment: input.environment,
    module: 'documentos',
    document_type: modeloVersaoDocType(destino.route),
    client_id: null,
    name: fileName,
    mime: DOCX_MIME,
    size: input.buffer.length,
    sha256,
    drive_file_id: uploaded.id,
    drive_folder_id: folderId,
    uploaded_by: input.uploadedBy,
  })
  if (error) {
    await trashOnDrive(uploaded.id, token).catch(() => undefined)
    fail(
      'ACERVO_INDEX_FAILED',
      'Não foi possível indexar o modelo no Acervo. Confira em homologação se files.client_id aceita nulo para modelos.'
    )
  }
  return { fileId, storagePath: `drive://${fileId}`, sha256, fileName }
}

export interface CreateVersionResult {
  version: { id: string; version: number; status: string }
  tags: string[]
  /** false pré-SQL: conteúdo do editor não gravado (reabrir relê o DOCX). */
  editorContentSaved: boolean
  /** false pré-SQL: fixed/manual não gravados (só vínculo de catálogo). */
  bindingKindsSaved: boolean
  warnings: string[]
}

async function insertBindings(
  admin: Admin,
  bindings: BindingWriteInput[],
  scope: { versionId: string; organizationId: string; environment: string }
): Promise<{ bindingKindsSaved: boolean }> {
  if (bindings.length === 0) return { bindingKindsSaved: true }
  const withKinds = bindings.map((binding) => bindingToRow(binding, scope, true))
  const first = await admin.from('template_variable_bindings').insert(withKinds)
  if (!first.error) return { bindingKindsSaved: true }
  if (!isMissingColumnError(first.error)) {
    dbFail('BINDINGS_SAVE_FAILED', 'Não foi possível salvar as variáveis da versão.', first.error)
  }
  // Pré-SQL: grava o que a tabela atual aceita; fixed/manual viram tag sem
  // vínculo (source_key null) e o retorno avisa — geração não os inventa.
  const legacy = bindings.map((binding) => bindingToRow(binding, scope, false))
  const second = await admin.from('template_variable_bindings').insert(legacy)
  if (second.error) dbFail('BINDINGS_SAVE_FAILED', 'Não foi possível salvar as variáveis da versão.', second.error)
  return { bindingKindsSaved: false }
}

export interface CreateTemplateVersionInput {
  templateId: string
  /** DOCX pronto (upload) OU conteúdo do editor (regenera o DOCX). */
  buffer?: Buffer
  /** Conteúdo do editor: regenera o DOCX da versão a partir dele. */
  editorContent?: EditorDocNode | unknown
  /** Conteúdo do editor só como registro (o DOCX enviado continua mandando). */
  editorContentRecord?: unknown
  bindings?: unknown
}

/**
 * Cria versão rascunho a partir de DOCX ou do conteúdo do editor.
 * Bindings são completados com as etiquetas do arquivo sem vínculo
 * (sourceKey null), para a leitura da versão mostrar todas as etiquetas.
 */
export async function createTemplateVersion(
  ctx: SessionContext,
  input: CreateTemplateVersionInput,
  deps: TemplateVersionDeps = {}
): Promise<CreateVersionResult> {
  if (!ctx.organizationId) fail('ORG_REQUIRED', 'Sessão sem organização ativa.')
  const organizationId = ctx.organizationId as string
  const environment = ctx.environment
  const admin = deps.admin ?? createServiceRoleClient()
  const saveFile = deps.saveTemplateFile ?? saveTemplateFileToAcervo
  const warnings: string[] = []

  if (!UUID_RE.test(input.templateId)) fail('INVALID_TEMPLATE', 'Modelo inválido.')
  const bindings = normalizeBindingInputs(input.bindings)
  if (!bindings) fail('INVALID_BINDINGS', 'Vínculos de variáveis inválidos.')

  let buffer: Buffer
  let editorContent: unknown = null
  if (input.editorContent != null) {
    const built = buildDocxFromEditorDoc(input.editorContent)
    buffer = built.buffer
    editorContent = input.editorContent
  } else if (input.buffer && input.buffer.length > 0) {
    buffer = input.buffer
    if (input.editorContentRecord != null) {
      editorContent = validateEditorDoc(input.editorContentRecord)
    }
  } else {
    fail('FILE_REQUIRED', 'Envie o arquivo Word ou o conteúdo do editor.')
  }

  // Análise valida o DOCX (zip seguro, tags) antes de gravar qualquer coisa.
  const analysis = analyzeTemplate(buffer!)
  const tags = analysis.tags
  const errorIssues = analysis.issues.filter((issue) => issue.level === 'error')
  if (errorIssues.length > 0) {
    throw new DocumentTemplateError(errorIssues[0].message, analysis.issues)
  }
  for (const issue of analysis.issues) {
    if (issue.level === 'warning') warnings.push(issue.message)
  }

  const { data: template } = await admin
    .from('document_templates')
    .select('id, name')
    .eq('id', input.templateId)
    .eq('organization_id', organizationId)
    .eq('environment', environment)
    .maybeSingle()
  if (!template) fail('TEMPLATE_NOT_FOUND', 'Modelo não encontrado.')

  const { data: last } = await admin
    .from('document_template_versions')
    .select('version')
    .eq('template_id', input.templateId)
    .eq('environment', environment)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle()
  const versionNumber = Number(last?.version ?? 0) + 1

  const orgName = await organizationName(admin, organizationId)
  const saved = await saveFile({
    organizationId,
    environment,
    organizationName: orgName,
    templateName: String(template.name ?? 'Modelo'),
    version: versionNumber,
    buffer: buffer!,
    uploadedBy: ctx.userId,
  })

  const baseRow: Record<string, unknown> = {
    id: randomUUID(),
    template_id: input.templateId,
    version: versionNumber,
    storage_path: saved.storagePath,
    sha256: saved.sha256,
    status: 'draft',
    organization_id: organizationId,
    environment,
    created_by: ctx.userId,
  }
  let editorContentSaved = editorContent == null
  let created: { id: string; version: number; status: string } | null = null
  if (editorContent != null) {
    const attempt = await admin
      .from('document_template_versions')
      .insert({ ...baseRow, editor_content: editorContent })
      .select('id, version, status')
      .single()
    if (!attempt.error && attempt.data) {
      created = attempt.data
      editorContentSaved = true
    } else if (!isMissingColumnError(attempt.error)) {
      dbFail('VERSION_SAVE_FAILED', 'Não foi possível salvar a versão.', attempt.error)
    } else {
      warnings.push(
        'Conteúdo do editor não gravado no servidor (coluna editor_content pendente de SQL): o DOCX da versão foi salvo e reabrir relê o arquivo.'
      )
    }
  }
  if (!created) {
    const attempt = await admin
      .from('document_template_versions')
      .insert(baseRow)
      .select('id, version, status')
      .single()
    if (attempt.error || !attempt.data) dbFail('VERSION_SAVE_FAILED', 'Não foi possível salvar a versão.', attempt.error)
    created = attempt.data
  }

  // Completa etiquetas do arquivo sem binding informado.
  const boundTags = new Set(bindings!.map((binding) => binding.tag))
  const complete: BindingWriteInput[] = [
    ...bindings!,
    ...tags
      .filter((tag) => !boundTags.has(tag))
      .map((tag) => ({
        tag,
        // Etiqueta oficial do catálogo (ex.: representacao.frase do bloco
        // condicional) já nasce vinculada a si mesma.
        sourceKey: CATALOG_BY_SOURCE.has(tag) ? tag : null,
        required: false,
        formatter: null,
        kind: 'catalog' as const,
        fixedText: null,
        manualLabel: null,
      })),
  ]

  let bindingKindsSaved = true
  try {
    const result = await insertBindings(admin, complete, {
      versionId: created!.id,
      organizationId,
      environment,
    })
    bindingKindsSaved = result.bindingKindsSaved
  } catch (error) {
    await admin.from('document_template_versions').delete().eq('id', created!.id)
    throw error
  }
  if (!bindingKindsSaved && complete.some((binding) => binding.kind !== 'catalog')) {
    warnings.push(
      'Texto fixo / "perguntar ao gerar" não gravados no servidor (colunas binding_kind/fixed_text/manual_label pendentes de SQL).'
    )
  }

  await logAccessAudit({
    action: 'DOCUMENT_TEMPLATE_VERSION_CREATE',
    resource: 'document_template_versions',
    resourceId: created!.id,
    actorId: ctx.userId,
    environment,
    organizationId,
    ok: true,
    meta: { template_id: input.templateId, version: versionNumber, from_editor: editorContent != null },
  })

  return {
    version: created!,
    tags,
    editorContentSaved,
    bindingKindsSaved,
    warnings,
  }
}

/** Cria o modelo (document_templates) — antes só existia via tela legada. */
export async function createTemplate(
  ctx: SessionContext,
  input: { name: string; category?: string | null },
  deps: TemplateVersionDeps = {}
): Promise<{ id: string; name: string; category: string | null }> {
  if (!ctx.organizationId) fail('ORG_REQUIRED', 'Sessão sem organização ativa.')
  const admin = deps.admin ?? createServiceRoleClient()
  const name = String(input.name ?? '').trim()
  if (!name || name.length > 200) fail('INVALID_TEMPLATE', 'Informe o nome do modelo.')
  const category = input.category ? String(input.category).trim().slice(0, 100) : null

  // Schema real: file_url é NOT NULL sem default e não existe created_by.
  // Modelo recém-criado ainda não tem arquivo: file_url '' = "sem arquivo
  // ainda" — publicar a primeira versão sobrescreve com o storage_path
  // (drive://...) e os fluxos novos leem pelas versões, não por file_url.
  const { data, error } = await admin
    .from('document_templates')
    .insert({
      name,
      category,
      file_url: '',
      organization_id: ctx.organizationId,
      environment: ctx.environment,
    })
    .select('id, name, category')
    .single()
  if (error || !data) {
    dbFail('TEMPLATE_SAVE_FAILED', 'Não foi possível criar o modelo.', error)
  }
  await logAccessAudit({
    action: 'DOCUMENT_TEMPLATE_CREATE',
    resource: 'document_templates',
    resourceId: data!.id,
    actorId: ctx.userId,
    environment: ctx.environment,
    organizationId: ctx.organizationId as string,
    ok: true,
    meta: { name },
  })
  return data!
}

export interface TemplateVersionDetail {
  version: {
    id: string
    template_id: string
    version: number
    status: string
    sha256: string | null
    created_at: string | null
  }
  template: { id: string; name: string; category: string | null }
  tags: string[]
  bindings: TemplateBinding[]
  /** Conteúdo do editor salvo (null pré-SQL ou versão vinda de Word). */
  editorContent: unknown | null
  downloadPath: string
}

/** Lê uma versão (tags + bindings + conteúdo) para editar sem reenviar Word. */
export async function getTemplateVersion(
  ctx: SessionContext,
  templateId: string,
  versionId: string,
  deps: TemplateVersionDeps = {}
): Promise<TemplateVersionDetail> {
  if (!ctx.organizationId) fail('ORG_REQUIRED', 'Sessão sem organização ativa.')
  const organizationId = ctx.organizationId as string
  const environment = ctx.environment
  const admin = deps.admin ?? createServiceRoleClient()
  if (!UUID_RE.test(templateId) || !UUID_RE.test(versionId)) {
    fail('INVALID_TEMPLATE', 'Modelo ou versão inválida.')
  }

  const columns =
    'id, template_id, version, status, sha256, created_at, storage_path'
  let result = await admin
    .from('document_template_versions')
    .select(`${columns}, editor_content`)
    .eq('id', versionId)
    .eq('template_id', templateId)
    .eq('organization_id', organizationId)
    .eq('environment', environment)
    .maybeSingle()
  if (result.error && isMissingColumnError(result.error)) {
    result = await admin
      .from('document_template_versions')
      .select(columns)
      .eq('id', versionId)
      .eq('template_id', templateId)
      .eq('organization_id', organizationId)
      .eq('environment', environment)
      .maybeSingle()
  }
  if (result.error || !result.data) fail('VERSION_NOT_FOUND', 'Versão não encontrada.')
  const version = result.data as Record<string, any>

  const { data: template } = await admin
    .from('document_templates')
    .select('id, name, category')
    .eq('id', templateId)
    .eq('organization_id', organizationId)
    .eq('environment', environment)
    .maybeSingle()
  if (!template) fail('TEMPLATE_NOT_FOUND', 'Modelo não encontrado.')

  let bindingsResult: { data: unknown; error: unknown } = await admin
    .from('template_variable_bindings')
    .select('tag, source_key, is_required, formatter, binding_kind, fixed_text, manual_label')
    .eq('version_id', versionId)
    .eq('organization_id', organizationId)
    .eq('environment', environment)
  if (bindingsResult.error && isMissingColumnError(bindingsResult.error)) {
    bindingsResult = await admin
      .from('template_variable_bindings')
      .select('tag, source_key, is_required, formatter')
      .eq('version_id', versionId)
      .eq('organization_id', organizationId)
      .eq('environment', environment)
  }
  const bindings = ((bindingsResult.data ?? []) as Array<Record<string, unknown>>)
    .map(bindingFromRow)
    .filter((binding) => binding.tag)

  return {
    version: {
      id: String(version.id),
      template_id: String(version.template_id),
      version: Number(version.version),
      status: String(version.status),
      sha256: version.sha256 ?? null,
      created_at: version.created_at ?? null,
    },
    template: {
      id: String(template.id),
      name: String(template.name ?? ''),
      category: template.category ?? null,
    },
    tags: [...new Set(bindings.map((binding) => binding.tag))].sort(),
    bindings,
    editorContent: version.editor_content ?? null,
    downloadPath: `/api/documents/templates/${templateId}/versions/${versionId}/download`,
  }
}

/**
 * Substitui os bindings de uma versão rascunho/em revisão.
 * Versão publicada é imutável: editar cria nova versão.
 */
export async function replaceVersionBindings(
  ctx: SessionContext,
  templateId: string,
  versionId: string,
  bindingsInput: unknown,
  deps: TemplateVersionDeps = {}
): Promise<{ bindingKindsSaved: boolean; warnings: string[] }> {
  if (!ctx.organizationId) fail('ORG_REQUIRED', 'Sessão sem organização ativa.')
  const organizationId = ctx.organizationId as string
  const environment = ctx.environment
  const admin = deps.admin ?? createServiceRoleClient()
  const bindings = normalizeBindingInputs(bindingsInput)
  if (!bindings) fail('INVALID_BINDINGS', 'Vínculos de variáveis inválidos.')

  const detail = await getTemplateVersion(ctx, templateId, versionId, deps)
  if (detail.version.status === 'published' || detail.version.status === 'retired') {
    fail(
      'VERSION_IMMUTABLE',
      'Versão publicada não é editável: salve uma nova versão rascunho com as alterações.'
    )
  }

  const { error: deleteError } = await admin
    .from('template_variable_bindings')
    .delete()
    .eq('version_id', versionId)
    .eq('organization_id', organizationId)
    .eq('environment', environment)
  if (deleteError) dbFail('BINDINGS_SAVE_FAILED', 'Não foi possível salvar as variáveis da versão.', deleteError)

  const { bindingKindsSaved } = await insertBindings(admin, bindings, {
    versionId,
    organizationId,
    environment,
  })
  const warnings: string[] = []
  if (!bindingKindsSaved && bindings.some((binding) => binding.kind !== 'catalog')) {
    warnings.push(
      'Texto fixo / "perguntar ao gerar" não gravados no servidor (colunas pendentes de SQL).'
    )
  }
  await logAccessAudit({
    action: 'DOCUMENT_TEMPLATE_BINDINGS_UPDATE',
    resource: 'document_template_versions',
    resourceId: versionId,
    actorId: ctx.userId,
    environment,
    organizationId,
    ok: true,
    meta: { template_id: templateId, bindings: bindings.length },
  })
  return { bindingKindsSaved, warnings }
}

export interface TemplateRemovalResult {
  action: 'archived' | 'deleted'
  templateId: string
  name: string
  versionsAffected: number
  generatedDocuments: number
  message: string
}

/**
 * Arquivar × apagar, regra de sistema jurídico:
 * - modelo já publicado (ou com documento gerado) NUNCA apaga: arquiva
 *   retirando todas as versões de uso. Histórico, versões, documentos
 *   gerados e Acervo ficam intactos; sem versão publicada ele some da
 *   geração (lote e avulsa só geram de versão publicada).
 * - apagar de verdade só rascunho nunca publicado e sem documento gerado.
 */
export function decideTemplateRemoval(
  versions: Array<{ status: string }>,
  generatedDocuments: number
): 'archived' | 'deleted' {
  const everPublished = versions.some(
    (version) => version.status === 'published' || version.status === 'retired'
  )
  return everPublished || generatedDocuments > 0 ? 'archived' : 'deleted'
}

/** Modelo arquivado = tem versões e nenhuma em uso (todas retiradas). */
export function isArchivedTemplate(versions: Array<{ status: string }>): boolean {
  return versions.length > 0 && versions.every((version) => version.status === 'retired')
}

export async function archiveOrDeleteTemplate(
  ctx: SessionContext,
  templateId: string,
  deps: TemplateVersionDeps = {}
): Promise<TemplateRemovalResult> {
  if (!ctx.organizationId) fail('ORG_REQUIRED', 'Sessão sem organização ativa.')
  if (!UUID_RE.test(templateId)) fail('TEMPLATE_NOT_FOUND', 'Modelo não encontrado.')
  const admin = deps.admin ?? createServiceRoleClient()
  const scope = { organizationId: ctx.organizationId, environment: ctx.environment }

  const { data: template, error: templateError } = await admin
    .from('document_templates')
    .select('id, name')
    .eq('id', templateId)
    .eq('organization_id', scope.organizationId)
    .eq('environment', scope.environment)
    .maybeSingle()
  if (templateError) dbFail('TEMPLATE_LOAD_FAILED', 'Não foi possível carregar o modelo.', templateError)
  if (!template) fail('TEMPLATE_NOT_FOUND', 'Modelo não encontrado nesta organização/ambiente.')

  const { data: versions, error: versionsError } = await admin
    .from('document_template_versions')
    .select('id, status')
    .eq('template_id', templateId)
    .eq('organization_id', scope.organizationId)
    .eq('environment', scope.environment)
  if (versionsError) dbFail('TEMPLATE_LOAD_FAILED', 'Não foi possível carregar as versões do modelo.', versionsError)
  const versionRows = (versions ?? []) as Array<{ id: string; status: string }>
  const versionIds = versionRows.map((version) => version.id)

  let generatedDocuments = 0
  if (versionIds.length > 0) {
    const { data: generated, error: generatedError } = await admin
      .from('generated_documents')
      .select('id')
      .in('template_version_id', versionIds)
      .eq('organization_id', scope.organizationId)
      .eq('environment', scope.environment)
    if (generatedError) {
      dbFail('TEMPLATE_LOAD_FAILED', 'Não foi possível conferir os documentos gerados deste modelo.', generatedError)
    }
    generatedDocuments = (generated ?? []).length
  }

  const action = decideTemplateRemoval(versionRows, generatedDocuments)
  const name = String(template!.name ?? '')

  if (action === 'archived') {
    const active = versionRows.filter((version) => version.status !== 'retired')
    if (active.length === 0) {
      fail('TEMPLATE_ALREADY_ARCHIVED', `O modelo "${name}" já está arquivado.`)
    }
    const { data: updated, error: updateError } = await admin
      .from('document_template_versions')
      .update({ status: 'retired' })
      .eq('template_id', templateId)
      .eq('organization_id', scope.organizationId)
      .eq('environment', scope.environment)
      .in('id', active.map((version) => version.id))
      .select('id')
    if (updateError) dbFail('TEMPLATE_ARCHIVE_FAILED', `Não foi possível arquivar o modelo "${name}".`, updateError)
    if (!updated || updated.length !== active.length) {
      fail(
        'TEMPLATE_ARCHIVE_FAILED',
        `Não foi possível arquivar o modelo "${name}": ${updated?.length ?? 0} de ${active.length} versões foram retiradas. Nada foi dado como arquivado.`
      )
    }
    await logAccessAudit({
      action: 'DOCUMENT_TEMPLATE_ARCHIVE',
      resource: 'document_templates',
      resourceId: templateId,
      actorId: ctx.userId,
      environment: ctx.environment,
      organizationId: scope.organizationId,
      ok: true,
      meta: { name, versionsRetired: active.length, generatedDocuments },
    })
    return {
      action,
      templateId,
      name,
      versionsAffected: active.length,
      generatedDocuments,
      message:
        `Modelo "${name}" arquivado: ele não gera mais documentos, e o histórico ` +
        `(${generatedDocuments} documento(s) gerado(s), versões e Acervo) foi preservado.`,
    }
  }

  // Apagar de verdade: só rascunho nunca publicado e sem documento gerado.
  if (versionIds.length > 0) {
    const { error: bindingsError } = await admin
      .from('template_variable_bindings')
      .delete()
      .in('version_id', versionIds)
      .eq('organization_id', scope.organizationId)
      .eq('environment', scope.environment)
    if (bindingsError) dbFail('TEMPLATE_DELETE_FAILED', `Não foi possível apagar o modelo "${name}".`, bindingsError)
    const { data: deletedVersions, error: versionsDeleteError } = await admin
      .from('document_template_versions')
      .delete()
      .eq('template_id', templateId)
      .eq('organization_id', scope.organizationId)
      .eq('environment', scope.environment)
      .select('id')
    if (versionsDeleteError) {
      dbFail('TEMPLATE_DELETE_FAILED', `Não foi possível apagar o modelo "${name}".`, versionsDeleteError)
    }
    if (!deletedVersions || deletedVersions.length !== versionIds.length) {
      fail('TEMPLATE_DELETE_FAILED', `Não foi possível apagar todas as versões do modelo "${name}". Nada foi dado como apagado.`)
    }
  }
  // Variáveis do fluxo legado, se existirem para este modelo.
  await admin.from('template_variables').delete().eq('template_id', templateId)
  const { data: deleted, error: deleteError } = await admin
    .from('document_templates')
    .delete()
    .eq('id', templateId)
    .eq('organization_id', scope.organizationId)
    .eq('environment', scope.environment)
    .select('id')
  if (deleteError) dbFail('TEMPLATE_DELETE_FAILED', `Não foi possível apagar o modelo "${name}".`, deleteError)
  if (!deleted || deleted.length !== 1) {
    fail('TEMPLATE_DELETE_FAILED', `O modelo "${name}" não foi apagado (nenhuma linha removida). Confira organização e ambiente.`)
  }
  await logAccessAudit({
    action: 'DOCUMENT_TEMPLATE_DELETE',
    resource: 'document_templates',
    resourceId: templateId,
    actorId: ctx.userId,
    environment: ctx.environment,
    organizationId: scope.organizationId,
    ok: true,
    meta: { name, versionsDeleted: versionIds.length },
  })
  return {
    action,
    templateId,
    name,
    versionsAffected: versionIds.length,
    generatedDocuments: 0,
    message: `Modelo "${name}" apagado. Era rascunho nunca publicado, sem documento gerado.`,
  }
}
