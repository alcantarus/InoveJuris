import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { folderPath, tenantAcervoSegments } from '@/lib/files/path'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

describe('padrão único de gravação no Acervo', () => {
  it('conta legada e conta do escritório usam a mesma árvore legível', () => {
    const base = {
      organizationName: 'Alcântara Advocacia',
      organizationId: 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd',
      environment: 'test',
      module: 'documentos',
      clientName: 'Maria Silva',
      clientId: 7,
    }
    expect(folderPath(base)).toEqual(['Acervo', ...tenantAcervoSegments(base)])
    expect(folderPath(base)).toEqual([
      'Acervo',
      'Alcântara Advocacia (cf4c416b)',
      'Homologação',
      'Documentos',
      'Maria Silva (7)',
    ])
  })

  it('todos os gravadores do Acervo passam o nome da organização', () => {
    const gravadores = [
      'app/api/files/route.ts',
      'lib/documents/acervo-save.ts',
      'lib/documents/template-versions.ts',
    ]
    for (const arquivo of gravadores) {
      const fonte = read(arquivo)
      const chamadas = fonte.match(/folderPath\(\{[\s\S]*?\}\)/g) ?? []
      expect(chamadas.length, arquivo).toBeGreaterThan(0)
      for (const chamada of chamadas) {
        expect(chamada, arquivo).toContain('organizationName:')
      }
      expect(fonte, arquivo).not.toContain("segmentos = [ctx.environment")
    }
  })

  it('download legado continua pelo índice, sem depender do caminho', () => {
    const download = read('app/api/files/[id]/route.ts')
    const modelo = read('lib/documents/acervo.ts')
    expect(download).toContain('downloadFromDrive(row.drive_file_id, token, range)')
    expect(download).toContain('row.organization_id !== ctx.organizationId')
    expect(download).toContain('row.environment !== ctx.environment')
    expect(modelo).toContain('downloadFromDrive(file.drive_file_id, token)')
    expect(modelo).toContain('file.organization_id !== input.organizationId')
    expect(modelo).toContain('file.environment !== input.environment')
  })
})
