// Banco falso em memoria com a superficie do supabase-js usada pelo modulo
// de documentos (select/eq/in/order/limit/maybeSingle/single/insert/update).
// Serve para testar servico/lote sem banco real nem dados reais.

type Row = Record<string, any>

class FakeQuery {
  private filters: Array<(row: Row) => boolean> = []
  private orderBy: { column: string; ascending: boolean } | null = null
  private limitCount: number | null = null
  private operation: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private payload: Row | Row[] | null = null

  constructor(
    private tables: Record<string, Row[]>,
    private table: string,
    private failColumns: Set<string>
  ) {}

  select(_columns?: string) {
    return this
  }

  eq(column: string, value: unknown) {
    this.filters.push((row) => String(row[column]) === String(value))
    return this
  }

  is(column: string, value: unknown) {
    this.filters.push((row) =>
      value === null ? row[column] === null || row[column] === undefined : row[column] === value
    )
    return this
  }

  /** Suporta o padrao "coluna.is.null,coluna.eq." do update condicional. */
  or(expression: string) {
    const clauses = expression.split(',').map((clause) => {
      const [column, op, ...rest] = clause.split('.')
      return { column, op, value: rest.join('.') }
    })
    this.filters.push((row) =>
      clauses.some(({ column, op, value }) =>
        op === 'is' && value === 'null'
          ? row[column] === null || row[column] === undefined
          : String(row[column] ?? '') === value
      )
    )
    return this
  }

  in(column: string, values: unknown[]) {
    const set = new Set(values.map(String))
    this.filters.push((row) => set.has(String(row[column])))
    return this
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.orderBy = { column, ascending: options?.ascending !== false }
    return this
  }

  limit(count: number) {
    this.limitCount = count
    return this
  }

  insert(payload: Row | Row[]) {
    this.operation = 'insert'
    this.payload = payload
    return this
  }

  update(payload: Row) {
    this.operation = 'update'
    this.payload = payload
    return this
  }

  delete() {
    this.operation = 'delete'
    return this
  }

  private rows(): Row[] {
    if (!this.tables[this.table]) this.tables[this.table] = []
    return this.tables[this.table]
  }

  private matching(): Row[] {
    let rows = this.rows().filter((row) => this.filters.every((filter) => filter(row)))
    if (this.orderBy) {
      const { column, ascending } = this.orderBy
      rows = [...rows].sort((a, b) => {
        const cmp = String(a[column] ?? '').localeCompare(String(b[column] ?? ''), undefined, {
          numeric: true,
        })
        return ascending ? cmp : -cmp
      })
    }
    if (this.limitCount !== null) rows = rows.slice(0, this.limitCount)
    return rows
  }

  private execute(): { data: any; error: any } {
    const payloadColumns = !this.payload
      ? []
      : Array.isArray(this.payload)
        ? this.payload.flatMap((item) => Object.keys(item))
        : Object.keys(this.payload)
    const badColumn = payloadColumns.find((column) => this.failColumns.has(`${this.table}.${column}`))
    if (badColumn) {
      return {
        data: null,
        error: { message: `column ${this.table}.${badColumn} does not exist`, code: '42703' },
      }
    }

    if (this.operation === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload as Row]
      const inserted = items.map((item, index) => ({
        id: item.id ?? `${this.table}-${this.rows().length + index + 1}`,
        status: item.status ?? 'generated',
        created_at: '2026-12-16T12:00:00Z',
        ...item,
      }))
      this.rows().push(...inserted)
      return { data: inserted, error: null }
    }

    if (this.operation === 'update') {
      const rows = this.matching()
      for (const row of rows) Object.assign(row, this.payload)
      return { data: rows, error: null }
    }

    if (this.operation === 'delete') {
      const rows = this.matching()
      this.tables[this.table] = this.rows().filter((row) => !rows.includes(row))
      return { data: rows, error: null }
    }

    return { data: this.matching(), error: null }
  }

  async maybeSingle() {
    const { data, error } = this.execute()
    if (error) return { data: null, error }
    return { data: Array.isArray(data) ? data[0] ?? null : data, error: null }
  }

  async single() {
    const { data, error } = this.execute()
    if (error) return { data: null, error }
    const row = Array.isArray(data) ? data[0] : data
    return row ? { data: row, error: null } : { data: null, error: { message: 'not found' } }
  }

  then(onFulfilled: any, onRejected: any) {
    return Promise.resolve(this.execute()).then(onFulfilled, onRejected)
  }
}

export interface FakeAdmin {
  from: (table: string) => FakeQuery
  tables: Record<string, Row[]>
}

/**
 * failColumns: colunas que "nao existem" (ex.: generated_documents.acervo_status
 * antes do SQL), para testar a degradacao do codigo.
 */
export function createFakeAdmin(
  tables: Record<string, Row[]> = {},
  options: { failColumns?: string[] } = {}
): FakeAdmin {
  const failColumns = new Set(options.failColumns ?? [])
  return {
    tables,
    from: (table: string) => new FakeQuery(tables, table, failColumns),
  }
}
