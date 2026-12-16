// F6 — LGPD de menor: permissão, minimização e retenção configurável.
// D4: clients.minor.read sem concessão ampla (SQL F6 só cria o slug);
// retenção configurável por organização, SEM prazo definitivo inventado:
// null = não expurgar automaticamente até o escritório definir (D4).

export const MINOR_READ_PERMISSION = 'clients.minor.read'

export interface RetentionConfig {
  /** dias para snapshot de documentos de menor; null = indefinido/não expurgar */
  documentSnapshotDays: number | null
  /** dias após fim do vínculo p/ responsável sem papel cliente; null = não expurgar */
  guardianAfterLinkDays: number | null
  /** dias para trilha de auditoria de vínculos */
  auditDays: number | null
}

export const DEFAULT_RETENTION: RetentionConfig = {
  documentSnapshotDays: null,
  guardianAfterLinkDays: null,
  auditDays: null,
}

/** true somente se há prazo definido E vencido. Sem prazo, nunca expurga. */
export function retentionExpired(days: number | null | undefined, sinceIso: string, reference: Date = new Date()): boolean {
  if (days == null || days < 0) return false
  const since = new Date(sinceIso)
  if (Number.isNaN(since.getTime())) return false
  return reference.getTime() - since.getTime() > days * 86_400_000
}

/** Minimização: campos que nunca vão para listagem/picker/busca. */
export const SENSITIVE_PERSON_FIELDS = ['inssPassword', 'pisNisNit', 'lgpd_consent', 'lgpd_source'] as const

export function stripSensitiveFields<T extends Record<string, unknown>>(person: T): T {
  const copy = { ...person }
  for (const field of SENSITIVE_PERSON_FIELDS) delete copy[field]
  return copy
}

/**
 * Contenção Fase 0 (16/12/2026): a senha do Meu INSS (`clients.inssPassword`,
 * texto puro legado) NUNCA chega ao navegador. O único caminho de leitura é o
 * Cofre auditado (lib/cofre, server-side, com permissão + confirmação +
 * auditoria). O dado NÃO é apagado do banco aqui — migração/limpeza do legado
 * é fluxo do Cofre, com conferência.
 *
 * A guarda é aplicada no Proxy de lib/supabase.ts ANTES da consulta sair:
 * `select('*')` em clients/users é reescrito para colunas explícitas seguras e
 * qualquer pedido explícito da coluna proibida é removido. Assim nem a
 * resposta de rede carrega o segredo (remover depois, no cliente, não bastaria).
 */

/** Todas as colunas de clients EXCETO inssPassword (schema-snapshot 15/12/2026). */
export const CLIENT_COLUMNS_SEM_SENHA_INSS = [
  'id', 'name', 'email', 'phone', 'address', '"addressNumber"', '"addressComplement"',
  'neighborhood', 'city', 'uf', 'cep', 'status', 'type', 'document',
  '"civilStatus"', 'nationality', 'profession', '"birthDate"', '"pisNisNit"',
  '"contractSigned"', '"proxySigned"', '"isMinor"', '"legalRepresentative"',
  'created_by', 'updated_by', 'created_at', 'environment',
  'lgpd_consent', 'lgpd_consent_date', 'lgpd_source', 'tags',
  'last_contact_at', 'next_follow_up_at', 'organization_id', 'area_visibility_mode',
].join(', ')

/** Colunas de users que podem ir ao navegador: sem hash, sem segredo MFA, sem auth_id. */
export const USER_COLUMNS_SEM_SEGREDOS = [
  'id', 'name', 'email', 'expiration_date', 'created_by', 'updated_by', 'created_at',
  'environment', 'is_superadmin', 'organization_id', 'mfa_required', 'mfa_enabled',
  'mfa_confirmed_at', 'max_concurrent_sessions', 'is_shared_account',
].join(', ')

/** Colunas que nenhum select do navegador pode pedir, em tabela nenhuma. */
export const NEVER_TO_BROWSER_COLUMNS = ['inssPassword', 'mfa_secret'] as const

const SAFE_COLUMNS_BY_TABLE: Record<string, string> = {
  clients: CLIENT_COLUMNS_SEM_SENHA_INSS,
  users: USER_COLUMNS_SEM_SEGREDOS,
}

/** Divide a lista do select nas vírgulas de topo (respeita parênteses e aspas). */
function splitSelectTokens(columns: string): string[] {
  const tokens: string[] = []
  let depth = 0
  let quoted = false
  let current = ''
  for (const char of columns) {
    if (char === '"') quoted = !quoted
    if (!quoted && char === '(') depth++
    if (!quoted && char === ')') depth--
    if (!quoted && depth === 0 && char === ',') {
      tokens.push(current)
      current = ''
    } else {
      current += char
    }
  }
  if (current.trim()) tokens.push(current)
  return tokens.map((token) => token.trim()).filter(Boolean)
}

/** Nome real da coluna num token simples: tira alias (`apelido:coluna`), cast e aspas. */
function plainColumnName(token: string): string {
  const withoutAlias = token.includes(':') && !token.includes('::')
    ? token.slice(token.lastIndexOf(':') + 1)
    : token
  return withoutAlias.split('::')[0].trim().replace(/^"|"$/g, '')
}

