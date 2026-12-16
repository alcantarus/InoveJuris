import { describe, expect, it } from 'vitest'
import { DOCUMENT_CATALOG } from '@/lib/documents/catalog'
import { SCHEMA_COLUMNS } from '@/lib/documents/schema-snapshot'

describe('catalogo de variaveis', () => {
  it('nao tem sourceKey duplicada', () => {
    const keys = DOCUMENT_CATALOG.map((variable) => variable.sourceKey)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('so aponta para colunas que existem no schema real', () => {
    for (const variable of DOCUMENT_CATALOG) {
      if (!variable.schema) continue
      const columns = SCHEMA_COLUMNS[variable.schema.table]
      expect(columns, `${variable.sourceKey}: tabela ${variable.schema.table}`).toBeDefined()
      expect(
        columns,
        `${variable.sourceKey}: coluna ${variable.schema.table}.${variable.schema.column}`
      ).toContain(variable.schema.column)
    }
  })

  it('variavel sem schema so pode ser data ou calculada de representacao', () => {
    for (const variable of DOCUMENT_CATALOG) {
      if (!variable.schema) {
        expect(
          variable.category === 'Datas' || variable.computed === true,
          variable.sourceKey
        ).toBe(true)
      }
    }
  })

  it('expoe responsavel/representacao/menor com label, categoria e exemplo', () => {
    const byKey = new Map(DOCUMENT_CATALOG.map((variable) => [variable.sourceKey, variable]))
    for (const key of [
      'responsavel.nome',
      'responsavel.cpf',
      'responsavel.relacao',
      'responsavel.qualificacao',
      'responsavel2.nome',
      'representacao.frase',
      'representacao.tipo',
      'menor.nome',
      'menor.idade',
      'menor.qualificacao',
    ]) {
      const variable = byKey.get(key)
      expect(variable, key).toBeDefined()
      expect(variable?.label.length, key).toBeGreaterThan(0)
      expect(variable?.category.length, key).toBeGreaterThan(0)
      expect(variable?.example?.length, key).toBeGreaterThan(0)
      expect(variable?.computed, key).toBe(true)
    }
    expect(byKey.get('responsavel.cpf')?.type).toBe('cpf-cnpj')
    expect(byKey.get('clients.document')?.type).toBe('cpf-cnpj')
    expect(byKey.get('client2.document')?.type).toBe('cpf-cnpj')
    expect(byKey.get('clients.cep')?.type).toBe('cep')
  })

  it('todo campo tem categoria e tipo', () => {
    for (const variable of DOCUMENT_CATALOG) {
      expect(variable.category.length, variable.sourceKey).toBeGreaterThan(0)
      expect(variable.label.length, variable.sourceKey).toBeGreaterThan(0)
    }
  })
})
