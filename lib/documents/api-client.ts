// Cliente tipado das rotas /api/documents/* (uso no navegador).
// Centraliza tratamento de erro para a UI nao repetir fetch em cada tela.

export interface DocumentTemplateSummary {
  id: string
  name: string
  category: string | null
  environment: string
  created_at: string
}

export interface DocumentVersionSummary {
  id: string
  template_id: string
  version: number
  status: 'draft' | 'review' | 'published' | 'retired' | 'legacy'
  sha256: string | null
  approved_at: string | null
  created_at: string
}

export interface ResolvedKitPiece {
  label: string
  templateId: string | null
  templateName: string | null
}

export interface ResolvedKit {
  key: string
  label: string
  description: string
  pieces: ResolvedKitPiece[]
  missingPieces: string[]
}

export interface TemplateListResponse {
  success: boolean
  templates: DocumentTemplateSummary[]
  versions: DocumentVersionSummary[]
  /** Kits resolvidos pelo backend (lib/documents/kits.ts). */
  kits?: ResolvedKit[]
}

export interface DocumentIssuePayload {
  level: 'error' | 'warning'
  code: string
  message: string
  tag?: string
}

export interface AnalyzeResult {
  success: boolean
  tags: string[]
  issues: DocumentIssuePayload[]
  stats: { bytes: number; entries: number; uncompressedBytes: number }
}

export type BindingKind = 'catalog' | 'fixed' | 'manual'

export interface BindingInput {
  tag: string
  sourceKey?: string | null
  required?: boolean
  formatter?: string | null
  /** catalog (padrão) | fixed (texto fixo) | manual (perguntar ao gerar). */
  kind?: BindingKind
  fixedText?: string | null
  manualLabel?: string | null
}

export interface TemplateBindingSummary extends BindingInput {
  kind: BindingKind
}

export interface SaveVersionResult {
  success: boolean
  version: { id: string; version: number; status: string }
  tags?: string[]
  /** false pré-SQL: conteúdo do editor não gravado (reabrir relê o DOCX). */
  editorContentSaved?: boolean
  /** false pré-SQL: texto fixo/"perguntar ao gerar" não gravados. */
  bindingKindsSaved?: boolean
  warnings?: string[]
}

export interface GenerateInput {
  templateVersionId: string
  clientId: number
  client2Id?: number | null
  processId?: number | null
  contractId?: number | null
  productId?: number | null
  lawyerId?: number | null
  overrides?: Record<string, string>
  manualValues?: Record<string, string>
  confirmedFields?: string[]
  mode?: 'preview' | 'final'
  /** Salva no Acervo do cliente no servidor, na mesma geração. */
  saveToAcervo?: boolean
  fileName?: string
}

export interface GeneratedFile {
  blob: Blob
  fileName: string
  missingTags: string[]
  documentId: string | null
  acervoStatus: string | null
}

export class DocumentsApiError extends Error {
  readonly status: number
  readonly issues: DocumentIssuePayload[]

  constructor(message: string, status: number, issues: DocumentIssuePayload[] = []) {
    super(message)
    this.name = 'DocumentsApiError'
    this.status = status
    this.issues = issues
  }
}

async function readJson(response: Response): Promise<any> {
  return response.json().catch(() => ({}))
}

async function ensureJson<T>(response: Response): Promise<T> {
  const data = await readJson(response)
  if (!response.ok) {
    throw new DocumentsApiError(
      data?.error || 'Falha ao processar a solicitacao.',
      response.status,
      Array.isArray(data?.issues) ? data.issues : []
    )
  }
  return data as T
}

export async function listDocumentTemplates(): Promise<TemplateListResponse> {
  return ensureJson<TemplateListResponse>(
    await fetch('/api/documents/templates', { credentials: 'same-origin' })
  )
}

export interface TemplateRemovalResult {
  success: boolean
  action: 'archived' | 'deleted'
  templateId: string
  name: string
  versionsAffected: number
  generatedDocuments: number
  message: string
}

/** Arquiva (publicado/com histórico) ou apaga (rascunho nunca publicado). */
export async function removeDocumentTemplate(templateId: string): Promise<TemplateRemovalResult> {
  return ensureJson<TemplateRemovalResult>(
    await fetch(`/api/documents/templates/${encodeURIComponent(templateId)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    })
  )
}

export async function deleteGeneratedDocument(
  documentId: string
): Promise<{ success: boolean; message: string }> {
  return ensureJson(
    await fetch(`/api/documents/generated/${encodeURIComponent(documentId)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    })
  )
}

export async function analyzeTemplateFile(file: File): Promise<AnalyzeResult> {
  const form = new FormData()
  form.append('file', file)
  return ensureJson<AnalyzeResult>(
    await fetch('/api/documents/templates/analyze', {
      method: 'POST',
      body: form,
      credentials: 'same-origin',
    })
  )
}

