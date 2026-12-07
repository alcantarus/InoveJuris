import { describe, expect, it } from 'vitest'
import {
  generateMfaSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  mfaOtpauthUrl,
  normalizeRecoveryCode,
  totpCode,
  verifyTotp,
} from '@/lib/totp'

describe('TOTP', () => {
  it('gera segredo base32 com 32 caracteres', () => {
    const secret = generateMfaSecret()
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)
  })

  it('aceita o código atual e rejeita um código errado', () => {
    const secret = generateMfaSecret()
    const code = totpCode(secret)
    expect(code).toMatch(/^\d{6}$/)
    expect(verifyTotp(secret, code)).toBe(true)
    expect(verifyTotp(secret, code === '000000' ? '000001' : '000000')).toBe(false)
  })

  it('aceita um código da janela anterior (tolerância de relógio)', () => {
    const secret = generateMfaSecret()
    const previous = totpCode(secret, Date.now() - 30_000)
    expect(verifyTotp(secret, previous)).toBe(true)
  })

  it('rejeita códigos malformados', () => {
    const secret = generateMfaSecret()
    expect(verifyTotp(secret, '')).toBe(false)
    expect(verifyTotp(secret, '12345')).toBe(false)
    expect(verifyTotp(secret, 'abcdef')).toBe(false)
  })

  it('monta a URL otpauth com emissor e conta', () => {
    const url = mfaOtpauthUrl('ABCDEF', 'teste@inove.local')
    expect(url).toContain('otpauth://totp/')
    expect(url).toContain('secret=ABCDEF')
    expect(url).toContain('issuer=InoveJuris')
  })
})

describe('códigos de recuperação', () => {
  it('gera 10 códigos no formato XXXX-XXXX distintos', () => {
    const codes = generateRecoveryCodes()
    expect(codes).toHaveLength(10)
    expect(new Set(codes).size).toBe(10)
    for (const code of codes) expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
  })

  it('normaliza com ou sem hífen e minúsculas', () => {
    expect(normalizeRecoveryCode('dk6fck38')).toBe('DK6F-CK38')
    expect(normalizeRecoveryCode('DK6F-CK38')).toBe('DK6F-CK38')
    expect(normalizeRecoveryCode(' dk6f ck38 ')).toBe('DK6F-CK38')
  })

  it('hash é estável e distingue códigos diferentes', () => {
    expect(hashRecoveryCode('dk6fck38')).toBe(hashRecoveryCode('DK6F-CK38'))
    expect(hashRecoveryCode('DK6F-CK38')).not.toBe(hashRecoveryCode('AAAA-BBBB'))
  })
})
