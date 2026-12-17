export const STORAGE_BUCKETS = ['client_documents', 'templates', 'marketing'] as const
export type StorageBucket = (typeof STORAGE_BUCKETS)[number]

function isBucket(value: string): value is StorageBucket {
  return (STORAGE_BUCKETS as readonly string[]).includes(value)
}

// ---------------------------------------------------------------------------
// Acervo no Google Drive
//
// O binário vive no Drive; no banco gravamos `drive://<uuid>` no campo que
// antes guardava o caminho do Supabase. Isso mantém leitura híbrida: arquivos
// antigos continuam abrindo pelo caminho original.
// ---------------------------------------------------------------------------

const DRIVE_PREFIX = 'drive://'
const DRIVE_ID_RE = /^drive:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
const BLOCO_BYTES = 3 * 1024 * 1024

const MODULO_POR_BUCKET: Record<StorageBucket, 'clientes' | 'documentos' | 'marketing'> = {
  client_documents: 'clientes',
  templates: 'documentos',
  marketing: 'marketing',
}

/** Id do registro no Acervo quando o valor é um caminho `drive://`. */
export function driveFileId(value: string): string | null {
  const match = String(value || '').trim().match(DRIVE_ID_RE)
  return match ? match[1] : null
}

async function sha256DoArquivo(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Envia ao Acervo e devolve `drive://<id>`, ou `null` quando o Acervo não está
 * configurado neste ambiente (aí o chamador mantém o Supabase).
 */
async function uploadAoAcervo(
  bucket: StorageBucket,
  file: File,
  options: { clientId?: string } = {}
): Promise<string | null> {
  const modulo = MODULO_POR_BUCKET[bucket]
  // Modelo do fluxo antigo também é modelo: no Acervo cai em
  // Documentos/Modelos, igual às versões do editor (nunca solto em Documentos).
  const documentType = bucket === 'templates' ? 'modelo' : undefined
  const clientId = options.clientId ? Number(options.clientId) : undefined
  const clienteValido = Number.isInteger(clientId) && Number(clientId) > 0 ? clientId : undefined

  const sessaoRes = await fetch('/api/files', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'upload_session',
      purpose: 'acervo_manual',
      module: modulo,
      document_type: documentType,
      client_id: clienteValido,
      name: file.name,
      mime: file.type || 'application/octet-stream',
      size: file.size,
    }),
  })
  // 503 só acontece no legado do Al sem Drive configurado (reserva
  // Supabase). Tenant sem conexão recebe 409 e NÃO cai para reserva.
  if (sessaoRes.status === 503) return null
  const sessao = await sessaoRes.json().catch(() => ({}))
  if (!sessaoRes.ok) throw new Error(sessao?.error || 'Falha ao iniciar o envio.')

  let arquivoDriveId = ''
  for (let inicio = 0; inicio < file.size; inicio += BLOCO_BYTES) {
    const fim = Math.min(inicio + BLOCO_BYTES, file.size)
    const dados = new FormData()
    dados.append('upload_url', String(sessao.upload_url))
    dados.append('module', modulo)
    dados.append('start', String(inicio))
    dados.append('total', String(file.size))
    dados.append('chunk', file.slice(inicio, fim), file.name)
    const res = await fetch('/api/files/chunk', { method: 'POST', credentials: 'same-origin', body: dados })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json?.error || 'Falha ao enviar um bloco do arquivo.')
    if (json?.drive_file_id) arquivoDriveId = String(json.drive_file_id)
  }
  if (!arquivoDriveId) throw new Error('O Drive não confirmou o arquivo enviado.')

  const hash = await sha256DoArquivo(file)
  const fimRes = await fetch('/api/files', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'complete',
      purpose: 'acervo_manual',
      storage_route: sessao.storage_route,
      module: modulo,
      document_type: documentType,
      client_id: clienteValido,
      file_id: sessao.file_id,
      folder_id: sessao.folder_id,
      drive_file_id: arquivoDriveId,
      name: file.name,
      mime: file.type,
      size: file.size,
      sha256: hash,
    }),
  })
  const fimJson = await fimRes.json().catch(() => ({}))
  if (!fimRes.ok) throw new Error(fimJson?.error || 'Falha ao indexar o arquivo.')

  return DRIVE_PREFIX + String(sessao.file_id)
}

