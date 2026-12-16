// Fase 1 (isolamento no banco) — Frente B: classificação única de escopo
// `environment + organization`, compartilhada pelo Proxy do navegador
// (lib/supabase.ts) e pelo Proxy do servidor (lib/supabase-server.ts).
// Antes cada um tinha a própria lista e as semânticas divergiam.
//
// Regras:
// - Tabela tenant-scoped SEM organização na sessão/ctx = erro legível
//   (fail-closed). Nunca sai consulta só com `environment`, que combinada à
//   RLS legada (sem organization) era leitura cross-org silenciosa.
// - `environment` e `organization_id` de escrita são sempre os da
//   sessão/ctx: no navegador sobrescrevem o payload; no servidor, payload
//   divergente é erro (chamador server-side tem de declarar o escopo certo).
// - Degradação pré-SQL: tabela cuja coluna `organization_id` ainda não foi
//   confirmada no banco NÃO recebe filtro/injeção de org (não quebra a tela
//   com 400 de coluna inexistente), mas exige organização na sessão
//   (fail-closed) e recebe `environment`. Quando o SQL da Frente A criar a
//   coluna + backfill + RLS, mover o nome para ORGANIZATION_TABLES liga o
//   filtro — é a única mudança de código necessária nessa hora.
// - Tabela nova não classificada cai no padrão pré-SQL (environment +
//   organização obrigatória, sem injeção de org): não vaza sem sessão e não
//   quebra por coluna inexistente. Classifique-a aqui ao criá-la.

export type TenantScopeKind =
  /** Catálogo/identidade/link público: sem environment, sem organization. */
  | 'global'
  /** Vínculo usuário↔organização: chamador escopa explicitamente. */
  | 'membership'
  /** Só environment; organização não é exigida (auditoria). */
  | 'environment'
  /** Tenant, mas coluna organization_id pendente de SQL (ver cabeçalho). */
  | 'environment-pending-organization'
  /** Tenant completo: environment + organization_id injetados. */
  | 'organization'

/**
 * Exceções legítimas sem escopo automático:
 * - users/user_sessions: identidade compartilhada; bootstrap/login leem sem
 *   organização ativa. Segredos são contidos pela guarda da Fase 0
 *   (lib/parceiros/privacy.ts) e por RLS/grants — não por este Proxy.
 * - organizations/permissions/permission_aliases/legal_area_catalog:
 *   catálogo global (permission_aliases e legal_area_catalog nem têm
 *   coluna environment; filtrar gerava 400).
 * - geo_cache: cache global de IP.
 * - client_onboarding_tokens/indicator_tokens: link público; o token limita
 *   o registro e não há sessão/organização no navegador do visitante.
 *   (Os fluxos públicos atuais passam por rotas /api/public/* no servidor.)
 * - contract_diseases: junção contrato↔doença sem environment/org próprios;
 *   o isolamento vem do contrato pai + RLS. Frente A: confirmar RLS via
 *   contrato ou adicionar colunas e reclassificar.
 */
export const GLOBAL_TABLES = new Set<string>([
  'users',
  'user_sessions',
  'geo_cache',
  'organizations',
  'permissions',
  'permission_aliases',
  'legal_area_catalog',
  'client_onboarding_tokens',
  'indicator_tokens',
  'contract_diseases',
])

/**
 * Vínculos de membership: têm organization_id, mas a leitura legítima é
 * multi-organização (ex.: listar as organizações do usuário no bootstrap/
 * overview) e não há environment confirmado. O Proxy não injeta nada; cada
 * chamador filtra user_id/organization_id explicitamente (server-side).
 */
export const MEMBERSHIP_TABLES = new Set<string>([
  'user_organizations',
  'organization_member_area_access',
  'organization_member_area_grants',
])

/** Auditoria: environment confirmado no código, organization_id não existe
 *  como coluna (vai dentro de new_data em audit_logs). Não exigir org aqui
 *  permite registrar evento global; o filtro de org é responsabilidade da
 *  leitura server-side. Frente A: avaliar coluna organization_id própria. */
export const ENVIRONMENT_ONLY_TABLES = new Set<string>([
  'audit_logs',
  'backup_logs',
])

