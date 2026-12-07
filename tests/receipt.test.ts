import { describe, expect, it } from 'vitest'
import { amountToWordsPtBR, numberToWordsPtBR } from '@/lib/receipt'

describe('valor por extenso (recibo)', () => {
  it('converte números inteiros', () => {
    expect(numberToWordsPtBR(0)).toBe('zero')
    expect(numberToWordsPtBR(100)).toBe('cem')
    expect(numberToWordsPtBR(101)).toBe('cento e um')
    expect(numberToWordsPtBR(1000)).toBe('mil')
    expect(numberToWordsPtBR(1234)).toBe('mil duzentos e trinta e quatro')
  })

  it('converte valores em reais e centavos', () => {
    expect(amountToWordsPtBR(1)).toBe('um real')
    expect(amountToWordsPtBR(500)).toBe('quinhentos reais')
    expect(amountToWordsPtBR(500.25)).toBe(
      'quinhentos reais e vinte e cinco centavos'
    )
  })
})
