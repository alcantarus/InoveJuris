import { createClient } from '@supabase/supabase-js'
import { defaultUrlProd } from './supabase'
import { getServiceRoleKey } from './supabase-service'
import { AppEnv } from './env'
import {
  injectsEnvironment,
  injectsOrganization,
  requiresOrganization,
  scopeServerWritePayload,
  tenantScopeMissingMessage,
} from './tenant-scope'

export type SupabaseServerContext = {
  /**
   * Ambiente da operação, sempre explícito. Não é inferido de cookie:
   * um chamador que esqueça o contexto falha em vez de consultar o
   * ambiente errado silenciosamente.
   */
  environment: AppEnv
  /**
   * Tenant ativo. `null`/omitido só é aceito para operações globais
   * explícitas (ex.: `users`, `organizations`, `user_sessions`, catálogo,
   * membership). Tabela tenant-scoped sem organizationId lança erro
   * (fail-closed): service_role bypassa RLS, então consultar sem org aqui
   * era leitura/escrita cross-org sem rede de proteção.
   */
  organizationId?: string | null
}

// Fase 1 — Frente B: mesma classificação e semântica do Proxy do navegador
// (lib/tenant-scope.ts). Antes este Proxy tinha outra lista de globais
// (injetava environment onde pode não existir coluna), injetava
// organization_id em toda tabela não-global (inclusive sem a coluna, ex.
// audit_logs → 400 potencial) e respeitava environment/organization_id do
// chamador no insert/upsert enquanto o cliente sobrescrevia.
export const getSupabaseServer = async (ctx: SupabaseServerContext) => {
  // O parâmetro é obrigatório no tipo; a checagem em runtime protege
  // chamadores JS/legados que consigam contornar o TypeScript.
  if (!ctx || (ctx.environment !== 'production' && ctx.environment !== 'test')) {
    throw new Error(
      'getSupabaseServer: ctx.environment é obrigatório e deve ser "production" ou "test".'
    )
  }

  const currentEnv: AppEnv = ctx.environment
  const currentOrgId = typeof ctx.organizationId === 'string' && ctx.organizationId ? ctx.organizationId : null

  const client = createClient(defaultUrlProd, getServiceRoleKey())

  return new Proxy({} as any, {
    get: (_target, prop) => {
      if (prop === 'from') {
        return (table: string) => {
          if (requiresOrganization(table) && !currentOrgId) {
            throw new Error(
              `getSupabaseServer: ${tenantScopeMissingMessage(table)} ` +
                'Informe ctx.organizationId ou restrinja a operação a tabelas globais.'
            )
          }

          const queryBuilder = client.from(table)
          const withScopeFilters = (q: any) => {
            let scoped = q
            if (injectsEnvironment(table)) scoped = scoped.eq('environment', currentEnv)
            if (injectsOrganization(table) && currentOrgId) {
              scoped = scoped.eq('organization_id', currentOrgId)
            }
            return scoped
          }

          return new Proxy(queryBuilder, {
            get: (qbTarget: any, qbProp) => {
              if (qbProp === 'select') {
                return (...args: any[]) => withScopeFilters(qbTarget.select(...args))
              }
              if (qbProp === 'update') {
                return (data: any, ...args: any[]) =>
                  withScopeFilters(
                    qbTarget.update(
                      scopeServerWritePayload(table, data, currentEnv, currentOrgId),
                      ...args
                    )
                  )
              }
              if (qbProp === 'delete') {
                return (...args: any[]) => withScopeFilters(qbTarget.delete(...args))
              }
              if (qbProp === 'insert') {
                return (data: any, ...args: any[]) =>
                  qbTarget.insert(
                    scopeServerWritePayload(table, data, currentEnv, currentOrgId),
                    ...args
                  )
              }
              if (qbProp === 'upsert') {
                return (data: any, ...args: any[]) =>
                  qbTarget.upsert(
                    scopeServerWritePayload(table, data, currentEnv, currentOrgId),
                    ...args
                  )
              }

              const value = Reflect.get(qbTarget, qbProp)
              if (typeof value === 'function') {
                return value.bind(qbTarget)
              }
              return value
            },
          })
        }
      }

      if (prop === 'rpc') {
        return client.rpc.bind(client)
      }

      const value = Reflect.get(client, prop)
      if (typeof value === 'function') {
        return value.bind(client)
      }
      return value
    },
  })
}
