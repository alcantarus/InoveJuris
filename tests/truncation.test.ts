import { describe, expect, it } from 'vitest'
import { applyCap, partialKpiMessage, truncationMessage } from '../lib/truncation'

describe('truncation (Fase 2 item 0.4)', () => {
  it('cap+1 linhas truncam e a extra é descartada', () => {
    const result = applyCap([1, 2, 3, 4], 3)
    expect(result).toEqual({ rows: [1, 2, 3], truncated: true })
  })

  it('no teto ou abaixo não acusa truncamento', () => {
    expect(applyCap([1, 2, 3], 3).truncated).toBe(false)
    expect(applyCap(null, 3)).toEqual({ rows: [], truncated: false })
  })

  it('mensagens dizem o tamanho da amostra e que pode haver mais', () => {
    expect(truncationMessage(1000)).toContain('primeiros 1.000')
    expect(truncationMessage(1000)).toContain('pode haver mais')
    expect(partialKpiMessage(100)).toContain('Indicadores parciais')
  })
})
