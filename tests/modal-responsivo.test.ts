import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Trava do modal responsivo Synapse.
 * Regressões de 16/12/2026, modal largura inteira no desktop:
 * 1) centralização por -translate-x-1/2 apagada pelo transform inline
 *    da animação (motion) — centralização tem que ser por flex;
 * 2) largura do chamador montada dinamicamente (`sm:${c}`): o Tailwind
 *    só gera classe escrita literal no código-fonte, então
 *    `sm:max-w-lg` não existia no CSS final e o w-full esticava o
 *    modal Ajustar previsão/prorrogar. Largura entra por mapa literal.
 */
const root = path.resolve(__dirname, '..')
const modal = readFileSync(path.join(root, 'components', 'Modal.tsx'), 'utf8')

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) return tsxFiles(full)
    return full.endsWith('.tsx') ? [full] : []
  })
}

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
  })

  it('largura do chamador é literal, nunca montada dinamicamente', () => {
    expect(modal).not.toContain('`sm:${')
    // Prorrogar usa max-w-lg (512px): o literal tem que existir para o
    // Tailwind gerar a classe no CSS final.
    expect(modal).toContain("'max-w-lg': 'sm:max-w-lg'")
    expect(modal).toContain("'max-w-xl': 'sm:max-w-xl'")
    expect(modal).toContain("'max-w-2xl': 'sm:max-w-2xl'")
  })

  it('toda largura max-w-* usada por chamador de Modal tem literal no mapa', () => {
    const used = new Set<string>()
    for (const dir of ['app', 'components']) {
      for (const file of tsxFiles(path.join(root, dir))) {
        const src = readFileSync(file, 'utf8')
        for (const m of src.matchAll(/<Modal\b[^>]*?className="([^"]*)"/gs)) {
          for (const token of m[1].split(/\s+/)) {
            if (token.startsWith('max-w-')) used.add(token)
          }
        }
      }
    }
    expect(used.size).toBeGreaterThan(0)
    for (const token of used) {
      expect(modal, `falta literal sm:${token} no mapa do Modal`).toContain(
        `'${token}': 'sm:${token}'`,
      )
    }
  })

  it('fechar tem alvo de toque de pelo menos 40px', () => {
    expect(modal).toContain('h-11 w-11')
  })
})
