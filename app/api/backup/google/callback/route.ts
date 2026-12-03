import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createServiceRoleClient } from '@/lib/supabase-service'

export async function GET(request: Request) {
  const origin = new URL(request.url).origin
  try {
    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const state = searchParams.get('state')
    const err = searchParams.get('error')
    if (err) return NextResponse.redirect(`${origin}/configuracoes?tab=data&backup_oauth=error&msg=${encodeURIComponent(err)}`)
    if (!code || !state) return NextResponse.redirect(`${origin}/configuracoes?tab=data&backup_oauth=error&msg=missing_params`)

    const cookieStore = await cookies()
    const expectedState = cookieStore.get('oauth_backup_state')?.value
    const ctxRaw = cookieStore.get('oauth_backup_ctx')?.value
    if (!expectedState || state !== expectedState || !ctxRaw) {
      return NextResponse.redirect(`${origin}/configuracoes?tab=data&backup_oauth=error&msg=invalid_state`)
    }
    const ctx = JSON.parse(ctxRaw)
    cookieStore.delete('oauth_backup_state')
    cookieStore.delete('oauth_backup_ctx')

    const clientId = process.env.GOOGLE_CLIENT_ID
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET
    const redirectUri = process.env.GOOGLE_BACKUP_REDIRECT_URI || `${origin}/api/backup/google/callback`
    if (!clientId || !clientSecret) return NextResponse.redirect(`${origin}/configuracoes?tab=data&backup_oauth=error&msg=missing_server_config`)

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    })
    const tokenData = await tokenRes.json()
    if (!tokenRes.ok) return NextResponse.redirect(`${origin}/configuracoes?tab=data&backup_oauth=error&msg=${encodeURIComponent(tokenData.error_description || tokenData.error || 'token_error')}`)

    let email = ''
    try {
      const ui = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${tokenData.access_token}` } })
      const uj = await ui.json()
      email = uj.email || ''
    } catch { /* ignore */ }

    const supabase = createServiceRoleClient()
    const env = ctx.environment || 'production'
    const orgId = ctx.organizationId || null

    await supabase.from('system_settings').upsert({
      key: 'backup_google_drive',
      value: { refresh_token: tokenData.refresh_token, access_token: tokenData.access_token, expiry_date: Date.now() + (tokenData.expires_in || 3600) * 1000, email, connected_at: new Date().toISOString() },
      environment: env,
      organization_id: orgId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'key,environment,organization_id' })

    // update backup_config flags
    const { data: existing } = await supabase.from('system_settings').select('value').eq('key', 'backup_config').eq('environment', env).maybeSingle()
    const prev = (existing?.value && typeof existing.value === 'object') ? existing.value : {}
    await supabase.from('system_settings').upsert({
      key: 'backup_config',
      value: { ...prev, googleDriveConnected: true, googleDriveEmail: email, destinations: Array.from(new Set([...(prev.destinations || ['local']), 'google_drive'])) },
      environment: env,
      organization_id: orgId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'key,environment,organization_id' })

    return NextResponse.redirect(`${origin}/configuracoes?tab=data&backup_oauth=success&email=${encodeURIComponent(email)}`)
  } catch (e: any) {
    return NextResponse.redirect(`${origin}/configuracoes?tab=data&backup_oauth=error&msg=${encodeURIComponent(e.message || 'callback_error')}`)
  }
}
