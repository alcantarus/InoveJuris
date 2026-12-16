import { describe, expect, it } from 'vitest'
import { analyzeTemplate } from '@/lib/documents/analyze'
import { buildSeedDocx, seedPresetKeys } from '@/lib/documents/seed'
import { DocumentTemplateError } from '@/lib/documents/types'

describe('modelo-semente', () => {
  it('tem presets de contrato e procuracao', () => {
    expect(seedPresetKeys()).toEqual(expect.arrayContaining(['contrato-honorarios', 'procuracao-ad-judicia']))
  })

  it('gera DOCX valido com as tags do preset', () => {
    const { buffer, title } = buildSeedDocx({ preset: 'contrato-honorarios' })

    expect(title).toContain('Contrato')
    const analysis = analyzeTemplate(buffer)
    expect(analysis.tags).toContain('clients.name')
    expect(analysis.tags).toContain('clients.nationality')
    expect(analysis.tags).toContain('representacao.frase')
    expect(analysis.issues.filter((issue) => issue.level === 'error')).toHaveLength(0)
  })

  it('restringe aos campos escolhidos', () => {
    const { buffer } = buildSeedDocx({ preset: 'contrato-honorarios', fields: ['clients.name'] })
    const analysis = analyzeTemplate(buffer)

    expect(analysis.tags).toEqual(['clients.name'])
  })

  it('rejeita preset e campo desconhecidos', () => {
    expect(() => buildSeedDocx({ preset: 'xpto' })).toThrowError(DocumentTemplateError)
    expect(() =>
      buildSeedDocx({ preset: 'contrato-honorarios', fields: ['nao.existe'] })
    ).toThrowError(DocumentTemplateError)
  })
})
