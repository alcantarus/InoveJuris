import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { authorizeCron } from '@/lib/cron-auth'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  try {
    const unauthorized = authorizeCron(request)
    if (unauthorized) return unauthorized

    const supabase = createServiceRoleClient()
    const { data, error } = await supabase.rpc('cleanup_old_logs_with_evidence')
    if (error) {
      // fallback para função legada
      const legacy = await supabase.rpc('cleanup_old_logs')
      if (legacy.error) throw legacy.error
      return NextResponse.json({ ok: true, ran_at: new Date().toISOString(), mode: 'legacy' })
    }

    return NextResponse.json({ ok: true, mode: 'evidence', result: data })
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || 'cleanup_failed' }, { status: 500 })
  }
}
