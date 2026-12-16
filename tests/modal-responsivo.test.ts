import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Trava do modal responsivo Synapse.
 * Regressão de 16/12/2026: modal ocupando a largura inteira no desktop.
 * Causa: centralização por -translate-x-1/2 apagada pelo transform inline
 * da animação (motion). A centralização tem que ser por flex.
 */
const modal = readFileSync(
  path.resolve(__dirname, '..', 'components', 'Modal.tsx'),
  'utf8',
)

describe('modal responsivo', () => {
  it('centraliza por flex, nunca por translate', () => {
    expect(modal).toContain('items-end justify-center sm:items-center')
    expect(modal).not.toContain('-translate-x-1/2')
    expect(modal).not.toContain('-translate-y-1/2')
    expect(modal).not.toContain('left-1/2')
  })

  it('celular é bottom sheet largura total com safe-area', () => {
    expect(modal).toContain('rounded-t-3xl')
    expect(modal).toContain('pb-[env(safe-area-inset-bottom)]')
    expect(modal).toContain('max-h-[92dvh]')
  })

  it('desktop tem largura máxima confortável e margem', () => {
    expect(modal).toContain('sm:p-6')
    expect(modal).toContain('sm:max-h-[85dvh]')
    expect(modal).toContain('sm:max-w-3xl')
    // Largura do chamador só vale do tablet para cima.
    expect(modal).toContain('`sm:${c}`')
  })

  it('fechar tem alvo de toque de pelo menos 40px', () => {
    expect(modal).toContain('h-11 w-11')
  })
})
