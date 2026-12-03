import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { resolveOrganizationId } from '@/lib/organization'
import { canFromFlags } from '@/lib/permissions'
import { getPermissionsMode } from '@/lib/permissions-mode'
import type { AppEnv } from '@/lib/env'

export class AdminAuthError extends Error {
  status: number

  constructor(message: string, status = 403) {
    super(message)
    this.status = status
  }
}

export type SessionContext = {
  sessionId: string
  environment: AppEnv
  userId: number
  user: Record<string, any>
  organizationId: string | null
}

export type AdminContext = SessionContext

/**
 * Valida a sessao no servidor. Nao confia em cookies crus nem em
 * identificadores enviados no corpo. Usada por rotas que nao exigem admin.
 */
export async function requireSessionContext(): Promise<SessionContext> {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get('session_id')?.value
  const cookieEnv = cookieStore.get('app_env')?.value
  const environment: AppEnv = cookieEnv === 'test' ? 'test' : 'production'

  if (!sessionId) {
    throw new AdminAuthError('Sessão inválida.', 401)
  }

  // service_role: chamada de servidor para RPC SECURITY DEFINER. Assim a chave
  // anon nao precisa de EXECUTE em app_validate_session (endurecimento P2).
  const client = createServiceRoleClient()
  const { data, error } = await client.rpc('app_validate_session', {
    p_session_id: sessionId,
    p_environment: environment,
  })

  if (error || data?.valid !== true || !data?.user) {
    throw new AdminAuthError('Sessão inválida.', 401)
  }

  const user = data.user as Record<string, any>
  const userId = Number(user.id)

  if (!Number.isFinite(userId)) {
    throw new AdminAuthError('Sessão inválida.', 401)
  }

  // O tenant do contexto segue o mesmo mapa do JWT e do trigger do banco:
  // test usa a organizacao demo; production usa o vinculo do usuario.
  const organizationId = await resolveOrganizationId(client, environment, user)

  return { sessionId, environment, userId, user, organizationId }
}

/**
 * Responde "esta sessao pode executar esta chave CRUD?" no servidor.
 *
 * - Homologacao: usa sempre o CRUD efetivo da empresa ativa (user_can_for).
 * - Producao:
 *   - `PERMISSIONS_MODE=flags`  -> flags `canAccess*` (default seguro);
 *   - `PERMISSIONS_MODE=shadow` -> decide por flags e registra divergencia
 *                                  contra o CRUD;
 *   - `PERMISSIONS_MODE=crud`   -> decide por CRUD, fail-closed.
 *
 * Na homologacao, se `user_can_for` ainda nao existe (SQL nao aplicado ou
 * rollback), mantemos o fallback para flags. Em producao no modo `crud`,
 * funcao ausente ou erro de RPC negam acesso (fail-closed).
 */
export async function serverCan(
  ctx: SessionContext,
  slug: string,
  options: { forceCrud?: boolean } = {}
): Promise<boolean> {
  if (ctx.user?.is_superadmin === true) return true

  const forceCrud = options.forceCrud === true
  const flagAllows = () => canFromFlags(ctx.user, slug)
  const mode = getPermissionsMode()
  const isProduction = ctx.environment !== 'test'
  const shadow = !forceCrud && isProduction && mode === 'shadow'

  // Producao no modo legado: comportamento exato de antes do Lote 3.
  if (!forceCrud && isProduction && mode === 'flags') return flagAllows()

  if (!ctx.organizationId) {
    if (shadow) {
      const flags = flagAllows()
      if (flags) {
        console.warn('[permissions-shadow] sem organizacao: flags permitem, CRUD negaria', {
          user_id: ctx.userId,
          slug,
        })
      }
      return flags
    }
    return false
  }

  let data: unknown
  let error: { message?: string } | null = null

  try {
    const client = createServiceRoleClient()
    const result = await client.rpc('user_can_for', {
      p_user_id: ctx.userId,
      p_organization_id: ctx.organizationId,
      p_slug: slug,
    })
    data = result.data
    error = result.error
  } catch (err: any) {
    console.error('[server-auth] falha ao consultar user_can_for:', err?.message || err)
    if (shadow) return flagAllows()
    return false
  }

  if (error) {
    // PGRST202 / 42883 = funcao ausente no schema cache (SQL nao aplicado).
    if (/PGRST202|does not exist|could not find the function/i.test(error.message || '')) {
      console.warn('[server-auth] user_can_for ausente; fallback depende do modo.')
      if (forceCrud || (isProduction && mode === 'crud')) return false
      return flagAllows()
    }
    console.error('[server-auth] user_can_for falhou:', error.message)
    if (shadow) return flagAllows()
    return false
  }

  const crudAllows = data === true

  if (forceCrud) return crudAllows

  if (shadow) {
    const flags = flagAllows()
    if (crudAllows !== flags) {
      console.warn('[permissions-shadow] divergencia flags x CRUD', {
        user_id: ctx.userId,
        organization_id: ctx.organizationId,
        slug,
        flags,
        crud: crudAllows,
      })
    }
    return flags
  }

  return crudAllows
}

/**
 * Valida a sessao e exige exatamente a permissao administrativa pedida.
 *
 * canAccessUsers NAO e atalho para settings/audit: gerenciar usuarios nao
 * pode conceder acesso a configuracoes, logs ou backup. O unico atalho e
 * is_superadmin.
 */
export async function requireAdminContext(
  permission: 'settings' | 'audit' = 'settings'
): Promise<AdminContext> {
  const ctx = await requireSessionContext()
  const slug = permission === 'audit' ? 'audit.read' : 'settings.read'

  if (!(await serverCan(ctx, slug))) {
    throw new AdminAuthError('Acesso negado.', 403)
  }

  return ctx
}

/** Operacoes sensiveis (como restore e RBAC) exigem superadministrador. */
export async function requireSuperadminContext(): Promise<AdminContext> {
  const ctx = await requireSessionContext()

  if (ctx.user.is_superadmin !== true) {
    throw new AdminAuthError('Acesso restrito a superadministradores.', 403)
  }

  return ctx
}

export function authErrorResponse(error: unknown): NextResponse | null {
  if (error instanceof AdminAuthError) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }
  return null
}
