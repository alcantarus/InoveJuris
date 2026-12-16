import { describe, expect, it } from 'vitest'
import { analyzeTemplate } from '@/lib/documents/analyze'
import { DocumentTemplateError } from '@/lib/documents/types'
import { buildDocx, paragraph, runs } from './helpers/docx-fixture'

describe('analyzeTemplate', () => {
  it('extrai tags do documento', () => {
    const docx = buildDocx(paragraph('Ola [[clients.name]], CPF [[clients.document]].'))
    const result = analyzeTemplate(docx)

    expect(result.tags).toEqual(['clients.document', 'clients.name'])
    expect(result.issues.filter((issue) => issue.level === 'error')).toHaveLength(0)
  })

  it('reune tag quebrada entre runs e devolve DOCX canonico', () => {
    const docx = buildDocx(runs('[', '[clients.name]', ']'))
    const result = analyzeTemplate(docx)

    expect(result.tags).toContain('clients.name')
    expect(result.issues.some((issue) => issue.code === 'TEMPLATE_NORMALIZED')).toBe(true)

    const again = analyzeTemplate(result.normalized)
    expect(again.tags).toContain('clients.name')
    expect(again.issues.some((issue) => issue.code === 'TEMPLATE_NORMALIZED')).toBe(false)
  })

  it('nao junta colchetes entre paragrafos diferentes', () => {
    const docx = buildDocx(paragraph('[') + paragraph('[clients.name]'))
    const result = analyzeTemplate(docx)

    expect(result.tags).not.toContain('clients.name')
  })

  it('rejeita modelo com macro', () => {
    const docx = buildDocx(paragraph('[[x]]'), { macro: true })

    expect(() => analyzeTemplate(docx)).toThrowError(DocumentTemplateError)

    try {
      analyzeTemplate(docx)
    } catch (error) {
      expect((error as DocumentTemplateError).issues[0]?.code).toBe('MACRO_NOT_ALLOWED')
    }
  })

  it('rejeita arquivo que nao e DOCX', () => {
    expect(() => analyzeTemplate(Buffer.from('nao e um zip'))).toThrowError(DocumentTemplateError)
  })

  it('avisa quando nao ha tags', () => {
    const result = analyzeTemplate(buildDocx(paragraph('Documento sem variaveis.')))

    expect(result.tags).toHaveLength(0)
    expect(result.issues.some((issue) => issue.code === 'NO_TAGS')).toBe(true)
  })

  it('avisa sobre colchetes simples', () => {
    const result = analyzeTemplate(buildDocx(paragraph('Ola [clients.name]')))

    expect(result.issues.some((issue) => issue.code === 'SINGLE_BRACKETS')).toBe(true)
  })
})
