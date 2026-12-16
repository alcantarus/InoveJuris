import { describe, expect, it } from 'vitest'
import {
  CLIENT_COLUMNS_SEM_SENHA_INSS,
  USER_COLUMNS_SEM_SEGREDOS,
  sanitizeBrowserSelect,
  stripInssPasswordFromWrite,
  stripSensitiveFields,
} from '@/lib/parceiros/privacy'

// Contenção Fase 0: senha do Meu INSS nunca chega ao navegador.
describe('sanitizeBrowserSelect — clients', () => {
  it("select('*') vira colunas explícitas sem inssPassword", () => {
    const result = sanitizeBrowserSelect('clients', '*')
    expect(result).toBe(CLIENT_COLUMNS_SEM_SENHA_INSS)
    expect(result).not.toContain('inssPassword')
    expect(result).toContain('name')
    expect(result).toContain('"birthDate"')
  })

  it('select() sem colunas (retorno de insert/update) também é seguro', () => {
    expect(sanitizeBrowserSelect('clients')).toBe(CLIENT_COLUMNS_SEM_SENHA_INSS)
    expect(sanitizeBrowserSelect('clients', '')).toBe(CLIENT_COLUMNS_SEM_SENHA_INSS)
    expect(sanitizeBrowserSelect('clients', null)).toBe(CLIENT_COLUMNS_SEM_SENHA_INSS)
  })

  it('pedido explícito de inssPassword é removido, resto preservado', () => {
    expect(sanitizeBrowserSelect('clients', 'id, name, inssPassword')).toBe('id, name')
    expect(sanitizeBrowserSelect('clients', '"inssPassword", id')).toBe('id')
    expect(sanitizeBrowserSelect('clients', 'senha:inssPassword, id')).toBe('id')
  })

  it('só inssPassword pedido não vira select vazio', () => {
    expect(sanitizeBrowserSelect('clients', 'inssPassword')).toBe('id')
  })

  it('colunas normais passam intactas (picker/listagem)', () => {
    expect(sanitizeBrowserSelect('clients', 'id, name')).toBe('id, name')
    expect(sanitizeBrowserSelect('clients', 'id,name,document,phone')).toBe('id, name, document, phone')
  })
})

describe('sanitizeBrowserSelect — users e joins', () => {
  it("users select('*') não traz hash, MFA nem auth_id", () => {
    const result = sanitizeBrowserSelect('users', '*')
    expect(result).toBe(USER_COLUMNS_SEM_SEGREDOS)
    expect(result).not.toContain('password')
    expect(result).not.toContain('mfa_secret')
    expect(result).not.toContain('auth_id')
  })

  it('pedido explícito de segredo de users é removido', () => {
    expect(sanitizeBrowserSelect('users', 'id, name, password, mfa_secret, auth_id')).toBe('id, name')
  })

  it('join embutido clients(*) / users(*) é sanitizado', () => {
    const contracts = sanitizeBrowserSelect('contracts', '*, clients(name), indicators(name), installments(*)')
    expect(contracts).toContain('clients(name)')
    expect(contracts).not.toContain('inssPassword')

    const embeddedStar = sanitizeBrowserSelect('contracts', 'id, clients(*)')
    expect(embeddedStar).toContain(`clients(${CLIENT_COLUMNS_SEM_SENHA_INSS})`)

    const alias = sanitizeBrowserSelect('contracts', 'id, cliente:clients(*)')
    expect(alias).not.toContain('inssPassword')
    expect(alias).toContain('cliente:clients(id,')

    const hint = sanitizeBrowserSelect('contracts', 'id, clients!inner(*)')
    expect(hint).not.toContain('inssPassword')

    const users = sanitizeBrowserSelect('client_interactions', '*, users(*)')
    expect(users).not.toContain('password')
    expect(users).not.toContain('mfa_secret')
  })

  it('outras tabelas preservam o pedido (só segredo sai)', () => {
    expect(sanitizeBrowserSelect('processes', '*')).toBe('*')
    expect(sanitizeBrowserSelect('processes')).toBe('*')
    expect(sanitizeBrowserSelect('processes', 'id, number')).toBe('id, number')
  })
})

describe('escrita e minimização', () => {
  it('payload de escrita em clients perde inssPassword sem apagar o resto', () => {
    expect(stripInssPasswordFromWrite({ name: 'Maria', inssPassword: 'segredo' }))
      .toEqual({ name: 'Maria' })
    expect(stripInssPasswordFromWrite([{ id: 1, inssPassword: 'x' }, { id: 2 }]))
      .toEqual([{ id: 1 }, { id: 2 }])
  })

  it('stripSensitiveFields remove sensíveis da listagem', () => {
    const person = stripSensitiveFields({
      id: 1, name: 'Maria', inssPassword: 'segredo', pisNisNit: '123',
      lgpd_consent: true, lgpd_source: 'site',
    })
    expect(person).toEqual({ id: 1, name: 'Maria' })
  })
})
