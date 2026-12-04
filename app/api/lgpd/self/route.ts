import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext } from '@/lib/server-auth'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import { logAccessAudit } from '@/lib/access-audit'
import { getClientIp, rateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'

type Action = 'export' | 'access_report' | 'register_consent' | 'delete_my_data'

export async function POST(request: Request) {
  try {
    const rl = rateLimit(`lgpd-self:${getClientIp(request)}`, 20, 10 * 60 * 1000)
    if (!rl.ok) return NextResponse.json({ success: false, error: 'Muitas tentativas. Aguarde alguns minutos.' }, { status: 429 })
    const ctx = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = body?.action as Action

    const supabase = createServiceRoleClient()

    if (action === 'export') {
      const { data, error } = await supabase.rpc('app_export_my_data', { p_session_id: ctx.sessionId })
      if (error) throw error
      await logAccessAudit({ action: 'LGPD_EXPORT_SELF', resource: 'lgpd', actorId: ctx.userId, environment: ctx.environment, organizationId: ctx.organizationId || null, ok: Boolean(data?.success !== false), meta: { scope: 'self' } })
      return NextResponse.json(data)
    }

    if (action === 'access_report') {
      const { data, error } = await supabase.rpc('app_my_access_report', { p_session_id: ctx.sessionId })
      if (error) throw error
      await logAccessAudit({ action: 'LGPD_ACCESS_REPORT_SELF', resource: 'lgpd', actorId: ctx.userId, environment: ctx.environment, organizationId: ctx.organizationId || null, ok: Boolean(data?.success !== false), meta: { scope: 'self' } })
      return NextResponse.json(data)
    }

    if (action === 'register_consent') {
      const purpose = String(body?.purpose || '').trim()
      const version = String(body?.version || '').trim()
      if (!purpose || !version) return NextResponse.json({ success: false, error: 'purpose e version sÃ£o obrigatÃ³rios.' }, { status: 400 })
      const { data, error } = await supabase.rpc('app_lgpd_register_consent', { p_session_id: ctx.sessionId, p_purpose: purpose, p_version: version })
      if (error) throw error
      await logAccessAudit({ action: 'LGPD_CONSENT_REGISTER', resource: 'lgpd_consents', actorId: ctx.userId, environment: ctx.environment, organizationId: ctx.organizationId || null, ok: Boolean(data?.success !== false), meta: { purpose, version } })
      return NextResponse.json(data)
    }

    if (action === 'delete_my_data') {
      const confirm = String(body?.confirm || '').trim()
      if (confirm !== 'ANONIMIZAR MINHA CONTA') {
        return NextResponse.json({ success: false, error: 'ConfirmaÃ§Ã£o invÃ¡lida.' }, { status: 400 })
      }
      const reason = String(body?.reason || 'LGPD').trim() || 'LGPD'
      const { data, error } = await supabase.rpc('app_delete_my_data', { p_session_id: ctx.sessionId, p_reason: reason })
      if (error) throw error
      await logAccessAudit({ action: 'LGPD_DELETE_SELF', resource: 'lgpd', actorId: ctx.userId, environment: ctx.environment, organizationId: ctx.organizationId || null, ok: Boolean(data?.success !== false), meta: { scope: 'self' } })
      return NextResponse.json(data)
    }

    return NextResponse.json({ success: false, error: 'AÃ§Ã£o invÃ¡lida.' }, { status: 400 })
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ success: false, error: 'Servidor sem configuraÃ§Ã£o de service role.' }, { status: 503 })
    }
    const message = String(error?.message || '')
    if (message.includes('app_export_my_data') || message.includes('app_my_access_report') || message.includes('app_delete_my_data') || message.includes('app_lgpd_register_consent')) {
      return NextResponse.json({ success: false, error: 'FunÃ§Ãµes LGPD ainda nÃ£o aplicadas no banco. Aplique a migration/SQL de DSAR.' }, { status: 501 })
    }
    return NextResponse.json({ success: false, error: 'Falha ao processar solicitaÃ§Ã£o LGPD.' }, { status: 500 })
  }
}

