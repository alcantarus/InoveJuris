import { NextResponse } from 'next/server'
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const admin = await requireAdminContext('settings')
    if (!(await serverCan(admin, 'backup.create')) && !(await serverCan(admin, 'backup.restore'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }
    const supabase = createServiceRoleClient()
    let query = supabase
      .from('backup_logs')
      .select('id, status, file_name, message, created_at, environment, organization_id')
      .order('created_at', { ascending: false })
      .limit(50)

    if (admin.environment) query = query.eq('environment', admin.environment)
    if (admin.organizationId) query = query.eq('organization_id', admin.organizationId)

    const { data, error } = await query
    if (error) {
      // fallback sem filtros se colunas não existem
      const retry = await supabase.from('backup_logs').select('*').order('created_at', { ascending: false }).limit(50)
      if (retry.error) return NextResponse.json({ error: retry.error.message }, { status: 500 })
      return NextResponse.json({ items: retry.data || [] })
    }
    return NextResponse.json({ items: data || [] })
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: 'Servidor sem configuracao de service role.' }, { status: 503 })
    }
    return NextResponse.json({ error: error.message || 'Erro ao listar histórico' }, { status: 500 })
  }
}
