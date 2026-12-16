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

export interface TemplateListResponse {
  success: boolean
  templates: DocumentTemplateSummary[]
  versions: DocumentVersionSummary[]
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

export interface BindingInput {
  tag: string
  sourceKey?: string | null
  required?: boolean
  formatter?: string | null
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
  mode?: 'preview' | 'final'
}

export interface GeneratedFile {
  blob: Blob
  fileName: string
  missingTags: string[]
  documentId: string | null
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

  return { blob: await response.blob(), fileName, missingTags, documentId }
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
