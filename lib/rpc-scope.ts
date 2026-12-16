// Escopo explícito (environment + organization) para RPCs e views que o
// Proxy de lib/supabase.ts não alcança: rpc() passa direto e as views não
// estão na lista de tabelas com organization_id.
//
// Degradação pré-SQL (Fase 1, Frente C): a chamada tenta primeiro a forma
// escopada (p_organization_id / p_environment na RPC, filtro
// organization_id na view). Se o banco ainda não conhece essa assinatura/
// coluna, repete a forma legada — o código funciona antes e depois do SQL
// da Frente A. Erro de negócio NUNCA cai no fallback: só assinatura/coluna
// inexistente degrada, para não mascarar recusa do banco nem duplicar
// escrita que já tenha sido aplicada.

export interface RpcErrorLike {
  code?: string | null
  message?: string | null
  details?: string | null
  hint?: string | null
}

export interface RpcResult<T = any> {
  data: T | null
  error: RpcErrorLike | null
}

const SIGNATURE_MISSING = /could not find the function|function .* does not exist|schema cache/i
const COLUMN_MISSING = /column .* does not exist|schema cache/i

/** A RPC não existe com esses parâmetros (assinatura pré-SQL). */
export function isMissingRpcSignature(error: RpcErrorLike | null | undefined): boolean {
  if (!error) return false
  if (error.code === 'PGRST202' || error.code === '42883') return true
  return SIGNATURE_MISSING.test(`${error.message || ''} ${error.details || ''} ${error.hint || ''}`)
}

/** A view/tabela ainda não expõe a coluna filtrada (pré-SQL). */
export function isMissingScopeColumn(error: RpcErrorLike | null | undefined): boolean {
  if (!error) return false
  if (error.code === '42703' || error.code === 'PGRST204') return true
  return COLUMN_MISSING.test(`${error.message || ''} ${error.details || ''} ${error.hint || ''}`)
}

interface RpcClient {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<RpcResult>
}

/**
 * Chama a RPC já com o escopo que ela ainda pode não aceitar
 * (ex.: { p_organization_id } ou { p_environment, p_organization_id }).
 * Sem escopo para acrescentar, é uma chamada comum. Pré-SQL, a assinatura
 * desconhecida degrada para os argumentos legados; pós-SQL, o banco recebe
 * environment+organization explícitos e pode conferir contra a sessão.
 */
export async function rpcScoped<T = any>(
  client: RpcClient,
  name: string,
  args: Record<string, unknown>,
  scope: Record<string, unknown>
): Promise<RpcResult<T>> {
  const scopeEntries = Object.entries(scope).filter(([, value]) => value != null && value !== '')
  if (!scopeEntries.length) return client.rpc(name, args) as Promise<RpcResult<T>>

  const scoped = await client.rpc(name, { ...args, ...Object.fromEntries(scopeEntries) })
  if (!scoped.error || !isMissingRpcSignature(scoped.error)) return scoped as RpcResult<T>
  return client.rpc(name, args) as Promise<RpcResult<T>>
}

/**
 * Lê uma view filtrando organization_id quando há organização na sessão.
 * `makeQuery(withOrganization)` monta a consulta (o filtro de environment
 * continua sendo responsabilidade de quem chama / do Proxy). Pré-SQL, se a
 * view ainda não expõe organization_id, repete sem o filtro de organização
 * em vez de quebrar a tela; o erro real continua visível no retorno.
 */
export async function selectViewScoped<T = any>(
  makeQuery: (withOrganization: boolean) => PromiseLike<RpcResult<T>>,
  organizationId: string | null | undefined
): Promise<RpcResult<T>> {
  if (!organizationId) return makeQuery(false) as Promise<RpcResult<T>>
  const scoped = await makeQuery(true)
  if (!scoped.error || !isMissingScopeColumn(scoped.error)) return scoped as RpcResult<T>
  return makeQuery(false) as Promise<RpcResult<T>>
}