export async function createTemplateVersion(
  templateId: string,
  input: { storagePath: string; tags: BindingInput[] }
): Promise<{ success: boolean; version: { id: string; version: number; status: string } }> {
  return ensureJson(
    await fetch(`/api/documents/templates/${encodeURIComponent(templateId)}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      credentials: 'same-origin',
    })
  )
}

export async function publishTemplateVersion(
  templateId: string,
  versionId: string
): Promise<{ success: boolean; version: { id: string; version: number } }> {
  return ensureJson(
    await fetch(`/api/documents/templates/${encodeURIComponent(templateId)}/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionId }),
      credentials: 'same-origin',
    })
  )
}

export async function submitTemplateVersionForReview(
  templateId: string,
  versionId: string
): Promise<{ success: boolean; version: { id: string; version: number; status: string } }> {
  return ensureJson(
    await fetch(`/api/documents/templates/${encodeURIComponent(templateId)}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionId }),
      credentials: 'same-origin',
    })
  )
}

export async function generateDocumentFile(input: GenerateInput): Promise<GeneratedFile> {
  const response = await fetch('/api/documents/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    credentials: 'same-origin',
  })

  if (!response.ok) {
    const data = await readJson(response)
    throw new DocumentsApiError(
      data?.error || 'Falha ao gerar o documento.',
      response.status,
      Array.isArray(data?.issues) ? data.issues : []
    )
  }

  const disposition = response.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename\*=UTF-8''([^;]+)/i)
  const fileName = match ? decodeURIComponent(match[1]) : 'documento.docx'
  const missingTags = (response.headers.get('X-Missing-Tags') || '').split(',').filter(Boolean)
  const documentId = response.headers.get('X-Document-Id')

  return { blob: await response.blob(), fileName, missingTags, documentId, acervoStatus: response.headers.get('X-Acervo-Status') }
}

export interface GeneratedDocumentSummary {
  id: string
  template_version_id: string
  client_id: number | null
  sha256: string
  size: number
  missing_tags: string[]
  status: string
  created_at: string
  template_label: string | null
  // Campos do lote/Acervo (opcionais: rotas antigas não os retornam).
  file_name?: string | null
  client_name?: string | null
  batch_id?: string | null
  acervo_status?: string | null
  /** Rota interna com permissão; link direto do Drive nunca é exposto. */
  download_path?: string | null
}

export async function listGeneratedDocuments(
  clientId?: number
): Promise<{ success: boolean; documents: GeneratedDocumentSummary[] }> {
  const query = clientId ? `?clientId=${encodeURIComponent(String(clientId))}` : ''
  return ensureJson(
    await fetch(`/api/documents/generated${query}`, { credentials: 'same-origin' })
  )
}

export async function downloadSeedTemplate(
  preset: string,
  fields: string[]
): Promise<{ blob: Blob; fileName: string }> {
  const response = await fetch('/api/documents/templates/seed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ preset, fields }),
    credentials: 'same-origin',
  })

  if (!response.ok) {
    const data = await readJson(response)
    throw new DocumentsApiError(
      data?.error || 'Falha ao gerar o modelo-semente.',
      response.status,
      Array.isArray(data?.issues) ? data.issues : []
    )
  }

  const disposition = response.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename\*=UTF-8''([^;]+)/i)
  return {
    blob: await response.blob(),
    fileName: match ? decodeURIComponent(match[1]) : 'modelo-semente.docx',
  }
}

// ---------------------------------------------------------------------------
// Modelos: criar, salvar versão (editor/upload), ler versão, bindings
// ---------------------------------------------------------------------------

/** Cria modelo novo; com editorContent já salva a 1ª versão rascunho. */
export async function createDocumentTemplate(input: {
  name: string
  category?: string | null
  editorContent?: unknown
  bindings?: BindingInput[]
}): Promise<SaveVersionResult & { template: DocumentTemplateSummary }> {
  return ensureJson(
    await fetch('/api/documents/templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      credentials: 'same-origin',
    })
  )
}

/** Salva versão rascunho regenerando o DOCX do conteúdo do editor. */
export async function saveTemplateVersionFromEditor(
  templateId: string,
  input: { editorContent: unknown; bindings: BindingInput[] }
): Promise<SaveVersionResult> {
  return ensureJson(
    await fetch(`/api/documents/templates/${encodeURIComponent(templateId)}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      credentials: 'same-origin',
    })
  )
}

/** Salva versão rascunho a partir do Word enviado (servidor guarda no Acervo). */
export async function uploadTemplateVersion(
  templateId: string,
  input: { file: File; bindings: BindingInput[]; editorContent?: unknown }
): Promise<SaveVersionResult> {
  const form = new FormData()
  form.append('file', input.file)
  form.append('bindings', JSON.stringify(input.bindings))
  if (input.editorContent != null) form.append('editorContent', JSON.stringify(input.editorContent))
  return ensureJson(
    await fetch(`/api/documents/templates/${encodeURIComponent(templateId)}/versions/upload`, {
      method: 'POST',
      body: form,
      credentials: 'same-origin',
    })
  )
}