/**
 * Tenant-scoped aguardando coluna organization_id (SQL Frente A).
 * Evidência no código em 16/12/2026:
 * - leads: nenhuma referência a organization_id; leitura/escrita só com
 *   environment (app/leads). Caso mais sensível.
 * - publications/publication_sync_log: o sync tenta gravar/filtrar
 *   organization_id com fallback para coluna ausente
 *   (lib/publications-sync.ts, app/api/djen-sync) — existência não
 *   confirmada; injetar aqui quebraria a fila pré-SQL.
 * - process_sync_log, diseases, product_diseases, installment_history:
 *   sem evidência de organization_id no código.
 * - task_history: sem environment (lib/backup-tables.ts) nem org; por isso
 *   também não recebe environment (ver TABLES_WITHOUT_ENVIRONMENT abaixo).
 * - v_client_guardians/vw_indicator_commission_status/
 *   vw_portal_commission_details: views com environment, sem
 *   organization_id exposto.
 */
export const PENDING_ORGANIZATION_TABLES = new Set<string>([
  'leads',
  'publications',
  'publication_sync_log',
  'process_sync_log',
  'diseases',
  'product_diseases',
  'installment_history',
  'task_history',
  'v_client_guardians',
  'vw_indicator_commission_status',
  'vw_portal_commission_details',
])

/** Sem coluna environment: o Proxy não injeta environment (geraria 400). */
export const TABLES_WITHOUT_ENVIRONMENT = new Set<string>([
  'contract_diseases',
  'task_history',
])

/**
 * Tabelas com organization_id confirmado (medido em 26/11/2026 + evidência
 * de código de 16/12/2026). Entradas mortas removidas: users, user_sessions,
 * client_onboarding_tokens e indicator_tokens estavam aqui e também nas
 * exceções — a exceção vencia e a lista induzia a erro de leitura.
 * Adicionadas por evidência de código server-side que já filtra/grava
 * organization_id sem fallback: files, generated_documents,
 * document_template_versions, template_variable_bindings (Documentos),
 * partner_area_field_defs, partner_area_values, partner_vault_audit
 * (Cofre), member_invites (convites).
 */
export const ORGANIZATION_TABLES = new Set<string>([
  'bank_accounts',
  'birthday_messages',
  'birthday_templates',
  'client_documents',
  'client_interactions',
  'client_relationships',
  'client_roles',
  'client_tags',
  'clients',
  'partner_alerts',
  'partner_area_field_defs',
  'partner_area_values',
  'partner_vault_audit',
  'partner_payables',
  'partner_supplier_profiles',
  'shared_custody_waivers',
  'commission_payments',
  'contracts',
  'contract_expenses',
  'contract_gps_events',
  'contract_gps_guides',
  'contract_gps_movements',
  'document_template_versions',
  'document_templates',
  'files',
  'financial_categories',
  'financial_transactions',
  'generated_documents',
  'indicators',
  'installments',
  'kanban_boards',
  'kanban_columns',
  'law_areas',
  'lawyers',
  'legal_contract_workflow',
  'legal_contracts',
  'login_attempts',
  'marketing_logs',
  'member_invites',
  'notifications',
  'payments',
  'process_deadlines',
  'processes',
  'products',
  'role_permissions',
  'roles',
  'system_settings',
  'tasks',
  'template_variable_bindings',
  'template_variables',
  'trusted_devices',
  'user_roles',
])

export function tenantScopeKind(table: string): TenantScopeKind {
  if (GLOBAL_TABLES.has(table)) return 'global'
  if (MEMBERSHIP_TABLES.has(table)) return 'membership'
  if (ENVIRONMENT_ONLY_TABLES.has(table)) return 'environment'
  if (PENDING_ORGANIZATION_TABLES.has(table)) return 'environment-pending-organization'
  if (ORGANIZATION_TABLES.has(table)) return 'organization'
  // Não classificada: padrão pré-SQL fail-closed (ver cabeçalho).
  return 'environment-pending-organization'
}

/** A consulta exige organização ativa (sessão no cliente, ctx no servidor)? */
export function requiresOrganization(table: string): boolean {
  const kind = tenantScopeKind(table)
  return kind === 'organization' || kind === 'environment-pending-organization'
}

/** Injeta filtro/payload organization_id? Só onde a coluna é confirmada. */
export function injectsOrganization(table: string): boolean {
  return tenantScopeKind(table) === 'organization'
}

/** Injeta filtro/payload environment? */
export function injectsEnvironment(table: string): boolean {
  const kind = tenantScopeKind(table)
  if (kind === 'global' || kind === 'membership') return false
  return !TABLES_WITHOUT_ENVIRONMENT.has(table)
}

export const TENANT_SCOPE_MISSING_CODE = 'TENANT_SCOPE_MISSING'

export function tenantScopeMissingMessage(table: string): string {
  return (
    `Consulta a "${table}" bloqueada: a sessão está sem organização ativa. ` +
    'Selecione uma organização ou faça login novamente. ' +
    'Nenhum dado foi lido ou gravado sem isolamento de organização.'
  )
}

