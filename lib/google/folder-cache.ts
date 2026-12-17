/**
 * Cache persistente de IDs de pasta do Google Drive por escopo — SOMENTE
 * servidor.
 *
 * Por que existe: as subpastas do Acervo/Backup eram resolvidas só por
 * busca por nome dentro da pasta-mãe. Com o escopo drive.file, pasta
 * criada por outro cliente OAuth (legado) é invisível para a conexão do
 * escritório: a busca não acha, o sistema cria outra com o mesmo nome e
 * nasce a duplicada (ex.: duas 'Produção'). Guardando o ID da pasta que
 * NÓS criamos/encontramos, a resolução seguinte vai direto ao ID, sem
 * depender de a busca enxergar a pasta.
 *
 * Regras:
 * - Escopo exato sempre: organization_id + environment ('production' |
 *   'test') + path_key. Sem fallback, sem "qualquer linha", sem pegar a
 *   pasta de outro escritório ou do outro ambiente.
 * - path_key é um hash opaco calculado pelo chamador (ex.: hash do
 *   caminho lógico da pasta). Esta biblioteca não interpreta o caminho
 *   nem grava nome de cliente no banco: nome da pasta vai só como
 *   folder_name informativo, para diagnóstico.
 * - Conta trocou, cache não vale: o chamador identifica a conta pelo
 *   fingerprint que o status público expõe — o email da conexão (o sub
 *   não sai do servidor). Se o fingerprint informado difere do gravado
 *   (inclusive gravado nulo, que não comprova ser a mesma conta), get
 *   retorna null e o chamador resolve de novo e regrava com a conta
 *   atual. Pasta criada pela conta anterior pode ser invisível para a
 *   nova pelo drive.file. O email em si NÃO é gravado: a coluna
 *   google_account_fingerprint guarda só o hash SHA-256 dele.
 * - FALHA SUAVE OBRIGATÓRIA: cache é otimização, nunca pré-requisito.
 *   Tabela ausente (código pode subir antes do SQL
 *   SQL-GOOGLE-PASTAS-CACHE-*), erro de banco, service_role sem chave ou
 *   entrada inválida => get retorna null e put não grava nem lança. O
 *   chamador cai para a resolução por busca/criação, como hoje.
 * - A tabela tenant_google_folders tem RLS fechada, sem política e sem
 *   grant de navegador: só o servidor (service_role) acessa.
 */
import { createHash } from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase-service'
import type { GoogleTenantScope } from './connection'

export const GOOGLE_FOLDER_CACHE_TABLE = 'tenant_google_folders'

/** Pasta cacheada, na visão do chamador. */
export type CachedGoogleFolder = {
  folderId: string
  parentFolderId: string | null
  folderName: string | null
  /**
   * Hash SHA-256 do fingerprint (email) da conta que criou/encontrou a
   * pasta, se registrado. Nunca o email em claro.
   */
  accountFingerprintHash: string | null
}

export type PutCachedGoogleFolderInput = {
  folderId: string
  parentFolderId?: string | null
  folderName?: string | null
  /**
   * Fingerprint da conta Google atual: o email exposto pelo status
   * público da conexão. É hasheado (SHA-256) antes de gravar; o email
   * em claro não vai para a tabela.
   */
  accountFingerprint?: string | null
}

type GoogleFolderCacheRow = {
  folder_id: string | null
  parent_folder_id: string | null
  folder_name: string | null
  google_account_fingerprint: string | null
}

function textoOuNull(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const limpo = valor.trim()
  return limpo ? limpo : null
}

/**
 * Hash do fingerprint da conta (email do status público), normalizado
 * (trim + minúsculas) para 'Conta@Exemplo.com' e 'conta@exemplo.com'
 * serem a mesma conta. É este hash — nunca o email — que fica gravado
 * em google_account_fingerprint e que o get compara.
 */
