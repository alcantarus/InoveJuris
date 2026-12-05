import { NextResponse } from 'next/server'
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'

export const dynamic = 'force-dynamic'

type HistoryItem = {
  id?: string | number
  file_name?: string | null
  status?: string | null
  message?: string | null
  created_at?: string | null
  environment?: string | null
  organization_id?: string | null
  size_bytes?: number | null
  sha256?: string | null
  integrity_verified?: boolean | null
  destinations?: string[] | null
  type?: string | null
  mode?: string | null
  drive_link?: string | null
  storage_files?: number | null
  storage_bytes?: number | null
}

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
      .order('created_at', { ascending: false })
      .limit(100)

    if (admin.environment) query = query.eq('environment', admin.environment)
    if (admin.organizationId) query = query.eq('organization_id', admin.organizationId)

    const { data, error } = await query
    let logs: HistoryItem[] = []
    if (!error && Array.isArray(data)) {
      logs = data as HistoryItem[]
    } else {
      // fallback sem filtros se colunas nao existem
      const retry = await supabase
        .from('backup_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100)
      if (retry.error) {
        return NextResponse.json({ error: retry.error.message }, { status: 500 })
      }
      logs = (retry.data || []) as HistoryItem[]
    }

    // Catalogo primeiro; completa com logs antigos que ainda nao estao nele.
    // O agente grava o mesmo backup no catalogo (rico) e em backup_logs
    // (minimo, sem tamanho/SHA/destinos). Os timestamps dos dois registros
    // nao sao identicos, entao a dedup por file_name+created_at exato nao
    // reconhecia a duplicata e a UI mostrava uma linha "fantasma" com "-".
    // Consideramos o mesmo backup quando o file_name e igual e os horarios
    // estao proximos (mesmo backup, gravado em sequencia pelo agente).
    const isSameBackup = (a: HistoryItem, b: HistoryItem) => {
      if (!a.file_name || !b.file_name || a.file_name !== b.file_name) return false
      const ta = a.created_at ? Date.parse(a.created_at) : NaN
      const tb = b.created_at ? Date.parse(b.created_at) : NaN
      if (!Number.isFinite(ta) || !Number.isFinite(tb)) return true
      return Math.abs(ta - tb) <= 5 * 60 * 1000
    }
    const accepted: HistoryItem[] = []
    for (const item of [...catalog, ...logs]) {
      if (accepted.some((existing) => isSameBackup(existing, item))) continue
      accepted.push(item)
    }
    const merged = accepted.sort((a, b) => {
      const ta = a.created_at ? Date.parse(a.created_at) : 0
      const tb = b.created_at ? Date.parse(b.created_at) : 0
      return tb - ta
    })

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
