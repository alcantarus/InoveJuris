import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { getSupabaseServer } from '@/lib/supabase-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Diagnóstico de integridade do banco (somente leitura).
 * Etapas: tables · policies · functions · orphans · links · size.
 * Exige settings.read no servidor.
 */
export async function POST(request: Request) {
  try {
    const context = await requireSessionContext()
    if (!(await serverCan(context, 'settings.read'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 })
    }

    const body = await request.json().catch(() => ({}))
    const stage = typeof body.stage === 'string' ? body.stage : null

    const supabase = await getSupabaseServer(context)
    const { data, error } = await supabase.rpc('app_integrity_report', { p_stage: stage })

    if (error) {
      console.error('[db/integrity]', error.message)
      return NextResponse.json(
        { success: false, error: 'Não foi possível executar a verificação.' },
        { status: 500 }
      )
    }

    return NextResponse.json(data)
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[db/integrity]', error)
    return NextResponse.json(
      { success: false, error: 'Falha ao executar a verificação.' },
      { status: 500 }
    )
  }
}
