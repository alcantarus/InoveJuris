/**
 * Chave de migração rotina por rotina para a conexão Google do escritório.
 *
 * Primeira rotina migrada: comprovante de despesa financiada.
 *
 * Ativação por tenant em variável do servidor, formato:
 *   GOOGLE_TENANT_COMPROVANTE_DESPESA=test:<organization_id>,production:<organization_id>
 *
 * Regras sem exceção:
 * - tenant listado usa SOMENTE a conexão Google dele (environment +
 *   organization_id da sessão); sem conexão, falha fechada;
 * - tenant não listado só usa o caminho legado se for uma das organizações
 *   do Al (reserva temporária do plano); qualquer outro escritório falha
 *   fechado — nunca grava na conta Google do Al;
 * - tirar o tenant da variável volta a rotina ao legado (só Al) sem deploy
 *   de código; arquivos já gravados na conexão nova continuam acessíveis
 *   pelo marcador no índice `files` (document_type), independente da chave.
 */

export type GoogleRoutineEnvironment = 'production' | 'test'

export type GoogleRoutineScope = {
  environment: GoogleRoutineEnvironment
  organizationId: string
}

export const COMPROVANTE_DESPESA_PURPOSE = 'comprovante_despesa'
export const COMPROVANTE_DESPESA_DOC_TYPE_LEGADO = 'comprovante_despesa'
export const COMPROVANTE_DESPESA_DOC_TYPE_TENANT =
  'comprovante_despesa_google_tenant'

/** Reserva legada temporária: só as organizações do Al, por ambiente. */
export const LEGADO_GOOGLE_ORGS: Record<GoogleRoutineEnvironment, string> = {
  production: 'eaf29983-1998-40a4-bd07-03ea09b4adfa',
  test: 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd',
}

export type ComprovanteDespesaRoute = 'tenant' | 'legado' | 'bloqueado'

/** Lê a lista `environment:organization_id` separada por vírgulas. */
export function parseGoogleTenantRoutineSwitch(
  valor: string | undefined | null
): Set<string> {
  const out = new Set<string>()
  for (const parte of String(valor || '').split(',')) {
    const [environment, organizationId] = parte.trim().split(':').map((s) => s?.trim())
    if (
      (environment === 'production' || environment === 'test') &&
      organizationId
    ) {
      out.add(`${environment}:${organizationId}`)
    }
  }
  return out
}

export function comprovanteDespesaRoute(
  scope: GoogleRoutineScope,
  env: NodeJS.ProcessEnv = process.env
): ComprovanteDespesaRoute {
  const ativos = parseGoogleTenantRoutineSwitch(
    env.GOOGLE_TENANT_COMPROVANTE_DESPESA
  )
  if (ativos.has(`${scope.environment}:${scope.organizationId}`)) {
    return 'tenant'
  }
  if (LEGADO_GOOGLE_ORGS[scope.environment] === scope.organizationId) {
    return 'legado'
  }
  return 'bloqueado'
}

export const MSG_COMPROVANTE_SEM_CONEXAO =
  'O comprovante desta despesa grava na conta Google do escritório, que ' +
  'ainda não está conectada. Conecte em Configurações › Integrações › ' +
  'Google e tente de novo — nada foi gravado.'
