import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth'
import { logAccessAudit } from '@/lib/access-audit'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { backupRoute } from '@/lib/google/routine-switch'

type BackupOauthCtx = {
  organizationId?: string | null
  environment?: 'production' | 'test'
  userId?: string
}

export async function GET(request: Request) {
  const origin = new URL(request.url).origin
  const redirect = (status: 'success' | 'error', extra: Record<string, string> = {}) => {
    const params = new URLSearchParams({ tab: 'data', backup_oauth: status, ...extra })
    return NextResponse.redirect(`${origin}/configuracoes?${params.toString()}`)
  }
  const rl = rateLimit(`backup-google-callback:${getClientIp(request)}`, 30, 10 * 60 * 1000)
  if (!rl.ok) return redirect('error', { msg: 'rate_limited' })

  try {
    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const state = searchParams.get('state')
    const err = searchParams.get('error')
    if (err) return redirect('error', { msg: err })
    if (!code || !state) return redirect('error', { msg: 'missing_params' })

    // Revalida sessão admin (não confia apenas no cookie de state).
    const admin = await requireAdminContext('settings')
    if (!(await serverCan(admin, 'settings.update'))) {
      return redirect('error', { msg: 'forbidden' })
    }

    const cookieStore = await cookies()
    const expectedState = cookieStore.get('oauth_backup_state')?.value
    const ctxRaw = cookieStore.get('oauth_backup_ctx')?.value
    if (!expectedState || !ctxRaw || state !== expectedState) {
      return redirect('error', { msg: 'invalid_state' })
    }

    let ctx: BackupOauthCtx = {}
    try { ctx = JSON.parse(ctxRaw) } catch { return redirect('error', { msg: 'invalid_context' }) }

    // Vincula o callback ao contexto autenticado que iniciou o OAuth.
    const environment = ctx.environment === 'test' ? 'test' : 'production'
    const organizationId = typeof ctx.organizationId === 'string' ? ctx.organizationId : null
    if (admin.environment !== environment) return redirect('error', { msg: 'session_environment_changed' })
    if ((admin.organizationId || null) !== (organizationId || null)) return redirect('error', { msg: 'session_org_changed' })
    if (ctx.userId && String(ctx.userId) !== String(admin.userId)) return redirect('error', { msg: 'session_user_changed' })

    cookieStore.delete('oauth_backup_state')
    cookieStore.delete('oauth_backup_ctx')

    // Se a chave virou tenant/bloqueado durante o fluxo, não gravar token
    // legado em claro: a conexão válida é a de Integrações Google.
    if (
      organizationId &&
      backupRoute({ environment, organizationId }) !== 'legado'
    ) {
      return redirect('error', { msg: 'backup_tenant_route' })
    }

    const clientId = process.env.GOOGLE_CLIENT_ID
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET
    const redirectUri = process.env.GOOGLE_BACKUP_REDIRECT_URI || `${origin}/api/backup/google/callback`
    if (!clientId || !clientSecret) return redirect('error', { msg: 'missing_server_config' })

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    })
    const tokenData = await tokenRes.json().catch(() => ({} as any))
    if (!tokenRes.ok) {
      return redirect('error', { msg: tokenData.error_description || tokenData.error || 'token_error' })
    }

    let email = ''
    try {
      const ui = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${tokenData.access_token}` } })
      const uj = await ui.json().catch(() => ({} as any))
      email = typeof uj?.email === 'string' ? uj.email : ''
    } catch { /* ignore */ }

    const supabase = createServiceRoleClient()

    // Preserva refresh_token anterior quando o Google não reenviar (reconexões).
    const { data: existingTokenRow } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'backup_google_drive')
      .eq('environment', environment)
      .eq('organization_id', organizationId)
      .maybeSingle()
    const previous = (existingTokenRow?.value && typeof existingTokenRow.value === 'object') ? existingTokenRow.value as Record<string, any> : {}
    const refreshToken = tokenData.refresh_token || previous.refresh_token
    if (!refreshToken) return redirect('error', { msg: 'missing_refresh_token' })

    await supabase.from('system_settings').upsert({
      key: 'backup_google_drive',
      value: {
        refresh_token: refreshToken,
        access_token: tokenData.access_token || previous.access_token || '',
        expiry_date: Date.now() + ((Number(tokenData.expires_in) || 3600) * 1000),
        email: email || previous.email || '',
        connected_at: previous.connected_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      environment,
      organization_id: organizationId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'key,environment,organization_id' })

    // update backup_config flags
    const { data: existingCfg } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'backup_config')
      .eq('environment', environment)
      .eq('organization_id', organizationId)
      .maybeSingle()
    const prev = (existingCfg?.value && typeof existingCfg.value === 'object') ? existingCfg.value as Record<string, any> : {}
    await supabase.from('system_settings').upsert({
      key: 'backup_config',
      value: {
        ...prev,
        googleDriveConnected: true,
        googleDriveEmail: email || prev.googleDriveEmail || '',
        destinations: Array.from(new Set([...(Array.isArray(prev.destinations) ? prev.destinations : ['local']), 'google_drive'])),
      },
      environment,
      organization_id: organizationId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'key,environment,organization_id' })

    await logAccessAudit({
      action: 'BACKUP_GOOGLE_CONNECT',
      resource: 'backup_google_drive',
      actorId: admin.userId,
      environment,
      organizationId,
      ok: true,
      meta: { hasEmail: Boolean(email) },
    })

    return redirect('success', email ? { email } : {})
  } catch (e: any) {
    const unauthorized = authErrorResponse(e)
    if (unauthorized) return redirect('error', { msg: 'invalid_session' })
    if (e instanceof ServiceRoleConfigError) return redirect('error', { msg: 'missing_service_role' })
    return redirect('error', { msg: e?.message || 'callback_error' })
  }
}




