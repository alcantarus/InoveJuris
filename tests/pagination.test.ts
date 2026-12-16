import { describe, expect, it } from 'vitest'
import { clampPage, pageRange, totalPages } from '@/lib/pagination'
import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

describe('paginação real (Fase 2 Lote 5)', () => {
  it('páginas não repetem e cobrem o total', () => {
    expect(pageRange(1, 50)).toEqual({ from: 0, to: 49, page: 1 })
    expect(pageRange(2, 50)).toEqual({ from: 50, to: 99, page: 2 })
    expect(totalPages(1204, 50)).toBe(25)
    expect(clampPage(99, 1204, 50)).toBe(25)
    expect(clampPage(0, 0, 50)).toBe(1)
  })

  it('trava: teto silencioso novo sem total/aviso reprova', () => {
    // Arquivos com teto conhecido e tratado (total real, aviso de
    // truncamento ou busca no servidor). Teto novo fora da lista reprova.
    const allow = new Set([
      'app/relatorios/page.tsx', 'app/fluxo-caixa/movimentacoes/page.tsx',
      'components/documents/BatchGenerate.tsx',
      'components/documents/GenerateDocumentForm.tsx',
      'lib/parceiros/api-client.ts', 'lib/publications.ts',
      'lib/documents/acervo-save.ts', 'app/api/multiarea/catalogo/route.ts',
      'lib/parceiros/server.ts',
    ])
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) { if (name !== 'node_modules') walk(path); continue }
        if (!/\.(ts|tsx)$/.test(name)) continue
        const rel = path.replace(/\\/g, '/').replace(/^.*?(app|components|lib)\//, '$1/')
        const src = readFileSync(path, 'utf8')
        if (/\.limit\((500|1000|1500|2000|10000)\)/.test(src) && !allow.has(rel)) {
          offenders.push(rel)
        }
      }
    }
    for (const dir of ['app', 'components', 'lib']) {
      try { walk(join(process.cwd(), dir)) } catch { /* espelho parcial */ }
    }
    expect(offenders).toEqual([])
  })
})
