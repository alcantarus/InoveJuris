/**
 * Cifra do refresh token Google por escritório — SOMENTE servidor
 * (nunca importar no cliente).
 *
 * Mesmo padrão do cofre (lib/cofre/crypto.ts): AES-256-GCM, IV aleatório
 * por valor, tag de autenticação de 16 bytes explícita nos dois lados e
 * AAD amarrando o texto cifrado ao escopo exato (organização + ambiente):
 * copiar a linha para outro escritório ou para o outro ambiente não
 * decifra.
 *
 * A chave é PRÓPRIA das integrações — INTEGRACOES_CHAVE_MESTRA, separada
 * da COFRE_CHAVE_MESTRA — e vive fora do banco e do código, em variável
 * de ambiente do servidor (32 bytes em base64 ou hex de 64 chars). Sem a
 * chave, nada é gravado em texto puro: a operação avisa indisponível.
 * Nunca logar token nem chave.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export const INTEGRACOES_ENV_VAR = 'INTEGRACOES_CHAVE_MESTRA'

export class IntegracoesIndisponivelError extends Error {
  status = 503
  constructor() {
    super(
      `Integração Google indisponível: a chave do servidor (${INTEGRACOES_ENV_VAR}) ` +
        'não está configurada. Nada foi gravado em texto puro. ' +
        'Configure a variável na Vercel e tente de novo.'
    )
    this.name = 'IntegracoesIndisponivelError'
  }
}

export type EstadoChaveMestraIntegracoes = 'ok' | 'missing' | 'invalid'

/**
 * Diagnóstico sem expor valor: distingue ausência de formato inválido para
 * o preflight avisar antes de mandar a pessoa ao Google.
 */
export function estadoChaveMestraIntegracoes(
  env: NodeJS.ProcessEnv = process.env
): EstadoChaveMestraIntegracoes {
  const raw = String(env[INTEGRACOES_ENV_VAR] || '').trim()
  if (!raw) return 'missing'
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return 'ok'
  // Base64 estrito de 32 bytes: 43 chars + '=' (aceita também sem padding
  // apenas quando a decodificação fecha exatamente 32 bytes).
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return 'invalid'
  try {
    return Buffer.from(raw, 'base64').length === 32 ? 'ok' : 'invalid'
  } catch {
    return 'invalid'
  }
}

function chaveMestra(env: NodeJS.ProcessEnv = process.env): Buffer {
  const raw = String(env[INTEGRACOES_ENV_VAR] || '').trim()
  if (estadoChaveMestraIntegracoes(env) !== 'ok') {
    throw new IntegracoesIndisponivelError()
  }
  return /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, 'hex')
    : Buffer.from(raw, 'base64')
}

export function integracoesDisponivel(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return estadoChaveMestraIntegracoes(env) === 'ok'
}

export type TokenCifrado = { ciphertext: string; iv: string; tag: string }

export function cifrarRefreshToken(
  textoPuro: string,
  aad: string,
  env: NodeJS.ProcessEnv = process.env
): TokenCifrado {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', chaveMestra(env), iv, {
    authTagLength: 16,
  })
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  const ciphertext = Buffer.concat([
    cipher.update(textoPuro, 'utf8'),
    cipher.final(),
  ])
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  }
}

export function decifrarRefreshToken(
  valor: TokenCifrado,
  aad: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const tag = Buffer.from(valor.tag, 'base64')
  // Tag truncada não é aceita: autenticação enfraquecida é recusada.
  if (tag.length !== 16) throw new Error('Tag de autenticação inválida.')
  const decipher = createDecipheriv(
    'aes-256-gcm',
    chaveMestra(env),
    Buffer.from(valor.iv, 'base64'),
    { authTagLength: 16 }
  )
  decipher.setAAD(Buffer.from(aad, 'utf8'))
  decipher.setAuthTag(tag)
  return Buffer.concat([
    decipher.update(Buffer.from(valor.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8')
}

/** AAD padrão: amarra o token ao escritório + ambiente exatos. */
export function aadDoRefreshToken(scope: {
  organizationId: string
  environment: string
}): string {
  return `google-tenant:v1:${scope.organizationId}:${scope.environment}:refresh_token`
}
