import { describe, expect, it } from 'vitest'
import { renderTemplate } from '@/lib/documents/render'
import { buildDocx, paragraph, readDocumentXml } from './helpers/docx-fixture'

describe('renderTemplate', () => {
  it('substitui valores mantendo o texto ao redor', () => {
    const docx = buildDocx(paragraph('Ola [[clients.name]], CPF [[clients.document]].'))

    const { buffer, missingTags } = renderTemplate({
      template: docx,
      data: {
        'clients.name': 'Maria Silva',
        'clients.document': '123.456.789-09',
      },
    })

    const xml = readDocumentXml(buffer)
    expect(xml).toContain('Ola')
    expect(xml).toContain('Maria Silva')
    expect(xml).toContain('123.456.789-09')
    expect(missingTags).toHaveLength(0)
  })

  it('substitui tag ausente por vazio e reporta', () => {
    const docx = buildDocx(paragraph('Nome: [[clients.name]].'))

    const { buffer, missingTags } = renderTemplate({ template: docx, data: {} })

    const xml = readDocumentXml(buffer)
    expect(xml).not.toContain('undefined')
    expect(xml).toContain('Nome: .')
    expect(missingTags).toEqual(['clients.name'])
  })

  it('renderiza laco simples', () => {
    const docx = buildDocx(paragraph('[[#items]][[name]] [[/items]]'))

    const { buffer } = renderTemplate({
      template: docx,
      data: { items: [{ name: 'Ana' }, { name: 'Beto' }] },
    })

    const xml = readDocumentXml(buffer)
    expect(xml).toContain('Ana')
    expect(xml).toContain('Beto')
  })

  it('preserva tabelas e estilos do modelo', () => {
    const table =
      '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>[[clients.name]]</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
    const docx = buildDocx(table)

    const { buffer } = renderTemplate({
      template: docx,
      data: { 'clients.name': 'Maria Silva' },
    })

    const xml = readDocumentXml(buffer)
    expect(xml).toContain('<w:tbl>')
    expect(xml).toContain('Maria Silva')
  })
})
