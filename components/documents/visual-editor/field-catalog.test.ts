import { describe, expect, it } from 'vitest'
import { DOCUMENT_CATALOG } from '@/lib/documents/catalog'
import { EDITOR_FIELDS, searchFields, suggestBinding } from './field-catalog'

describe('catálogo do editor', () => {
  it('usa o catálogo oficial do motor (com representação), sem duplicar', () => {
    expect(EDITOR_FIELDS.length).toBe(DOCUMENT_CATALOG.length)
    expect(new Set(EDITOR_FIELDS.map((f) => f.sourceKey)).size).toBe(EDITOR_FIELDS.length)
    expect(EDITOR_FIELDS.some((f) => f.sourceKey === 'responsavel.nome')).toBe(true)
    expect(EDITOR_FIELDS.some((f) => f.sourceKey === 'representacao.frase')).toBe(true)
  })

  it('todo campo tem valor de exemplo para a prévia', () => {
    for (const field of EDITOR_FIELDS) expect(field.example.length).toBeGreaterThan(0)
  })
})

describe('busca por nome comum/sinônimo', () => {
  it('endereço encontra logradouro e afins', () => {
    const keys = searchFields('endereço').map((f) => f.sourceKey)
    expect(keys).toContain('clients.address')
    expect(keys).toContain('clients.neighborhood')
  })

  it('oab encontra OAB do advogado', () => {
    expect(searchFields('oab')[0].sourceKey).toBe('lawyer.oab')
  })

  it('cpf encontra documento do cliente', () => {
    expect(searchFields('cpf').map((f) => f.sourceKey)).toContain('clients.document')
  })

  it('mãe encontra responsável', () => {
    expect(searchFields('mãe').map((f) => f.sourceKey)).toContain('responsavel.nome')
  })

  it('sem termo devolve tudo', () => {
    expect(searchFields('')).toHaveLength(EDITOR_FIELDS.length)
  })
})

describe('sugestão de vínculo para etiqueta livre', () => {
  it('nome_cliente -> clients.name', () => {
    expect(suggestBinding('nome_cliente')?.field.sourceKey).toBe('clients.name')
  })

  it('cpf_cliente -> clients.document', () => {
    expect(suggestBinding('cpf_cliente')?.field.sourceKey).toBe('clients.document')
  })

  it('endereco -> clients.address', () => {
    expect(suggestBinding('endereco')?.field.sourceKey).toBe('clients.address')
  })

  it('etiqueta oficial vincula nela mesma', () => {
    const suggestion = suggestBinding('clients.name')
    expect(suggestion?.field.sourceKey).toBe('clients.name')
    expect(suggestion?.confidence).toBe(1)
  })

  it('etiqueta sem relação não sugere nada', () => {
    expect(suggestBinding('xyzzy_plugh')).toBeNull()
  })
})
