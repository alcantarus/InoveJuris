/**
 * Diagnóstico seguro do OAuth Google por escritório.
 *
 * Módulo puro (sem Node, sem segredo): pode ser importado pela tela e pelo
 * servidor. Só códigos estáveis atravessam URL, API e auditoria; descrição
 * livre devolvida pelo Google nunca é exibida nem gravada.
 */

export const GOOGLE_OAUTH_DIAGNOSTIC_CODES = [
  'config_master_key_missing',
  'config_master_key_invalid',
  'config_client_id_missing',
  'config_client_id_invalid',
  'config_client_secret_missing',
  'config_redirect_uri_invalid',
  'config_missing',
  'config_service_role',
  'google_denied',
  'missing_params',
  'invalid_state',
  'invalid_context',
  'session_environment_changed',
  'session_org_changed',
  'session_user_changed',
  'invalid_environment',
  'missing_organization',
  'rate_limited',
  'missing_refresh_token',
  'db_error',
  'decrypt_failed',
  'needs_reconnect',
  'not_connected',
  'account_mismatch',
  'google_invalid_client',
  'google_invalid_grant',
  'google_redirect_uri_mismatch',
  'google_invalid_request',
  'google_unauthorized_client',
  'google_unsupported_grant_type',
  'google_admin_policy_enforced',
  'google_org_internal',
  'google_error',
  'callback_error',
  'unknown',
] as const

export type GoogleOAuthDiagnosticCode =
  (typeof GOOGLE_OAUTH_DIAGNOSTIC_CODES)[number]

const MENSAGENS: Record<GoogleOAuthDiagnosticCode, string> = {
  config_master_key_missing:
    'Falta a chave do servidor INTEGRACOES_CHAVE_MESTRA na Vercel (Production e Preview). Configure, faça um novo deploy e tente conectar de novo. Nenhuma conta foi alterada.',
  config_master_key_invalid:
    'A chave INTEGRACOES_CHAVE_MESTRA da Vercel está em formato inválido: ela precisa representar 32 bytes em base64 ou 64 caracteres hexadecimais. Corrija, faça um novo deploy e tente de novo. Nenhuma conta foi alterada.',
  config_client_id_missing:
    'Falta GOOGLE_CLIENT_ID no servidor. Configure na Vercel o Client ID do cliente OAuth web da plataforma, faça um novo deploy e tente de novo. Nenhuma conta foi alterada.',
  config_client_id_invalid:
    'GOOGLE_CLIENT_ID está em formato inválido. Confira na Vercel se ele é o Client ID do cliente OAuth web da plataforma, sem espaços, faça um novo deploy e tente de novo. Nenhuma conta foi alterada.',
  config_client_secret_missing:
    'Falta GOOGLE_CLIENT_SECRET no servidor. Configure na Vercel o segredo do mesmo cliente OAuth web do GOOGLE_CLIENT_ID, faça um novo deploy e tente de novo. Nenhuma conta foi alterada.',
  config_redirect_uri_invalid:
    'O endereço de retorno do Google está inválido para este domínio. Cadastre no Google Cloud exatamente a URL /api/integrations/google/callback deste domínio (ou corrija GOOGLE_INTEGRATIONS_REDIRECT_URI), salve e tente de novo. Nenhuma conta foi alterada.',
  config_missing:
    'A integração Google ainda não está configurada por completo no servidor. Confira INTEGRACOES_CHAVE_MESTRA, GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET na Vercel, faça um novo deploy e tente de novo. Nenhuma conta foi alterada.',
  config_service_role:
    'O servidor está sem a configuração interna de acesso ao banco (service role). Configure na Vercel, faça um novo deploy e tente de novo. Nenhuma conta foi alterada.',
  google_denied:
    'Você cancelou a autorização no Google. Nenhuma conta foi alterada.',
  missing_params:
    'O Google voltou sem os dados da autorização. Tente conectar de novo; se repetir, confira o endereço de retorno cadastrado no Google Cloud. Nenhuma conta foi alterada.',
  invalid_state:
    'A autorização expirou ou foi iniciada em outra aba. Feche as abas antigas, volte às Integrações e conecte de novo. Nenhuma conta foi alterada.',
  invalid_context:
    'O contexto da autorização ficou inválido. Volte às Integrações, confira escritório e ambiente e conecte de novo. Nenhuma conta foi alterada.',
  session_environment_changed:
    'O ambiente mudou durante a autorização (produção/homologação). Nada foi gravado; volte ao ambiente certo e conecte de novo.',
  session_org_changed:
    'O escritório mudou durante a autorização. Nada foi gravado; volte ao escritório certo e conecte de novo.',
  session_user_changed:
    'A pessoa da sessão mudou durante a autorização. Nada foi gravado; entre com a mesma pessoa e conecte de novo.',
  invalid_environment:
    'O ambiente da sessão está inválido para a integração Google. Saia, entre de novo escolhendo produção ou homologação e tente conectar. Nenhuma conta foi alterada.',
  missing_organization:
    'A sessão está sem escritório definido. Escolha o escritório certo e tente conectar de novo. Nenhuma conta foi alterada.',
  rate_limited:
    'Muitas tentativas de conexão em pouco tempo. Aguarde alguns minutos e tente de novo. Nenhuma conta foi alterada.',
  missing_refresh_token:
    'O Google não entregou a autorização permanente. Conecte de novo e aprove todo o acesso solicitado. Nenhuma conta foi alterada.',
  db_error:
    'Não foi possível gravar a conexão Google deste escritório. Tente de novo; se persistir, confira o banco antes de reconectar. Nenhuma conta foi alterada.',
  decrypt_failed:
    'Não foi possível abrir a autorização guardada deste escritório. Reconecte a conta Google em Configurações › Integrações › Google.',
  needs_reconnect:
    'A autorização da conta Google deste escritório foi revogada ou expirou. Reconecte em Configurações › Integrações › Google.',
  not_connected:
    'A conta Google deste escritório ainda não está conectada. Conecte em Configurações › Integrações › Google.',
  account_mismatch:
    'A conta que respondeu no Google não é a conta guardada para este escritório. Reconecte a conta certa em Configurações › Integrações › Google.',
  google_invalid_client:
    'O Google recusou as credenciais do aplicativo. Confira na Vercel se GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET são do mesmo cliente OAuth web, faça um novo deploy e tente de novo. Nenhuma conta foi alterada.',
  google_invalid_grant:
    'O Google recusou o código de autorização (expirado, já usado ou de outro cliente). Conecte de novo desde o início; se repetir, confira Client ID, segredo e endereço de retorno. Nenhuma conta foi alterada.',
  google_redirect_uri_mismatch:
    'O endereço de retorno não bate com o Google Cloud. Cadastre exatamente a URL /api/integrations/google/callback deste domínio no cliente OAuth web, salve e tente de novo. Nenhuma conta foi alterada.',
  google_invalid_request:
    'O Google recusou o pedido de autorização como inválido. Confira Client ID e endereço de retorno no Google Cloud e tente de novo. Nenhuma conta foi alterada.',
  google_unauthorized_client:
    'Este cliente OAuth não está autorizado para o fluxo usado. Confira no Google Cloud se ele é do tipo Aplicativo da Web e se a tela de consentimento está publicada ou com esta conta como testadora. Nenhuma conta foi alterada.',
  google_unsupported_grant_type:
    'O Google recusou o tipo de autorização pedido. Confira se o cliente OAuth é do tipo Aplicativo da Web e tente de novo. Nenhuma conta foi alterada.',
  google_admin_policy_enforced:
    'A política do Google Workspace desta conta bloqueou a autorização. O administrador do Workspace precisa liberar o aplicativo. Nenhuma conta foi alterada.',
  google_org_internal:
    'A tela de consentimento do Google está restrita à organização dona do aplicativo. Publique o app ou use uma conta autorizada como testadora. Nenhuma conta foi alterada.',
  google_error:
    'O Google não confirmou a autorização. Tente conectar de novo; se persistir, confira credenciais, endereço de retorno e tela de consentimento no Google Cloud. Nenhuma conta foi alterada.',
  callback_error:
    'A conexão com o Google não foi concluída por uma falha no retorno ao sistema. Tente de novo; se persistir, confira o histórico da conexão. Nenhuma conta foi alterada.',
  unknown:
    'A conexão com o Google não foi concluída. Nenhuma conta foi alterada. Tente de novo; se persistir, confira o histórico da conexão.',
}

