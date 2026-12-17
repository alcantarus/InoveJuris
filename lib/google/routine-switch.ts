/**
 * Chave de migração rotina por rotina para a conexão Google do escritório.
 *
 * Rotinas migradas: comprovante de despesa financiada, Acervo manual
 * (Clientes, Documentos/modelos do fluxo antigo e Marketing), documentos
 * gerados (avulso, lote e retry), versões de modelo do editor/upload e
 * Backup (web e agente local).
 *
 * Ativação por tenant em variável do servidor, formato:
 *   GOOGLE_TENANT_COMPROVANTE_DESPESA=test:<organization_id>,production:<organization_id>
 *   GOOGLE_TENANT_ACERVO_MANUAL=test:<organization_id>,production:<organization_id>
 *   GOOGLE_TENANT_DOCUMENTOS_GERADOS=test:<organization_id>,production:<organization_id>
 *   GOOGLE_TENANT_MODELOS_VERSOES=test:<organization_id>,production:<organization_id>
 *   GOOGLE_TENANT_BACKUP=test:<organization_id>,production:<organization_id>
 *
 * Regras sem exceção:
 * - ACERVO (manual/clientes, Marketing, comprovante, documentos gerados e
 *   versões de modelo): nas organizações do Al grava SEMPRE pelo caminho
 *   legado, que enxerga a árvore já existente
 *   `Acervo/<organização>/Produção|Homologação/...`. A conexão nova
 *   (drive.file) não vê pasta criada pelo cliente antigo e criava árvore
 *   duplicada (`Produção (1)/...`) — simplificação pedida por Al em
 *   2026-12-17: nome do ambiente exato, sem duplicar. As chaves
 *   GOOGLE_TENANT_* do Acervo valem só para outro escritório;
 * - outro escritório listado usa SOMENTE a conexão Google dele
 *   (environment + organization_id da sessão); sem conexão ou sem chave,
 *   falha fechada — nunca grava na conta Google do Al;
 * - Backup não é Acervo e segue a chave própria (organizações do Al
 *   listadas usam a conexão nova);
 * - arquivos já gravados na conexão nova continuam acessíveis pelo
 *   marcador no índice `files` (document_type), independente da rota de
 *   gravação atual.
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

export const ACERVO_MANUAL_PURPOSE = 'acervo_manual'
export const ACERVO_MANUAL_DOC_TYPE_LEGADO = 'acervo_manual'
export const ACERVO_MANUAL_DOC_TYPE_TENANT = 'acervo_manual_google_tenant'
export const MODELO_DOC_TYPE_LEGADO = 'modelo'
export const MODELO_DOC_TYPE_TENANT = 'modelo_google_tenant'
export const DOCUMENTO_GERADO_DOC_TYPE_LEGADO = 'documento_gerado'
export const DOCUMENTO_GERADO_DOC_TYPE_TENANT =
  'documento_gerado_google_tenant'
export const MODELO_VERSAO_DOC_TYPE_LEGADO = 'modelo_versao'
export const MODELO_VERSAO_DOC_TYPE_TENANT = 'modelo_versao_google_tenant'

export type GoogleRoutineRoute = 'tenant' | 'legado' | 'bloqueado'
export type ComprovanteDespesaRoute = GoogleRoutineRoute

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

function googleRoutineRoute(
  scope: GoogleRoutineScope,
  valorChave: string | undefined
): GoogleRoutineRoute {
  const ativos = parseGoogleTenantRoutineSwitch(valorChave)
  if (ativos.has(`${scope.environment}:${scope.organizationId}`)) {
    return 'tenant'
  }
  if (LEGADO_GOOGLE_ORGS[scope.environment] === scope.organizationId) {
    return 'legado'
  }
  return 'bloqueado'
}

/**
 * Rota de gravação do Acervo: organizações do Al sempre no legado (que
 * reaproveita `Produção`/`Homologação` já existentes, sem `Produção (1)`);
 * outro escritório só na conexão própria dele, atrás da chave da rotina.
 */
function acervoRoute(
  scope: GoogleRoutineScope,
  valorChave: string | undefined
): GoogleRoutineRoute {
  if (LEGADO_GOOGLE_ORGS[scope.environment] === scope.organizationId) {
    return 'legado'
  }
  return googleRoutineRoute(scope, valorChave)
}

export function comprovanteDespesaRoute(
  scope: GoogleRoutineScope,
  env: NodeJS.ProcessEnv = process.env
): ComprovanteDespesaRoute {
  return acervoRoute(scope, env.GOOGLE_TENANT_COMPROVANTE_DESPESA)
}

export function acervoManualRoute(
  scope: GoogleRoutineScope,
  env: NodeJS.ProcessEnv = process.env
): GoogleRoutineRoute {
  return acervoRoute(scope, env.GOOGLE_TENANT_ACERVO_MANUAL)
}

