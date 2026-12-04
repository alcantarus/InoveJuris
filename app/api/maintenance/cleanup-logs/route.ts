import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase-service'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  try {
    const cronSecret = process.env.CRON_SECRET
    if (!cronSecret) {
      return NextResponse.json({ error: 'CRON_SECRET não configurado no servidor. Endpoint bloqueado por segurança.' }, { status: 503 })
    }
    const auth = request.headers.get('authorization') || ''
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const supabase = createServiceRoleClient()
    const { error } = await supabase.rpc('cleanup_old_logs')
    if (error) throw error

    return NextResponse.json({ ok: true, ran_at: new Date().toISOString() })
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || 'cleanup_failed' }, { status: 500 })
  }
}
