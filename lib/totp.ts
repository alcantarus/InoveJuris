import { createHmac, randomBytes, timingSafeEqual } from 'crypto'

/**
 * TOTP (RFC 6238) para a MFA dos usuários - segundo fator por aplicativo
 * autenticador (Google Authenticator, Microsoft Authenticator etc.).
 *
 * O segredo fica no servidor (tabela só acessível por service_role) e nunca é
 * enviado depois do cadastro. A verificação acontece em Node; o banco guarda
 * apenas estado (ativada/exigida) e códigos de recuperação com hash.
 */

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const DIGITS = 6
const PERIOD = 30

function base32Encode(buffer: Buffer): string {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of buffer) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31]
  return output
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const char of clean) {
    const index = BASE32.indexOf(char)
    if (index < 0) continue
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

/** Novo segredo aleatório em base32 (160 bits). */
export function generateMfaSecret(): string {
  return base32Encode(randomBytes(20))
}

/** URL `otpauth://` para o QR code do autenticador. */
export function mfaOtpauthUrl(secret: string, account: string, issuer = 'InoveJuris'): string {
  const label = encodeURIComponent(`${issuer}:${account}`)
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(PERIOD),
  })
  return `otpauth://totp/${label}?${params.toString()}`
}

function hotp(secret: string, counter: number): string {
  const key = base32Decode(secret)
  const buffer = Buffer.alloc(8)
  buffer.writeBigUInt64BE(BigInt(counter))
  const hmac = createHmac('sha1', key).update(buffer).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff)
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0')
}

/** Código TOTP válido no instante informado. */
export function totpCode(secret: string, at: number = Date.now()): string {
  return hotp(secret, Math.floor(at / 1000 / PERIOD))
}

/**
 * Valida um código TOTP aceitando uma janela de ±1 período (relógio do
 * celular levemente adiantado/atrasado).
 */
export function verifyTotp(secret: string, code: string, at: number = Date.now()): boolean {
  const clean = String(code || '').replace(/\D/g, '')
  if (clean.length !== DIGITS) return false
  const counter = Math.floor(at / 1000 / PERIOD)
  for (let offset = -1; offset <= 1; offset++) {
    const expected = hotp(secret, counter + offset)
    const a = Buffer.from(expected)
    const b = Buffer.from(clean)
    if (a.length === b.length && timingSafeEqual(a, b)) return true
  }
  return false
}

/** Códigos de recuperação (formato XXXX-XXXX), exibidos uma única vez. */
export function generateRecoveryCodes(quantity = 10): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const codes: string[] = []
  for (let i = 0; i < quantity; i++) {
    const bytes = randomBytes(8)
    let code = ''
    for (let j = 0; j < 8; j++) {
      if (j === 4) code += '-'
      code += alphabet[bytes[j] % alphabet.length]
    }
    codes.push(code)
  }
  return codes
}

/**
 * Normaliza o código de recuperação para XXXX-XXXX (aceita com ou sem hífen,
 * maiúsculas/minúsculas) e devolve o hash SHA-256. Nunca armazenamos o código
 * puro - só o hash.
 */
export function normalizeRecoveryCode(code: string): string {
  const raw = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw
}

export function hashRecoveryCode(code: string): string {
  return createHmac('sha256', 'inovejuris-mfa-recovery')
    .update(normalizeRecoveryCode(code))
    .digest('hex')
}
