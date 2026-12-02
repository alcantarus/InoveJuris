import { AdminAuthError, requireSessionContext, serverCan, type SessionContext } from '@/lib/server-auth'
import {
  getStorageServiceClient,
  hasOrganizationPrefix,
  stripOrganizationPrefix,
  type StorageBucket,
} from '@/lib/storage-server'

const CLIENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

type StorageMode = 'read' | 'write' | 'delete'

/**
 * Produção: comportamento atual por flags de módulo (intocado até o Lote 3).
 * A checagem por CRUD só vale em homologação.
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

async function hasBucketPermission(
  ctx: SessionContext,
  bucket: StorageBucket,
  mode: StorageMode
): Promise<boolean> {
  if (ctx.user.is_superadmin === true) return true

  // Produção continua exatamente como antes (flags), até o Lote 3.
  if (ctx.environment !== 'test') return flagAllows(ctx.user, bucket, mode)

  // Homologação: CRUD efetivo da empresa ativa (mesma fonte das policies).
  switch (bucket) {
    case 'client_documents':
      if (mode === 'read') return serverCan(ctx, 'documents.read')
      if (mode === 'delete') return serverCan(ctx, 'documents.delete')
      return serverCan(ctx, 'documents.create')
    case 'templates':
      if (mode === 'read') {
        return (
          (await serverCan(ctx, 'documents.read')) ||
          (await serverCan(ctx, 'doc_templates.read')) ||
          (await serverCan(ctx, 'doc_generation.create'))
        )
      }
      if (mode === 'delete') return serverCan(ctx, 'documents.delete')
      return serverCan(ctx, 'documents.create')
    case 'marketing':
      return serverCan(ctx, mode === 'read' ? 'settings.read' : 'settings.update')
    default:
      return false
  }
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