export interface TemplateVersionDetail {
  success: boolean
  version: DocumentVersionSummary & { created_at: string | null }
  template: DocumentTemplateSummary
  tags: string[]
  bindings: TemplateBindingSummary[]
  editorContent: unknown | null
  downloadPath: string
}

/** Lê versão existente (tags + bindings + conteúdo) para editar sem reenviar Word. */
export async function getTemplateVersion(
  templateId: string,
  versionId: string
): Promise<TemplateVersionDetail> {
  return ensureJson(
    await fetch(
      `/api/documents/templates/${encodeURIComponent(templateId)}/versions/${encodeURIComponent(versionId)}`,
      { credentials: 'same-origin' }
    )
  )
}

/** Baixa o DOCX da versão (para reler no editor quando não há editorContent). */
export async function downloadTemplateVersionFile(
  templateId: string,
  versionId: string
): Promise<Blob> {
  const response = await fetch(
    `/api/documents/templates/${encodeURIComponent(templateId)}/versions/${encodeURIComponent(versionId)}/download`,
    { credentials: 'same-origin' }
  )
  if (!response.ok) {
    const data = await readJson(response)
    throw new DocumentsApiError(data?.error || 'Falha ao baixar o modelo.', response.status)
  }
  return response.blob()
}

/** Substitui bindings de versão rascunho/em revisão (publicada é imutável). */
export async function updateTemplateVersionBindings(
  templateId: string,
  versionId: string,
  bindings: BindingInput[]
): Promise<{ success: boolean; bindingKindsSaved: boolean; warnings: string[] }> {
  return ensureJson(
    await fetch(
      `/api/documents/templates/${encodeURIComponent(templateId)}/versions/${encodeURIComponent(versionId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bindings }),
        credentials: 'same-origin',
      }
    )
  )
}

// ---------------------------------------------------------------------------
// Geração em lote (contrato do backend; não alterar os nomes dos campos)
// ---------------------------------------------------------------------------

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

export interface BatchPendency {
  code: string
  message: string
  field?: string
  fieldLabel?: string
  savesToRegistry?: boolean
}

export interface BatchReadinessItem {
  index: number
  ready: boolean
  pendencies: BatchPendency[]
  missingTags: string[]
  fileNameSuggestion: string
  minor?: {
    isMinor: boolean
    kind: string
    guardianName?: string | null
    guardianRelation?: string | null
  } | null
}

export interface BatchGeneratedFile {
  format: 'docx' | 'pdf'
  fileName: string
  acervoFileId?: string | null
  /** Sempre null no backend: abrir/baixar é pelo downloadPath interno. */
  driveUrl?: string | null
  downloadPath?: string | null
}

export interface BatchResultItem {
  index: number
  status: string
  generatedDocumentId?: string | null
  fileName?: string | null
  files: BatchGeneratedFile[]
  missingTags: string[]
  error?: string | null
  acervoStatus: string
  savedClientData?: Array<{ clientId: number; clientName: string; column: string; label: string }>
}

export type BatchFormat = 'docx' | 'pdf' | 'both'

export async function checkBatchReadiness(
  items: BatchItemInput[]
): Promise<{ items: BatchReadinessItem[] }> {
  return ensureJson(
    await fetch('/api/documents/readiness', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
      credentials: 'same-origin',
    })
  )
}

export async function generateBatch(input: {
  items: BatchItemInput[]
  format: BatchFormat
  saveToAcervo: boolean
}): Promise<{ batchId: string; results: BatchResultItem[] }> {
  return ensureJson(
    await fetch('/api/documents/generate-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      credentials: 'same-origin',
    })
  )
}

export async function retryAcervoSave(generatedDocumentId: string): Promise<BatchResultItem> {
  return ensureJson(
    await fetch(
      `/api/documents/generated/${encodeURIComponent(generatedDocumentId)}/retry-acervo`,
      { method: 'POST', credentials: 'same-origin' }
    )
  )
}

export interface SavedClientFieldResult {
  clientId: number
  clientName: string
  column: string
  label: string
  value?: string
}

/**
 * Botão "Confirmar e gravar no cadastro": grava NA HORA, no clique, com
 * retorno conferido pelo servidor. Não depende de gerar o documento depois.
 * Erro volta legível (DocumentsApiError) e nada é marcado como confirmado.
 */
export async function saveCompletedClientData(input: {
  templateId: string
  clientId: number
  secondClientId?: number | null
  values: Record<string, string>
  replaceFrom?: Record<string, string>
}): Promise<{ saved: SavedClientFieldResult[] }> {
  return ensureJson(
    await fetch('/api/documents/complete-client-data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      credentials: 'same-origin',
    })
  )
}
