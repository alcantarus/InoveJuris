// M8 (auditoria 16/12/2026): leitura paginada e conferida do backup.
//
// Antes o generate lia cada tabela sem paginação (o teto do PostgREST
// cortava sem aviso — backup truncado silencioso) e, em erro de coluna,
// removia o filtro de organização/ambiente e entregava mesmo assim
// (fail-open de escopo). Agora:
// - leitura em páginas com `count: 'exact'`, conferindo o total ao final;
//   divergiu (truncou ou o total mudou no meio) = erro da tabela, nunca
//   ZIP parcial fingindo completo;
// - escopo pela classificação de lib/tenant-scope.ts, sem fallback: tabela
//   escopada cuja coluna falta no banco vira erro no manifesto, não dado
//   de outro tenant;
// - junção sem escopo próprio (contract_diseases/task_history) só entra
//   filtrada pelos pais do escopo.

import { BACKUP_PARENT_SCOPED_TABLES, backupTableScope } from './backup-tables'

export const BACKUP_PAGE_SIZE = 1000

export type BackupPage<T> = {
  data: T[] | null
  error: { message?: string } | null
  count: number | null
}

export type PaginatedFetchResult<T> = {
  rows: T[]
  total: number
}

/**
 * Busca todas as páginas chamando `fetchPage(from, to)` (range inclusivo,
 * como o PostgREST) e confere o total exato. Lança em erro de página ou
 * divergência de total — quem chama registra o erro da tabela.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => Promise<BackupPage<T>>,
  pageSize = BACKUP_PAGE_SIZE
): Promise<PaginatedFetchResult<T>> {
  const rows: T[] = []
  let total: number | null = null
  for (let from = 0; ; from += pageSize) {
    const { data, error, count } = await fetchPage(from, from + pageSize - 1)
    if (error) {
      throw new Error(error.message || 'Falha ao ler tabela do backup.')
    }
    if (total === null) {
      if (count === null || count === undefined) {
        throw new Error(
          'Leitura sem total exato (count): não dá para provar que o backup não truncou.'
        )
      }
      total = count
    } else if (count !== null && count !== undefined && count !== total) {
      throw new Error(
        `Total da tabela mudou durante a leitura (${total} -> ${count}). Backup desta tabela recusado; tente de novo.`
      )
    }
    const page = data ?? []
    rows.push(...page)
    if (page.length < pageSize || rows.length >= total) break
  }
  if (rows.length !== total) {
    throw new Error(
      `Leitura truncada: ${rows.length} de ${total} linhas. Backup desta tabela recusado.`
    )
  }
  return { rows, total }
}

export type BackupTableReadPlan = {
  /** Filtrar por environment na consulta. */
  filterEnvironment: boolean
  /** Filtrar por organization_id na consulta. */
  filterOrganization: boolean
  /** Junção: filtrar pelos ids do pai já escopados. */
  parent?: { parentTable: string; foreignKey: string }
  /** Coluna de ordenação estável para paginar. */
  orderBy: string
}

/**
 * Plano de leitura escopada de uma tabela do backup. `users` (export-only)
 * é filtrado por environment+organization como as tabelas de organização:
 * identidade de outro tenant não entra no ZIP.
 */
export function backupTableReadPlan(table: string): BackupTableReadPlan {
  const parent = BACKUP_PARENT_SCOPED_TABLES[table]
  if (parent) {
    return {
      filterEnvironment: false,
      filterOrganization: false,
      parent,
      orderBy: parent.foreignKey,
    }
  }
  const kind = backupTableScope(table)
  if (table === 'users' || kind === 'organization') {
    return { filterEnvironment: true, filterOrganization: true, orderBy: 'id' }
  }
  // environment / environment-pending-organization: environment sempre;
  // organization_id ainda não confirmado não é inventado no filtro (a
  // consulta quebraria pré-SQL), e o manifesto registra
  // filtered_organization: false para ninguém fingir que filtrou.
  return { filterEnvironment: true, filterOrganization: false, orderBy: 'id' }
}
