/**
 * Guarda das rotas /api/integrations/google/* — SOMENTE servidor.
 *
 * RBAC em duas camadas, como o Backup já faz com settings:
 * - settings.read é a porta de Configurações (administração);
 * - o slug específico decide: integrations.google.read vê status/pastas,
 *   integrations.google.connect conecta/troca/testa/desconecta/mexe em
 *   pastas. Quem pode conectar também pode ver.
 * Superadmin passa pelos dois (serverCan). Nenhuma concessão automática:
 * os slugs nascem no catálogo global sem dono e são concedidos pela tela
 * de Acessos, pessoa a pessoa.
 */
import { NextResponse } from 'next/server'
import {
  AdminAuthError,
  authErrorResponse,
  requireSessionContext,
  serverCan,
  type SessionContext,
} from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import {
  GOOGLE_CONNECT_SLUG,
  GOOGLE_READ_SLUG,
  GoogleConnectionError,
  scopeFromSessionContext,
  type GoogleTenantScope,
} from './connection'

export type GoogleRouteContext = {
  ctx: SessionContext
  scope: GoogleTenantScope
  canConnect: boolean
}

export async function requireGoogleContext(
  nivel: 'read' | 'connect'
): Promise<GoogleRouteContext> {
  const ctx = await requireSessionContext()
  const scope = scopeFromSessionContext(ctx)
  if (!(await serverCan(ctx, 'settings.read'))) {
    throw new AdminAuthError('Acesso negado.', 403)
  }
  const canConnect = await serverCan(ctx, GOOGLE_CONNECT_SLUG)
  if (nivel === 'connect' && !canConnect) {
    throw new AdminAuthError('Acesso negado.', 403)
  }
  if (
    nivel === 'read' &&
    !canConnect &&
    !(await serverCan(ctx, GOOGLE_READ_SLUG))
  ) {
    throw new AdminAuthError('Acesso negado.', 403)
  }
  return { ctx, scope, canConnect }
}

/** Erro legível e sem vazamento: código estável + mensagem de usuário. */
export function googleRouteError(error: unknown): NextResponse {
  const unauthorized = authErrorResponse(error)
  if (unauthorized) return unauthorized
  if (error instanceof GoogleConnectionError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status, headers: { 'Cache-Control': 'no-store' } }
    )
  }
  if ((error as any)?.name === 'ServiceRoleConfigError') {
    return NextResponse.json(
      { error: 'Servidor sem configuração de service role.', code: 'config_service_role' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    )
  }
  return NextResponse.json(
    { error: 'Falha na integração Google deste escritório.', code: 'unknown' },
    { status: 500, headers: { 'Cache-Control': 'no-store' } }
  )
}

/**
 * Histórico da conexão: só administrador do escritório (vínculo ativo
 * role_key='admin' na organização da sessão) ou superadmin — o mesmo
 * critério que a tela usa para mostrar o cartão de histórico.
 */
export async function isGoogleHistoryAdmin(
  ctx: SessionContext,
  scope: GoogleTenantScope
): Promise<boolean> {
  if (ctx.user?.is_superadmin === true) return true
  try {
    const service = createServiceRoleClient()
    const { data } = await service
      .from('user_organizations')
      .select('role_key')
      .eq('user_id', ctx.userId)
      .eq('organization_id', scope.organizationId)
      .eq('is_active', true)
      .maybeSingle()
    return data?.role_key === 'admin'
  } catch {
    return false
  }
}
