import { NextResponse } from 'next/server'
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'

type Target = 'audit' | 'access' | 'sessions'

/**
 * Prévia e expurgo dos logs de auditoria e de acesso.
 *
 * - preview: exige audit.read (a leitura da trilha).
 * - purge:   exige audit.delete; a RPC revalida tudo no banco.
 * O escopo (empresa/ambiente) e a proteção da trilha vivem na RPC, não aqui.
 */
export async function POST(request: Request) {
  try {
    const admin = await requireAdminContext('audit')

    const body = await request.json().catch(() => ({}))
    const action = body?.action === 'purge' ? 'purge' : 'preview'
    const target: Target = body?.target === 'access'
      ? 'access'
      : body?.target === 'sessions'
        ? 'sessions'
        : 'audit'

    if (action === 'purge' && !(await serverCan(admin, 'audit.delete'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    const from = typeof body?.from === 'string' && body.from ? body.from : null
    const to = typeof body?.to === 'string' && body.to ? body.to : null
    const days = Number(body?.days)

    const supabase = createServiceRoleClient()
    const { data, error } = await supabase.rpc(
      action === 'purge' ? 'app_retention_purge' : 'app_retention_preview',
      {
        p_session_id: admin.sessionId,
        p_target: target,
        p_from: from,
        p_to: to,
        p_days: Number.isFinite(days) ? Math.trunc(days) : 365,
      }
    )

    if (error) {
      const denied = /negado|inválid|permiss/i.test(error.message || '')
      return NextResponse.json(
        { error: denied ? error.message : 'Não foi possível processar a retenção.' },
        { status: denied ? 403 : 500 }
      )
    }

    return NextResponse.json({ success: true, data })
  } catch (error) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized

    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: 'Servidor sem configuração de escrita.' }, { status: 500 })
    }

    return NextResponse.json({ error: 'Falha ao processar a retenção de logs.' }, { status: 500 })
  }
}
