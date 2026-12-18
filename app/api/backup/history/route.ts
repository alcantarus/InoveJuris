import { NextResponse } from 'next/server'
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import {
  mergeBackupHistory,
  type BackupHistoryItem as HistoryItem,
} from '@/lib/backup-history'

export const dynamic = 'force-dynamic'

function parseValue(value: unknown): any {
  if (!value) return null
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return null
    }
  }
  return value
}

function catalogItems(value: unknown): HistoryItem[] {
  const parsed = parseValue(value)
  if (Array.isArray(parsed)) return parsed as HistoryItem[]
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
    return parsed.items as HistoryItem[]
  }
  return []
}

async function readCatalog(
  supabase: ReturnType<typeof createServiceRoleClient>,
  environment: string,
  organizationId: string | null
): Promise<HistoryItem[]> {
  let query = supabase
    .from('system_settings')
    .select('value, updated_at')
    .eq('key', 'backup_catalog')
    .eq('environment', environment)
  query = organizationId
    ? query.eq('organization_id', organizationId)
    : query.is('organization_id', null)

  const { data, error } = await query
    .order('updated_at', { ascending: false })
    .limit(1)
  if (error) return []
  return catalogItems(data?.[0]?.value)
}

export async function GET() {
  try {
    const admin = await requireAdminContext('settings')
    if (!(await serverCan(admin, 'backup.create')) && !(await serverCan(admin, 'backup.restore'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }
    const supabase = createServiceRoleClient()

    // Catalogo rico gravado pelo agente (sem depender de colunas novas em
    // backup_logs). Se ainda nao existir, cai para o historico tradicional.
    const catalog = await readCatalog(
      supabase,
      admin.environment,
      admin.organizationId
    )

    let query = supabase
      .from('backup_logs')
      .select('*')
      .eq('environment', admin.environment)
      .order('created_at', { ascending: false })
      .limit(100)
    query = admin.organizationId
      ? query.eq('organization_id', admin.organizationId)
      : query.is('organization_id', null)

    const { data, error } = await query
    if (error && catalog.length === 0) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    // Nunca repetir sem environment/organization_id: isso misturaria
    // registros de outro escritório/ambiente no catálogo. Se backup_logs
    // estiver indisponível, o catálogo já lido no escopo exato continua útil.
    const logs = !error && Array.isArray(data) ? (data as HistoryItem[]) : []
    const merged = mergeBackupHistory(catalog, logs)

    return NextResponse.json(
      { items: merged },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: 'Servidor sem configuracao de service role.' }, { status: 503 })
    }
    return NextResponse.json({ error: error.message || 'Erro ao listar histórico' }, { status: 500 })
  }
}