/** Erro no formato do supabase-js ({ data: null, error }) para fail-closed
 *  no navegador sem quebrar o contrato que as telas já tratam. */
export function tenantScopeMissingResult(table: string) {
  return {
    data: null,
    error: {
      message: tenantScopeMissingMessage(table),
      code: TENANT_SCOPE_MISSING_CODE,
      details: 'organization_id ausente na sessão',
      hint: 'Selecione uma organização ou faça login novamente.',
    },
    count: null,
    status: 403,
    statusText: 'Forbidden',
  }
}

/** Erro de coluna organization_id inexistente (pré-SQL), para degradação
 *  documentada em pontos de chamada que sabem refazer a consulta. */
export function isMissingOrganizationColumnError(error: unknown): boolean {
  const message = String((error as any)?.message || error || '')
  return (
    /organization_id/i.test(message) &&
    (/42703/.test(message) ||
      /column .*organization_id.* does not exist/i.test(message) ||
      /Could not find the 'organization_id' column/i.test(message))
  )
}

type Row = Record<string, unknown>

function mapRows(data: unknown, fn: (row: Row) => Row): unknown {
  if (Array.isArray(data)) return data.map((item) => (item && typeof item === 'object' ? fn(item as Row) : item))
  if (data && typeof data === 'object') return fn(data as Row)
  return data
}

/**
 * Payload de escrita no NAVEGADOR: environment/organization_id da sessão
 * sobrescrevem o que a tela mandou (cliente não forja escopo). Em tabela
 * pré-SQL, organization_id é removido para não gerar 400 de coluna
 * inexistente enquanto o SQL não entra.
 */
export function scopeBrowserWritePayload(
  table: string,
  data: unknown,
  environment: string,
  organizationId: string | null,
): unknown {
  const kind = tenantScopeKind(table)
  if (kind === 'global' || kind === 'membership') return data
  return mapRows(data, (row) => {
    const next: Row = { ...row }
    if (injectsEnvironment(table)) next.environment = environment
    if (kind === 'organization') {
      if (organizationId) next.organization_id = organizationId
    } else {
      delete next.organization_id
    }
    return next
  })
}

/**
 * Payload de escrita no SERVIDOR: preenche o escopo do ctx, mas payload que
 * declara environment/organization_id divergente é ERRO (não sobrescreve em
 * silêncio — divergência server-side é bug do chamador e esconderia vazamento
 * ou gravação na organização errada).
 */
export function scopeServerWritePayload(
  table: string,
  data: unknown,
  environment: string,
  organizationId: string | null,
): unknown {
  const kind = tenantScopeKind(table)
  if (kind === 'global' || kind === 'membership') return data
  return mapRows(data, (row) => {
    const next: Row = { ...row }
    if (injectsEnvironment(table)) {
      if (next.environment != null && next.environment !== environment) {
        throw new Error(
          `Escrita em "${table}" com environment "${String(next.environment)}" divergente do contexto "${environment}". Nada foi gravado.`,
        )
      }
      next.environment = environment
    }
    if (kind === 'organization') {
      if (next.organization_id != null && organizationId && next.organization_id !== organizationId) {
        throw new Error(
          `Escrita em "${table}" com organization_id divergente do contexto. Nada foi gravado.`,
        )
      }
      if (organizationId) next.organization_id = organizationId
    } else if (next.organization_id != null && organizationId && next.organization_id !== organizationId) {
      // Pré-SQL: se o chamador declarou org explicitamente, ela tem de ser a
      // do contexto; sem declaração, não injetamos (coluna pode não existir).
      throw new Error(
        `Escrita em "${table}" com organization_id divergente do contexto. Nada foi gravado.`,
      )
    }
    return next
  })
}

export interface TenantGuardOptions {
  table: string
  environment: string
  getOrganizationId: () => string | null
  /**
   * Aguarda o bootstrap da sessão. Páginas consultam antes de o
   * AuthProvider terminar de validar; sem esperar aqui, a organização
   * ainda seria null na montagem da query e o fail-closed quebraria tela
   * legítima (ou, no desenho antigo, a query saía sem filtro de org).
   */
  awaitReady?: () => Promise<void>
  /** Guarda de segredos da Fase 0 (select de clients/users sanitizado). */
  sanitizeSelect?: (table: string, columns: unknown) => unknown
  /** Guarda de segredos da Fase 0 (escrita em clients sem inssPassword). */
  stripWriteSecrets?: (table: string, data: unknown) => unknown
}

