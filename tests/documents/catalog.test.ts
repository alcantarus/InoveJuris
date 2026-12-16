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

  it('variavel sem schema so pode ser calculada (Datas)', () => {
    for (const variable of DOCUMENT_CATALOG) {
      if (!variable.schema) expect(variable.category, variable.sourceKey).toBe('Datas')
    }
  })

  it('todo campo tem categoria e tipo', () => {
    for (const variable of DOCUMENT_CATALOG) {
      expect(variable.category.length, variable.sourceKey).toBeGreaterThan(0)
      expect(variable.label.length, variable.sourceKey).toBeGreaterThan(0)
    }
  })
})
