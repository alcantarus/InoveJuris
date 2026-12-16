// Caminhos e nomes do Acervo no Google Drive. Funções puras: a pasta do cliente
// nunca depende de entrada crua (sem ../, sem separadores, sem bytes nulos).

export const ROOT_FOLDER = 'InoveJuris'
export const STORAGE_FOLDER = 'Acervo'

const MODULE_LABELS: Record<string, string> = {
  clientes: 'Clientes',
  documentos: 'Documentos',
  marketing: 'Marketing',
  contratos: 'Contratos',
  processos: 'Processos',
}

/** Remove o que o Drive proíbe ou o que poderia escapar da pasta. */
export function sanitizeSegment(raw: string, max = 80): string {
  const clean = String(raw ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.\s]+/, '')
    .trim()
  return clean.slice(0, max).trim() || 'sem-nome'
}

export function moduleFolder(module: string): string {
  return MODULE_LABELS[module] || sanitizeSegment(module, 40)
}

/** Nome + ID: homônimos nunca se misturam e renomear não perde arquivo. */
export function clientFolder(name: string, clientId: number | string): string {
  return `${sanitizeSegment(name, 70)} (${sanitizeSegment(String(clientId), 20)})`
}

/**
 * Caminho NOVO de upload no Acervo (M10, auditoria 16/12/2026):
 * `Acervo/<organization_id>/<environment>/...`.
 *
 * Antes era `Acervo/<nome da org sanitizado/truncado>/...`: produção e
 * homologação da mesma organização dividiam pasta (e nome de modelo), e
 * duas organizações com nome parecido colidiam. O id é único e o ambiente
 * separa as bases — a mesma regra environment+organization do resto do
 * sistema. Upload sem organization_id/environment válidos é recusado
 * aqui, nunca cai na pasta legada compartilhada.
 *
 * Leitura do legado não muda: arquivo antigo é localizado pelo índice
 * `files` (drive_file_id) com conferência de organization+environment,
 * não pelo caminho — nada precisa ser movido no Drive.
 */
export function folderPath(parts: {
  organizationId: string
  environment: string
  module?: string
  clientName?: string
  clientId?: number | string
}): string[] {
  const organizationId = String(parts.organizationId ?? '').trim()
  const environment = String(parts.environment ?? '').trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(organizationId)) {
    throw new Error('Acervo: organization_id inválido para montar o caminho do upload.')
  }
  if (environment !== 'production' && environment !== 'test') {
    throw new Error('Acervo: environment inválido para montar o caminho do upload.')
  }
  // A pasta raiz compartilhada já se chama "InoveJuris"; repetir o nome
  // geraria InoveJuris/InoveJuris/Acervo. O caminho canônico é <raiz>/Acervo.
  const out = [STORAGE_FOLDER, organizationId, environment]
  if (parts.module) out.push(moduleFolder(parts.module))
  if (parts.clientName && parts.clientId !== undefined) {
    out.push(clientFolder(parts.clientName, parts.clientId))
  }
  return out
}

/**
 * Caminho legado `Acervo/<nome da org>/...`, só para reconhecer/localizar
 * pasta antiga em diagnóstico. Nenhum upload novo usa isto.
 */
export function legacyFolderPath(parts: {
  orgName: string
  module?: string
  clientName?: string
  clientId?: number | string
}): string[] {
  const out = [STORAGE_FOLDER, sanitizeSegment(parts.orgName, 70)]
  if (parts.module) out.push(moduleFolder(parts.module))
  if (parts.clientName && parts.clientId !== undefined) {
    out.push(clientFolder(parts.clientName, parts.clientId))
  }
  return out
}

/** Nome vindo do usuário: limpo, ou vazio quando não sobra nada útil. */
export function sanitizeFileNameInput(raw: string): string {
  const nome = sanitizeSegment(raw, 120)
  return nome === 'sem-nome' ? '' : nome
}

/** Nome final do arquivo: prefixado pelo id do registro, com extensão segura. */
export function safeFileName(original: string, fileId: string, date = new Date()): string {
  const raw = String(original ?? '')
  const dot = raw.lastIndexOf('.')
  const ext = dot > 0 ? sanitizeSegment(raw.slice(dot + 1), 10).toLowerCase() : 'bin'
  const base = sanitizeSegment(dot > 0 ? raw.slice(0, dot) : raw, 80)
  const ymd = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  return `${sanitizeSegment(fileId, 40)}-${base}-${ymd}.${ext}`
}
