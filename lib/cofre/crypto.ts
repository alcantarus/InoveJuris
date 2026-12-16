/**
 * Cifra do cofre por área — SOMENTE servidor (nunca importar no cliente).
 *
 * AES-256-GCM com IV aleatório por valor e AAD amarrando o texto cifrado
 * ao escopo (organização + ambiente + cliente + campo): copiar a linha
 * para outro cliente/organização não decifra.
 *
 * A chave mestra vive FORA do banco e do código, na variável de ambiente
 * do servidor COFRE_CHAVE_MESTRA (32 bytes em base64 ou hex de 64 chars).
 * Sem a chave, o cofre avisa indisponível — nunca grava texto puro.
 * Nunca logar segredo nem chave.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export const COFRE_ENV_VAR = 'COFRE_CHAVE_MESTRA'

export class CofreIndisponivelError extends Error {
  status = 503
  constructor() {
    super(
      `Cofre indisponível: a chave do servidor (${COFRE_ENV_VAR}) não está configurada. ` +
      'Nada foi gravado em texto puro. Configure a variável na Vercel e tente de novo.'
    )
  }
}

function chaveMestra(env: NodeJS.ProcessEnv = process.env): Buffer {
  const raw = String(env[COFRE_ENV_VAR] || '').trim()
  if (!raw) throw new CofreIndisponivelError()
  const buf = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64')
  if (buf.length !== 32) throw new CofreIndisponivelError()
  return buf
}

export function cofreDisponivel(env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    chaveMestra(env)
    return true
  } catch {
    return false
  }
}

export type ValorCifrado = { ciphertext: string; iv: string; tag: string }

export function cifrarSegredo(
  textoPuro: string,
  aad: string,
  env: NodeJS.ProcessEnv = process.env
): ValorCifrado {
  const iv = randomBytes(12)
  // B3: comprimento da tag explícito (16 bytes) nos dois lados; decifrar
  // recusa tag truncada em vez de aceitar autenticação enfraquecida.
  const cipher = createCipheriv('aes-256-gcm', chaveMestra(env), iv, { authTagLength: 16 })
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(textoPuro, 'utf8'), cipher.final()])
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  }
}

export function decifrarSegredo(
  valor: ValorCifrado,
  aad: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    chaveMestra(env),
    Buffer.from(valor.iv, 'base64'),
    { authTagLength: 16 }
  )
  decipher.setAAD(Buffer.from(aad, 'utf8'))
  decipher.setAuthTag(Buffer.from(valor.tag, 'base64'))
  return Buffer.concat([
    decipher.update(Buffer.from(valor.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8')
}

/** AAD padrão: amarra o segredo ao escopo exato (org + ambiente + cliente + campo). */
export function aadDoSegredo(scope: {
  organizationId: string
  environment: string
  clientId: number
  fieldKey: string
}): string {
  return `cofre:v1:${scope.organizationId}:${scope.environment}:${scope.clientId}:${scope.fieldKey}`
}