export function hashGoogleAccountFingerprint(
  accountFingerprint: string | null | undefined
): string | null {
  const limpo = textoOuNull(accountFingerprint)
  if (!limpo) return null
  return createHash('sha256')
    .update(`google-account-fingerprint:${limpo.toLowerCase()}`)
    .digest('hex')
}

/**
 * Escopo válido ou null. Diferente de scopeFromSessionContext (que lança,
 * porque operação sem escopo deve falhar fechada), aqui entrada inválida
 * só significa "sem cache": quem chama já validou o escopo da sessão
 * para a operação principal.
 */
function escopoValido(
  scope: GoogleTenantScope | null | undefined
): GoogleTenantScope | null {
  if (!scope) return null
  const organizationId = textoOuNull(scope.organizationId)
  if (!organizationId) return null
  if (scope.environment !== 'production' && scope.environment !== 'test') {
    return null
  }
  return { environment: scope.environment, organizationId }
}

/**
 * ID cacheado da pasta do caminho (pathKey) no escopo exato, ou null se
 * não houver cache válido. Nunca lança.
 *
 * accountFingerprint: email da conta atual (status público da conexão).
 * Quando informado, só devolve o cache se ele foi gravado pela mesma
 * conta (comparação pelo hash); conta diferente (ou cache sem conta
 * registrada) retorna null para forçar nova resolução.
 */
export async function getCachedGoogleFolder(
  scope: GoogleTenantScope,
  pathKey: string,
  accountFingerprint?: string | null
): Promise<CachedGoogleFolder | null> {
  try {
    const escopo = escopoValido(scope)
    const chave = textoOuNull(pathKey)
    if (!escopo || !chave) return null

    const client = createServiceRoleClient()
    const { data, error } = await client
      .from(GOOGLE_FOLDER_CACHE_TABLE)
      .select('folder_id, parent_folder_id, folder_name, google_account_fingerprint')
      .eq('organization_id', escopo.organizationId)
      .eq('environment', escopo.environment)
      .eq('path_key', chave)
      .maybeSingle()
    if (error || !data) return null

    const row = data as GoogleFolderCacheRow
    const folderId = textoOuNull(row.folder_id)
    if (!folderId) return null

    const contaGravada = textoOuNull(row.google_account_fingerprint)
    const contaAtual = hashGoogleAccountFingerprint(accountFingerprint)
    if (contaAtual && contaAtual !== contaGravada) return null

    return {
      folderId,
      parentFolderId: textoOuNull(row.parent_folder_id),
      folderName: textoOuNull(row.folder_name),
      accountFingerprintHash: contaGravada,
    }
  } catch {
    // Tabela ausente, erro de rede/banco ou service_role sem chave:
    // sem cache, sem quebrar a operação.
    return null
  }
}

/**
 * Grava (upsert) o ID da pasta no escopo exato. Retorna true se gravou;
 * false se não gravou por qualquer motivo. Nunca lança: falhar em
 * cachear só significa resolver por busca de novo na próxima vez.
 */
export async function putCachedGoogleFolder(
  scope: GoogleTenantScope,
  pathKey: string,
  input: PutCachedGoogleFolderInput
): Promise<boolean> {
  try {
    const escopo = escopoValido(scope)
    const chave = textoOuNull(pathKey)
    const folderId = textoOuNull(input?.folderId)
    if (!escopo || !chave || !folderId) return false

    const client = createServiceRoleClient()
    const { error } = await client.from(GOOGLE_FOLDER_CACHE_TABLE).upsert(
      {
        organization_id: escopo.organizationId,
        environment: escopo.environment,
        path_key: chave,
        folder_id: folderId,
        parent_folder_id: textoOuNull(input.parentFolderId),
        folder_name: textoOuNull(input.folderName),
        google_account_fingerprint: hashGoogleAccountFingerprint(
          input.accountFingerprint
        ),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'organization_id,environment,path_key' }
    )
    return !error
  } catch {
    return false
  }
}
