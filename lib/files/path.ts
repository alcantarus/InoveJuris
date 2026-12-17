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

/**
 * Subpasta dentro de `Clientes/<Cliente>`: tudo do cliente fica num lugar
 * só, separado pelo tipo de arquivo — nunca espalhado por módulo no nível
 * do ambiente.
 */
const CLIENT_SUBFOLDERS: Record<string, string> = {
  clientes: 'Anexos',
  documentos: 'Documentos gerados',
  contratos: 'Contratos',
  processos: 'Anexos',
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

function validarOrganizationId(organizationId: string): string {
  const id = String(organizationId ?? '').trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(id)) {
    throw new Error('Acervo: organization_id inválido para montar a pasta da organização.')
  }
  return id
}

/**
 * Pasta canônica da organização: somente o nome exato (limpo para o Drive),
 * sem trecho de id. Se já existir `Acervo/InoveJuris Demonstração`, ela é
 * reaproveitada; criar também `InoveJuris Demonstração (cf4c416b)` duplicaria
 * a organização aos olhos de quem usa o Drive.
 */
export function organizationFolder(
  name: string | null | undefined,
  organizationId: string
): string {
  validarOrganizationId(organizationId)
  const nome = sanitizeSegment(String(name ?? ''), 70)
  return nome === 'sem-nome' ? 'Organização sem nome' : nome
}

/**
 * Nome de desempate, usado somente quando a pasta com o nome exato já existe
 * na mesma conta e está comprovadamente marcada como de OUTRA organização.
 * Nunca é o caminho canônico nem nasce por precaução.
 */
export function organizationFolderCollision(
  name: string | null | undefined,
  organizationId: string,
  idLength = 8
): string {
  const id = validarOrganizationId(organizationId)
  const trecho = id.replace(/-/g, '').slice(0, Math.max(8, idLength))
  return `${organizationFolder(name, id)} (${trecho})`
}

/** Rótulo legível do ambiente; código interno nunca vira nome de pasta. */
export function environmentFolder(environment: string): string {
  if (environment === 'production') return 'Produção'
  if (environment === 'test') return 'Homologação'
  throw new Error('Acervo: environment inválido para montar o caminho do escritório.')
}

/**
 * Segmentos abaixo da pasta Acervo já criada na conta do escritório, na
 * árvore aprovada por Al (2026-12-17):
 * `<Organização>/Produção|Homologação/Clientes/<Cliente>/Anexos`,
 * `.../Clientes/<Cliente>/Documentos gerados`,
 * `.../Clientes/<Cliente>/Contratos`, `.../Modelos` e `.../Marketing`.
 * Tudo do cliente fica numa pasta só; modelo e arte de Marketing, que não
 * são de cliente nenhum, ficam no nível do ambiente.
 * Nunca usa os códigos internos `production`/`test` como nome de pasta.
 * Arquivo já gravado em caminho antigo continua localizado pelo índice
 * `files` (drive_file_id + marcador), não por este caminho — nada é movido.
 */
export function tenantAcervoSegments(parts: {
  organizationName?: string | null
  organizationId: string
  environment: string
  module?: string
  clientName?: string
  clientId?: number | string
}): string[] {
  const out = [
    organizationFolder(parts.organizationName, parts.organizationId),
    environmentFolder(parts.environment),
  ]
  const modulo = parts.module ?? ''
  const temCliente = Boolean(parts.clientName && parts.clientId !== undefined)
  if (modulo === 'marketing') {
    out.push('Marketing')
  } else if (modulo === 'documentos' && !temCliente) {
    // Modelo (fluxo antigo e versões do editor) não é de cliente nenhum.
    out.push('Modelos')
  } else if (temCliente) {
    out.push(
      'Clientes',
      clientFolder(parts.clientName!, parts.clientId!),
      CLIENT_SUBFOLDERS[modulo] ?? moduleFolder(modulo)
    )
  } else if (modulo) {
    // Sem cliente identificado não há pasta de cliente para abrir: o
    // arquivo fica na pasta do módulo (ex.: anexo avulso em Clientes).
    out.push(moduleFolder(modulo))
  }
  return out
}

/**
 * Caminho canônico de TODA gravação nova no Acervo, na conta legada ou na
 * conta do escritório:
 * `Acervo/<Nome da organização>/Produção|Homologação/...`.
 *
 * O nome exato é o que a pessoa reconhece no Drive e a pasta existente com
 * esse nome é reaproveitada. Trecho de id só aparece no desempate de uma
 * colisão comprovada com outra organização na mesma conta (ver
 * `ensureOrganizationFolder`). O ambiente legível separa produção de
 * homologação. Nunca gravar pasta com organization_id cru nem com os
 * códigos internos `production`/`test`.
 *
 * Leitura do legado não muda: arquivo antigo é localizado pelo índice
 * `files` (drive_file_id + drive_folder_id) com conferência de
 * organization+environment, não pelo caminho — nada precisa ser movido.
 */
export function folderPath(parts: {
  organizationName?: string | null
  organizationId: string
  environment: string
  module?: string
  clientName?: string
  clientId?: number | string
}): string[] {
  // A pasta raiz compartilhada já se chama "InoveJuris"; repetir o nome
  // geraria InoveJuris/InoveJuris/Acervo. O caminho canônico é <raiz>/Acervo.
  return [STORAGE_FOLDER, ...tenantAcervoSegments(parts)]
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
