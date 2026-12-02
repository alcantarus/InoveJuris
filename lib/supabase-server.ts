import { createClient } from '@supabase/supabase-js'
import { defaultUrlProd } from './supabase'
import { getServiceRoleKey } from './supabase-service'
import { cookies } from 'next/headers'
import { AppEnv } from './env'

export type SupabaseServerContext = {
  environment?: string
  organizationId?: string | null
}

const GLOBAL_TABLES = new Set([
  'users',
  'user_sessions',
  'geo_cache',
  'organizations',
  'permissions',
  'client_onboarding_tokens',
])

// Tabelas sem organization_id (ou com tratamento especial). Evita erro de coluna inexistente
// ao injetar org automaticamente. Manter pequena e documentada; preferir adicionar coluna org.
const NO_ORG_INJECTION_TABLES = new Set<string>([
  // adicionar apenas exceções comprovadas
])

export const getSupabaseServer = async (ctx?: SupabaseServerContext) => {
  const cookieStore = await cookies()
  const cookieEnv = (cookieStore.get('app_env')?.value as AppEnv) || 'production'
  const currentEnv = (ctx?.environment as AppEnv) || cookieEnv
  const currentOrgId = typeof ctx?.organizationId === 'string' && ctx.organizationId ? ctx.organizationId : null

  const client = createClient(defaultUrlProd, getServiceRoleKey())

  // Proxy que intercepta queries para isolamento lógico.
  // A5: quando organizationId é fornecido, injeta filtro/injeção de org em tabelas tenant-scoped.
  return new Proxy({} as any, {
    get: (_target, prop) => {
      if (prop === 'from') {
        return (table: string) => {
          const queryBuilder = client.from(table)

          if (GLOBAL_TABLES.has(table)) {
            return queryBuilder
          }

          const injectOrg = currentOrgId && !NO_ORG_INJECTION_TABLES.has(table)

          return new Proxy(queryBuilder, {
            get: (qbTarget: any, qbProp) => {
              if (qbProp === 'select') {
                return (...args: any[]) => {
                  let q = qbTarget.select(...args).eq('environment', currentEnv)
                  if (injectOrg) q = q.eq('organization_id', currentOrgId)
                  return q
                }
              }
              if (qbProp === 'update') {
                return (...args: any[]) => {
                  let q = qbTarget.update(...args).eq('environment', currentEnv)
                  if (injectOrg) q = q.eq('organization_id', currentOrgId)
                  return q
                }
              }
              if (qbProp === 'delete') {
                return (...args: any[]) => {
                  let q = qbTarget.delete(...args).eq('environment', currentEnv)
                  if (injectOrg) q = q.eq('organization_id', currentOrgId)
                  return q
                }
              }
              if (qbProp === 'insert') {
                return (data: any, ...args: any[]) => {
                  let newData = data
                  if (Array.isArray(data)) {
                    newData = data.map((item) => ({
                      ...item,
                      environment: item?.environment ?? currentEnv,
                      ...(injectOrg && item?.organization_id == null ? { organization_id: currentOrgId } : {}),
                    }))
                  } else {
                    newData = {
                      ...data,
                      environment: data?.environment ?? currentEnv,
                      ...(injectOrg && data?.organization_id == null ? { organization_id: currentOrgId } : {}),
                    }
                  }
                  return qbTarget.insert(newData, ...args)
                }
              }
              if (qbProp === 'upsert') {
                return (data: any, ...args: any[]) => {
                  let newData = data
                  if (Array.isArray(data)) {
                    newData = data.map((item) => ({
                      ...item,
                      environment: item?.environment ?? currentEnv,
                      ...(injectOrg && item?.organization_id == null ? { organization_id: currentOrgId } : {}),
                    }))
                  } else {
                    newData = {
                      ...data,
                      environment: data?.environment ?? currentEnv,
                      ...(injectOrg && data?.organization_id == null ? { organization_id: currentOrgId } : {}),
                    }
                  }
                  return qbTarget.upsert(newData, ...args)
                }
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