export function marketingAcervoRoute(
  scope: GoogleRoutineScope,
  env: NodeJS.ProcessEnv = process.env
): GoogleRoutineRoute {
  return acervoRoute(scope, env.GOOGLE_TENANT_ACERVO_MANUAL)
}

export function documentosGeradosRoute(
  scope: GoogleRoutineScope,
  env: NodeJS.ProcessEnv = process.env
): GoogleRoutineRoute {
  return acervoRoute(scope, env.GOOGLE_TENANT_DOCUMENTOS_GERADOS)
}

export function modelosVersoesRoute(
  scope: GoogleRoutineScope,
  env: NodeJS.ProcessEnv = process.env
): GoogleRoutineRoute {
  return acervoRoute(scope, env.GOOGLE_TENANT_MODELOS_VERSOES)
}

export function backupRoute(
  scope: GoogleRoutineScope,
  env: NodeJS.ProcessEnv = process.env
): GoogleRoutineRoute {
  return googleRoutineRoute(scope, env.GOOGLE_TENANT_BACKUP)
}

export function documentoGeradoDocType(route: 'tenant' | 'legado'): string {
  return route === 'tenant'
    ? DOCUMENTO_GERADO_DOC_TYPE_TENANT
    : DOCUMENTO_GERADO_DOC_TYPE_LEGADO
}

export function modeloVersaoDocType(route: 'tenant' | 'legado'): string {
  return route === 'tenant'
    ? MODELO_VERSAO_DOC_TYPE_TENANT
    : MODELO_VERSAO_DOC_TYPE_LEGADO
}

/**
 * Marcador gravado em files.document_type. Modelo preserva a identidade
 * 'modelo' com sufixo tenant; os demais uploads manuais viram
 * acervo_manual[_google_tenant]. Nunca aceitar marcador vindo do navegador.
 */
export function acervoManualDocType(
  documentType: unknown,
  route: 'tenant' | 'legado'
): string {
  if (documentType === MODELO_DOC_TYPE_LEGADO) {
    return route === 'tenant' ? MODELO_DOC_TYPE_TENANT : MODELO_DOC_TYPE_LEGADO
  }
  return route === 'tenant'
    ? ACERVO_MANUAL_DOC_TYPE_TENANT
    : ACERVO_MANUAL_DOC_TYPE_LEGADO
}

export function isGoogleTenantFileMarker(documentType: string | null | undefined): boolean {
  return documentType === COMPROVANTE_DESPESA_DOC_TYPE_TENANT ||
    documentType === ACERVO_MANUAL_DOC_TYPE_TENANT ||
    documentType === MODELO_DOC_TYPE_TENANT ||
    documentType === DOCUMENTO_GERADO_DOC_TYPE_TENANT ||
    documentType === MODELO_VERSAO_DOC_TYPE_TENANT
}

/** Arquivo manual/comprovante gravado no legado: só organizações do Al. */
export function isLegacyGoogleRoutineFile(documentType: string | null | undefined): boolean {
  return documentType === COMPROVANTE_DESPESA_DOC_TYPE_LEGADO ||
    documentType === ACERVO_MANUAL_DOC_TYPE_LEGADO ||
    documentType === MODELO_DOC_TYPE_LEGADO ||
    documentType === DOCUMENTO_GERADO_DOC_TYPE_LEGADO ||
    documentType === MODELO_VERSAO_DOC_TYPE_LEGADO
}

export const MSG_COMPROVANTE_SEM_CONEXAO =
  'O comprovante desta despesa grava na conta Google do escritório, que ' +
  'ainda não está conectada. Conecte em Configurações › Integrações › ' +
  'Google e tente de novo — nada foi gravado.'

export const MSG_ACERVO_MANUAL_SEM_CONEXAO =
  'Este arquivo do Acervo grava na conta Google do escritório, que ' +
  'ainda não está conectada. Conecte em Configurações › Integrações › ' +
  'Google e tente de novo — nada foi gravado.'

export const MSG_DOCUMENTOS_GERADOS_SEM_CONEXAO =
  'O documento gerado grava na conta Google do escritório, que ainda ' +
  'não está conectada. Conecte em Configurações › Integrações › Google ' +
  'e use o reenvio ao Acervo — nada foi gravado no Drive.'

export const MSG_MODELOS_VERSOES_SEM_CONEXAO =
  'A versão do modelo grava na conta Google do escritório, que ainda ' +
  'não está conectada. Conecte em Configurações › Integrações › Google ' +
  'e tente de novo — nada foi gravado.'

export const MSG_BACKUP_SEM_CONEXAO =
  'O backup grava na conta Google do escritório, que ainda não está ' +
  'conectada. Conecte em Configurações › Integrações › Google e tente ' +
  'de novo — nada foi gravado no Drive.'
