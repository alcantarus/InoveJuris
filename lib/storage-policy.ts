import { AdminAuthError, requireSessionContext, serverCan, type SessionContext } from '@/lib/server-auth'
import { getPermissionsMode } from '@/lib/permissions-mode'
import {
  getStorageServiceClient,
  hasOrganizationPrefix,
  stripOrganizationPrefix,
  type StorageBucket,
} from '@/lib/storage-server'

const CLIENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

type StorageMode = 'read' | 'write' | 'delete'

/**
 * Decisão legada por flags de módulo (modo `flags`/`shadow` em produção).
 */
function flagAllows(
  user: Record<string, any>,
  bucket: StorageBucket,
  mode: StorageMode
): boolean {
  if (user.is_superadmin === true) return true

  switch (bucket) {
    case 'client_documents':
      return user.canAccessClients === true
    case 'templates':
      return (
        user.canAccessDocTemplates === true ||
        (mode === 'read' && user.canAccessDocGeneration === true)
      )
    case 'marketing':
      return user.canAccessSettings === true
    default:
      return false
  }
}

async function crudAllows(
  ctx: SessionContext,
  bucket: StorageBucket,
  access: StorageMode
): Promise<boolean> {
  // Em producao usamos o CRUD bruto, mesmo no modo shadow, para poder
  // comparar com a decisao por flags. Em homologacao mantemos o fallback
  // legado de serverCan caso o helper ainda nao exista.
  const options = ctx.environment === 'test' ? {} : { forceCrud: true }
  const can = (slug: string) => serverCan(ctx, slug, options)

  switch (bucket) {
    case 'client_documents':
      if (access === 'read') return can('documents.read')
      if (access === 'delete') return can('documents.delete')
      return can('documents.create')
    case 'templates':
      if (access === 'read') {
        return (
          (await can('documents.read')) ||
          (await can('doc_templates.read')) ||
          (await can('doc_generation.create'))
        )
      }
      if (access === 'delete') return can('doc_templates.delete')
      return can('doc_templates.create')
    case 'marketing':
      return can(access === 'read' ? 'settings.read' : 'settings.update')
    default:
      return false
  }
}

async function hasBucketPermission(
  ctx: SessionContext,
  bucket: StorageBucket,
  mode: StorageMode
): Promise<boolean> {
  if (ctx.user.is_superadmin === true) return true

  const permissionsMode = getPermissionsMode()
  const isProduction = ctx.environment !== 'test'

  // Producao no modo legado: comportamento exato de antes do Lote 3.
  if (isProduction && permissionsMode === 'flags') {
    return flagAllows(ctx.user, bucket, mode)
  }

  const crud = await crudAllows(ctx, bucket, mode)

  // Shadow: calcula o CRUD, mas a decisao de producao continua nas flags.
  if (isProduction && permissionsMode === 'shadow') {
    const flags = flagAllows(ctx.user, bucket, mode)
    if (crud !== flags) {
      console.warn('[permissions-shadow] divergencia storage flags x CRUD', {
        user_id: ctx.user.id,
        organization_id: ctx.organizationId,
        bucket,
        mode,
        flags,
        crud,
      })
    }
    return flags
  }

  return crud
}

/**
 * Valida a sessao e a permissao do modulo antes de qualquer operacao de storage.
 * Para documentos de cliente, exige que o primeiro segmento do caminho seja um
 * cliente do ambiente da sessao — nao confia apenas no path enviado pelo cliente.
 */
export async function authorizeStoragePath(
  bucket: StorageBucket,
  path: string,
  mode: StorageMode
): Promise<SessionContext> {
  const ctx = await requireSessionContext()

  if (!(await hasBucketPermission(ctx, bucket, mode))) {
    throw new AdminAuthError('Acesso negado.', 403)
  }

  // Quando o path já traz prefixo de tenant, ele precisa ser exatamente o da
  // sessão. Paths antigos sem prefixo continuam aceitos e são prefixados na
  // rota antes do acesso ao Storage.
  if (hasOrganizationPrefix(path)) {
    const pathOrg = path.split('/')[0]
    if (!ctx.organizationId || pathOrg !== ctx.organizationId) {
      throw new AdminAuthError('Acesso negado.', 403)
    }
  }

  if (bucket === 'client_documents') {
    const clientId = stripOrganizationPrefix(path).split('/')[0]

    // `clients.id` é BIGINT no schema atual (não UUID). O identificador é
    // validado contra a tabela logo abaixo; aqui só garantimos que o segmento
    // é um id simples e não um caminho.
    if (!CLIENT_ID_RE.test(clientId)) {
      throw new AdminAuthError('Caminho de documento inválido.', 400)
    }

    const client = getStorageServiceClient()
    let q = client
      .from('clients')
      .select('id')
      .eq('id', clientId)
      .eq('environment', ctx.environment)
      .limit(1)
    if (ctx.organizationId) q = q.eq('organization_id', ctx.organizationId)
    let { data, error } = await q

    // 9.5: fallback defensivo se a coluna organization_id nao existir no schema.
    if (error && ctx.organizationId && /organization_id/i.test(error.message || '')) {
      const retry = await client
        .from('clients')
        .select('id')
        .eq('id', clientId)
        .eq('environment', ctx.environment)
        .limit(1)
      data = retry.data
      error = retry.error
    }

    if (error || !data || data.length === 0) {
      throw new AdminAuthError('Cliente não encontrado neste ambiente.', 404)
    }
  }

  return ctx
}