// ---------------------------------------------------------------------------
// Supabase Storage (legado)
// ---------------------------------------------------------------------------

function decodePath(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** Caminhos relativos sao o formato gravado apos remover as URLs publicas. */
function isRelativeStoragePath(value: string): boolean {
  if (!value || value.length > 500) return false
  if (value.startsWith('/') || value.endsWith('/') || value.includes('//')) return false
  if (value.includes('..') || value.includes('\\')) return false
  if (/[?#\0]/.test(value)) return false
  // URL absoluta ou outro esquema (http:, data:, ...) nao e um path.
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return false
  return true
}

/** Extrai o path de URLs antigas ou do path relativo gravado no banco. */
export function storagePathFromUrl(
  input: string,
  bucket: StorageBucket
): string | null {
  const raw = input.trim()
  if (!raw) return null
  // Caminho do Acervo: devolvido como está para o chamador (removeStorageFile
  // e storageUrl já tratam drive://). Sem isso, exclusões doDrive eram perdidas.
  if (driveFileId(raw)) return raw

  try {
    const parsed = new URL(raw)
    const markers = [
      `/storage/v1/object/public/${bucket}/`,
      `/storage/v1/object/sign/${bucket}/`,
    ]

    for (const marker of markers) {
      const index = parsed.pathname.indexOf(marker)
      if (index >= 0) {
        const path = decodePath(parsed.pathname.slice(index + marker.length))
        if (path && !path.includes('..') && !path.startsWith('/')) return path
      }
    }
  } catch {
    // Nao e uma URL absoluta: pode ser um path relativo.
  }

  if (!isRelativeStoragePath(raw)) return null
  const decoded = decodePath(raw)
  return isRelativeStoragePath(decoded) ? decoded : null
}

/**
 * Converte uma URL publica antiga em uma URL do nosso servidor, que valida a
 * sessao e redireciona para uma URL assinada. URLs externas (ex.: fallback de
 * imagem) passam sem alteracao. Caminhos do Acervo viram a rota autenticada.
 */
export function storageUrl(input: string, bucket: StorageBucket): string {
  const id = driveFileId(input)
  if (id) return `/api/files/${id}`

  const path = storagePathFromUrl(input, bucket)
  if (!path) return input

  return `/api/storage/signed-url?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(path)}&redirect=1`
}

export type UploadResult = {
  bucket: StorageBucket
  path: string
}

export async function uploadStorageFile(
  bucket: StorageBucket,
  file: File,
  options: { path?: string; clientId?: string } = {}
): Promise<UploadResult> {
  // Acervo primeiro; Supabase quando o Drive não está configurado.
  const drivePath = await uploadAoAcervo(bucket, file, options)
  if (drivePath) return { bucket, path: drivePath }

  const form = new FormData()
  form.append('bucket', bucket)
  form.append('file', file)

  if (options.path) form.append('path', options.path)
  if (options.clientId) form.append('clientId', options.clientId)

  const response = await fetch('/api/storage/upload', {
    method: 'POST',
    body: form,
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(data?.error || 'Falha ao enviar o arquivo.')
  }

  return data as UploadResult
}

export async function removeStorageFile(
  bucket: StorageBucket,
  pathOrUrl: string
): Promise<void> {
  const id = driveFileId(pathOrUrl)
  if (id) {
    const response = await fetch(`/api/files/${id}`, { method: 'DELETE' })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data?.error || 'Falha ao remover o arquivo.')
    return
  }

  const path = storagePathFromUrl(pathOrUrl, bucket) || pathOrUrl

  const response = await fetch('/api/storage/remove', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bucket, path }),
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(data?.error || 'Falha ao remover o arquivo.')
  }
}

export { isBucket }