function isForbiddenColumn(table: string, column: string): boolean {
  if ((NEVER_TO_BROWSER_COLUMNS as readonly string[]).includes(column)) return true
  // Hash de senha e vínculo de auth só existem em users; fora dela, uma coluna
  // chamada "password" também não tem por que ir ao navegador.
  if (column === 'password') return true
  if (table === 'users' && column === 'auth_id') return true
  return false
}

/**
 * Reescreve a lista de colunas de um select do navegador removendo segredos.
 * - clients/users com `*`, vazio ou ausente → colunas explícitas seguras.
 * - pedido explícito de coluna proibida → token removido (se sobrar nada, `id`).
 * - join embutido `clients(*)`/`users(...)` → sanitizado recursivamente.
 * - demais tabelas: preserva o pedido, só removendo colunas proibidas.
 */
export function sanitizeBrowserSelect(table: string, columns?: string | null): string {
  const safe = SAFE_COLUMNS_BY_TABLE[table]
  if (!columns || !columns.trim()) return safe ?? '*'

  const kept: string[] = []
  for (const token of splitSelectTokens(columns)) {
    const embedded = token.match(/^([A-Za-z_][\w:!.]*)\s*\(([\s\S]*)\)$/)
    if (embedded) {
      // Prefixo pode ser `clients`, `cliente:clients` ou `clients!inner`:
      // a relação real é o trecho depois do alias e antes do hint.
      const prefix = embedded[1]
      const relation = prefix.split(':').pop()!.split('!')[0]
      kept.push(`${prefix}(${sanitizeBrowserSelect(relation, embedded[2])})`)
      continue
    }
    if (token === '*') {
      kept.push(safe ?? '*')
      continue
    }
    if (isForbiddenColumn(table, plainColumnName(token))) continue
    kept.push(token)
  }
  return kept.length ? kept.join(', ') : 'id'
}

/**
 * Remove a senha do Meu INSS de payload de escrita vindo do navegador
 * (insert/update/upsert em clients). Gravar a senha só pelo Cofre auditado;
 * payload sem o campo não apaga o valor que já está no banco.
 */
export function stripInssPasswordFromWrite<T>(payload: T): T {
  if (Array.isArray(payload)) {
    return payload.map((item) => stripInssPasswordFromWrite(item)) as T
  }
  if (payload && typeof payload === 'object') {
    const copy = { ...(payload as Record<string, unknown>) }
    delete copy.inssPassword
    return copy as T
  }
  return payload
}

/**
 * A2 (auditoria 16/12/2026): redação de menor na listagem de Parceiros.
 * Sem `clients.minor.read`, nenhum campo identificador sai — inclusive o
 * nome (antes visível) e a idade derivada em `capacity`. Sobra só a
 * existência do cadastro protegido, com papéis/estado para a operação.
 */
export const MINOR_REDACTED_NAME = 'Menor de idade (cadastro protegido)'

export function redactMinorPerson<T extends Record<string, any>>(person: T): T {
  const capacity = person.capacity && typeof person.capacity === 'object'
    ? { ...person.capacity, age: null, warnings: [] }
    : person.capacity
  return {
    ...person,
    name: MINOR_REDACTED_NAME,
    document: null,
    document_normalized: null,
    email: null,
    phone: null,
    birthDate: null,
    capacity,
    minorRedacted: true,
  }
}

/**
 * Busca não pode casar campo redigido: sem `clients.minor.read`, menor não
 * aparece em resultado de busca (nome/documento/e-mail são justamente os
 * campos pesquisados — devolver a linha redigida viraria oráculo de
 * existência por CPF/nome). Sem termo de busca, a listagem mostra o
 * cadastro protegido redigido.
 */
export function excludeMinorsFromSearch<T extends { capacity?: { isMinor?: boolean } | null; isMinor?: boolean | null }>(
  people: T[],
  search: string | undefined,
  minorAllowed: boolean,
): T[] {
  if (minorAllowed || !search?.trim()) return people
  return people.filter((p) => !(p.capacity?.isMinor ?? p.isMinor))
}

/** Menor pela flag OU pela data de nascimento (flag desatualizada não libera). */
export function isMinorRow(
  row: { isMinor?: boolean | null; birthDate?: string | null; capacity_status?: string | null; emancipation_date?: string | null } | null | undefined,
  reference: Date = new Date(),
): boolean {
  if (!row) return false
  if (row.capacity_status === 'emancipado') return false
  if (row.isMinor) return true
  if (!row.birthDate) return false
  const birth = new Date(`${String(row.birthDate).slice(0, 10)}T12:00:00Z`)
  if (Number.isNaN(birth.getTime())) return false
  const eighteenth = new Date(Date.UTC(
    birth.getUTCFullYear() + 18, birth.getUTCMonth(), birth.getUTCDate(), 12,
  ))
  return reference.getTime() < eighteenth.getTime()
}
