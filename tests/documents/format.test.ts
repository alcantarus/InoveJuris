import { describe, expect, it } from 'vitest'
import {
  formatBoolean,
  formatCep,
  formatCpfCnpj,
  formatCurrencyBRL,
  formatDateBR,
  formatDateLong,
  formatValue,
  parseNumber,
  toDateParts,
} from '@/lib/documents/format'

describe('formatadores pt-BR', () => {
  it('formata datas sem deslocar fuso', () => {
    expect(formatDateBR('2026-12-15')).toBe('15/12/2026')
    expect(formatDateBR('2026-12-15T00:00:00.000Z')).toBe('15/12/2026')
    expect(formatDateBR('15/12/2026')).toBe('15/12/2026')
    expect(formatDateBR(null)).toBe('')
    expect(formatDateBR('invalida')).toBe('')
  })

  it('formata data por extenso', () => {
    expect(formatDateLong('2026-12-15')).toBe('15 de dezembro de 2026')
    expect(formatDateLong('2026-01-01')).toBe('1 de janeiro de 2026')
  })

  it('le numero em formatos brasileiros', () => {
    expect(parseNumber('1.234,56')).toBe(1234.56)
    expect(parseNumber('R$ 12.500,00')).toBe(12500)
    expect(parseNumber('12500.00')).toBe(12500)
    expect(parseNumber('')).toBeNull()
    expect(parseNumber(null)).toBeNull()
  })

  it('formata moeda', () => {
    expect(formatCurrencyBRL(12500)).toBe('R$ 12.500,00')
    expect(formatCurrencyBRL('R$ 12.500,00')).toBe('R$ 12.500,00')
    expect(formatCurrencyBRL('')).toBe('')
  })

  it('formata CPF e CNPJ', () => {
    expect(formatCpfCnpj('12345678909')).toBe('123.456.789-09')
    expect(formatCpfCnpj('11222333000181')).toBe('11.222.333/0001-81')
    expect(formatCpfCnpj('123')).toBe('123')
  })

  it('formata CEP', () => {
    expect(formatCep('01310100')).toBe('01310-100')
    expect(formatCep('01310-100')).toBe('01310-100')
    expect(formatCep('123')).toBe('123')
    expect(formatCep(null)).toBe('')
  })

  it('formata booleano', () => {
    expect(formatBoolean(true)).toBe('Sim')
    expect(formatBoolean(false)).toBe('Nao')
    expect(formatBoolean('true')).toBe('Sim')
  })

  it('formata por tipo do catalogo', () => {
    expect(formatValue('2026-12-15', 'date')).toBe('15/12/2026')
    expect(formatValue(12500, 'currency')).toBe('R$ 12.500,00')
    expect(formatValue('  texto  ', 'text')).toBe('texto')
    expect(formatValue('12345678909', 'cpf-cnpj')).toBe('123.456.789-09')
    expect(formatValue('11222333000181', 'cpf-cnpj')).toBe('11.222.333/0001-81')
    expect(formatValue('01310100', 'cep')).toBe('01310-100')
    expect(formatValue(undefined, 'text')).toBe('')
  })

  it('le partes de data valida', () => {
    expect(toDateParts('2026-12-15')).toEqual({ year: 2026, month: 12, day: 15 })
    expect(toDateParts(undefined)).toBeNull()
  })
})
