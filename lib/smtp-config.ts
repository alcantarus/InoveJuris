import nodemailer from 'nodemailer'

/**
 * Configuracao SMTP carregada no servidor.
 *
 * A senha nunca vai para o navegador: o GET /api/settings devolve apenas
 * `has_password`. Teste e envio releem o segredo aqui, com service_role.
 */
export type ServerSmtpConfig = {
  host: string
  port: number
  user: string
  secure: boolean
  from_email: string
  password: string
}

function normalize(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Le a smtp_config mais recente do ambiente (e da organizacao, quando
 * informada). Aceita o formato novo (`password`) e o legado (`pass`).
 */
export async function loadSmtpConfig(
  client: any,
  environment: string,
  organizationId?: string | null
): Promise<ServerSmtpConfig | null> {
  let query = client
    .from('system_settings')
    .select('value')
    .eq('key', 'smtp_config')
    .eq('environment', environment)

  if (organizationId) {
    query = query.eq('organization_id', organizationId)
  } else {
    // Sem tenant resolvido, usa apenas a configuracao global. Nao pega a
    // senha de outra organizacao por engano.
    query = query.is('organization_id', null)
  }

  const { data, error } = await query
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.warn('[smtp] Falha ao ler smtp_config:', error.message)
    return null
  }

  const value = data?.value
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null

  const config = value as Record<string, unknown>

  return {
    host: normalize(config.host),
    port: Number(config.port) || 587,
    user: normalize(config.user),
    secure: config.secure === true,
    from_email: normalize(config.from_email),
    password: normalize(config.password) || normalize(config.pass),
  }
}

/**
 * TLS seguro por padrao. `SMTP_ALLOW_INSECURE_TLS=true` existe apenas para
 * servidores internos com certificado autoassinado; nunca use em producao.
 */
export function smtpTlsOptions() {
  return {
    rejectUnauthorized: process.env.SMTP_ALLOW_INSECURE_TLS !== 'true',
  }
}

export function createSmtpTransport(config: ServerSmtpConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure || config.port === 465,
    auth: {
      user: config.user,
      pass: config.password,
    },
    tls: smtpTlsOptions(),
  })
}