/**
 * Proxy de isolamento do navegador sobre um query builder do supabase-js.
 *
 * O filtro de organização é aplicado na EXECUÇÃO (then), não na montagem:
 * é o único ponto em que o bootstrap já terminou e a organização da sessão
 * é conhecida. Insert/upsert/update montados antes do bootstrap são
 * adiados e refeitos (replay da cadeia) já com o escopo certo; sem
 * organização após o bootstrap, o resultado é o erro fail-closed acima e
 * nenhuma requisição sai.
 */
export function createTenantGuardProxy(builder: any, options: TenantGuardOptions): any {
  const { table, environment } = options
  const kind = tenantScopeKind(table)
  const needsOrg = requiresOrganization(table)
  const state = {
    latest: builder as any,
    orgFilterPending: false,
    deferred: null as null | {
      method: 'insert' | 'upsert' | 'update'
      data: unknown
      rest: unknown[]
      chain: Array<{ prop: string; args: unknown[] }>
    },
    executed: null as null | Promise<any>,
  }

  const strip = (data: unknown) =>
    options.stripWriteSecrets ? options.stripWriteSecrets(table, data) : data

  async function execute(): Promise<any> {
    if (state.executed) return state.executed
    state.executed = (async () => {
      let organizationId = options.getOrganizationId()
      if (needsOrg && !organizationId && options.awaitReady) {
        await options.awaitReady()
        organizationId = options.getOrganizationId()
      }
      if (needsOrg && !organizationId) {
        return tenantScopeMissingResult(table)
      }

      if (state.deferred) {
        const { method, data, rest, chain } = state.deferred
        const payload = scopeBrowserWritePayload(table, strip(data), environment, organizationId)
        let current = builder[method](payload, ...rest)
        let sawSelect = false
        for (const call of chain) {
          if (call.prop === 'select') sawSelect = true
          current = current[call.prop](...call.args)
        }
        // Update precisa do filtro de escopo mesmo sem retorno (.select);
        // insert/upsert só filtram o retorno quando ele é pedido.
        if (method === 'update' || sawSelect) {
          if (injectsEnvironment(table)) current = current.eq('environment', environment)
          if (kind === 'organization' && organizationId) {
            current = current.eq('organization_id', organizationId)
          }
        }
        return await current
      }

      let current = state.latest
      if (state.orgFilterPending && kind === 'organization' && organizationId) {
        current = current.eq('organization_id', organizationId)
      }
      return await current
    })()
    return state.executed
  }

  function wrap(target: any): any {
    return new Proxy(target, {
      get: (t, prop) => {
        if (prop === 'then') {
          return (onFulfilled: any, onRejected: any) => execute().then(onFulfilled, onRejected)
        }
        const value = Reflect.get(t, prop)
        if (typeof value !== 'function') return value
        return (...args: any[]) => {
          // Cadeia de escrita adiada: registra para replay na execução.
          if (state.deferred) {
            const recorded =
              prop === 'select' && options.sanitizeSelect
                ? [options.sanitizeSelect(table, args[0]), ...args.slice(1)]
                : args
            state.deferred.chain.push({ prop: String(prop), args: recorded })
            return wrap(t)
          }

          if (prop === 'insert' || prop === 'upsert' || prop === 'update') {
            const organizationId = options.getOrganizationId()
            if (needsOrg && !organizationId) {
              state.deferred = {
                method: prop,
                data: args[0],
                rest: args.slice(1),
                chain: [],
              }
              return wrap(t)
            }
            const payload = scopeBrowserWritePayload(
              table,
              strip(args[0]),
              environment,
              organizationId,
            )
            let result = t[prop](payload, ...args.slice(1))
            if (prop === 'update') {
              if (injectsEnvironment(table)) result = result.eq('environment', environment)
              if (kind === 'organization' && organizationId) {
                result = result.eq('organization_id', organizationId)
              }
            }
            state.latest = result
            return wrap(result)
          }

          if (prop === 'select' || prop === 'delete') {
            const callArgs =
              prop === 'select' && options.sanitizeSelect
                ? [options.sanitizeSelect(table, args[0]), ...args.slice(1)]
                : args
            let result = t[prop](...callArgs)
            if (injectsEnvironment(table)) result = result.eq('environment', environment)
            // organization_id entra na execução (bootstrap pode não ter
            // terminado na montagem); ver execute().
            if (kind === 'organization') state.orgFilterPending = true
            state.latest = result
            return wrap(result)
          }

          const result = value.apply(t, args)
          if (result && typeof result === 'object' && typeof result.then === 'function') {
            state.latest = result
            return wrap(result)
          }
          return result
        }
      },
    })
  }

  return wrap(builder)
}