export function isGoogleOAuthDiagnosticCode(
  value: unknown
): value is GoogleOAuthDiagnosticCode {
  return (
    typeof value === 'string' &&
    (GOOGLE_OAUTH_DIAGNOSTIC_CODES as readonly string[]).includes(value)
  )
}

/** Traduz só código conhecido; texto livre nunca vira mensagem da tela. */
export function mensagemDiagnosticoGoogle(value: unknown): string {
  return isGoogleOAuthDiagnosticCode(value)
    ? MENSAGENS[value]
    : MENSAGENS.unknown
}

/**
 * Enum fechado para auditoria: aceita apenas nomes de erro OAuth conhecidos.
 * Qualquer outro valor (descrição, código OAuth, token, e-mail) vira
 * 'unknown' e não é gravado.
 */
export const GOOGLE_OAUTH_SAFE_ERRORS = [
  'access_denied',
  'admin_policy_enforced',
  'invalid_client',
  'invalid_grant',
  'invalid_request',
  'org_internal',
  'redirect_uri_mismatch',
  'unauthorized_client',
  'unsupported_grant_type',
  'unauthenticated',
  'permission_denied',
  'unknown',
] as const

export type GoogleOAuthSafeError = (typeof GOOGLE_OAUTH_SAFE_ERRORS)[number]

export function googleOAuthSafeError(value: unknown): GoogleOAuthSafeError {
  const bruto =
    typeof value === 'string'
      ? value
      : value && typeof value === 'object'
        ? (value as { error?: unknown; status?: unknown }).error ??
          (value as { status?: unknown }).status
        : null
  const normalizado =
    typeof bruto === 'string' ? bruto.trim().toLowerCase() : ''
  return (GOOGLE_OAUTH_SAFE_ERRORS as readonly string[]).includes(normalizado)
    ? (normalizado as GoogleOAuthSafeError)
    : 'unknown'
}

/** Converte o erro seguro do Google no código estável da tela/auditoria. */
export function codigoDiagnosticoDoErroGoogle(
  value: unknown
): GoogleOAuthDiagnosticCode {
  switch (googleOAuthSafeError(value)) {
    case 'access_denied':
      return 'google_denied'
    case 'admin_policy_enforced':
      return 'google_admin_policy_enforced'
    case 'invalid_client':
      return 'google_invalid_client'
    case 'invalid_grant':
      return 'google_invalid_grant'
    case 'invalid_request':
      return 'google_invalid_request'
    case 'org_internal':
      return 'google_org_internal'
    case 'redirect_uri_mismatch':
      return 'google_redirect_uri_mismatch'
    case 'unauthorized_client':
      return 'google_unauthorized_client'
    case 'unsupported_grant_type':
      return 'google_unsupported_grant_type'
    default:
      return 'google_error'
  }
}
