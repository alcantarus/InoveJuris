import { NextResponse } from 'next/server'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import { requireSessionContext, serverCan } from '@/lib/server-auth'
import { buildProcessTimeline } from '@/lib/process-timeline'

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function isMissingOrganizationIdColumn(error: any): boolean {
  const message = String(error?.message || error || '')
  return /organization_id/i.test(message) && (/42703/.test(message) || /column .*organization_id.* does not exist/i.test(message) || /Could not find the 'organization_id' column/i.test(message))
}

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireSessionContext()
    if (!(await serverCan(ctx, 'processes.read'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }
    const { id } = await context.params
    const processId = Number(id)

    if (!Number.isInteger(processId) || processId <= 0) {
      return NextResponse.json({ error: 'ID de processo inválido.' }, { status: 400 })
    }

    const client = createServiceRoleClient()

    // 9.5: service_role bypassa RLS; valida ownership do tenant.
    let processQuery = client
      .from('processes')
      .select('id, number, history, last_update, organization_id')
      .eq('id', processId)
      .eq('environment', ctx.environment)
    if (ctx.organizationId) processQuery = processQuery.eq('organization_id', ctx.organizationId)
    let { data: processRow, error: processError } = await processQuery.maybeSingle()
    if (processError && ctx.organizationId && isMissingOrganizationIdColumn(processError)) {
      const retry = await client
        .from('processes')
        .select('id, number, history, last_update')
        .eq('id', processId)
        .eq('environment', ctx.environment)
        .maybeSingle()
      processRow = retry.data as any
      processError = retry.error as any
    }

    if (processError) throw processError
    if (!processRow) {
      return NextResponse.json({ error: 'Processo não encontrado neste ambiente.' }, { status: 404 })
    }
    if (ctx.organizationId && processRow.organization_id && processRow.organization_id !== ctx.organizationId) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    const digits = String(processRow.number || '').replace(/\D/g, '')

    const buildPublicationsQuery = (withOrg: boolean) => {
      let q = client
        .from('publications')
        .select('id, external_id, process_id, process_number, court, unit, publication_date, communication_number, chamber, content, link, document_type, communication_type, suggested_days, deadline_id, status, created_at')
        .eq('environment', ctx.environment)
      if (withOrg && ctx.organizationId) q = q.eq('organization_id', ctx.organizationId)
      if (digits.length === 20) q = q.or(`process_id.eq.${processId},process_number.eq.${digits}`)
      else q = q.eq('process_id', processId)
      return q.order('publication_date', { ascending: false }).limit(300)
    }
    let { data: publications, error: publicationsError } = await buildPublicationsQuery(true)
    if (publicationsError && ctx.organizationId && isMissingOrganizationIdColumn(publicationsError)) {
      const retry = await buildPublicationsQuery(false)
      publications = retry.data as any
      publicationsError = retry.error as any
    }

    if (publicationsError) throw publicationsError

    let deadlinesQuery = client
      .from('process_deadlines')
      .select('id, process_id, deadline_date, description, status')
      .eq('environment', ctx.environment)
      .eq('process_id', processId)
    if (ctx.organizationId) deadlinesQuery = deadlinesQuery.eq('organization_id', ctx.organizationId)
    let { data: deadlines, error: deadlinesError } = await deadlinesQuery
      .order('deadline_date', { ascending: true })
    if (deadlinesError && ctx.organizationId && isMissingOrganizationIdColumn(deadlinesError)) {
      const retry = await client
        .from('process_deadlines')
        .select('id, process_id, deadline_date, description, status')
        .eq('environment', ctx.environment)
        .eq('process_id', processId)
        .order('deadline_date', { ascending: true })
      deadlines = retry.data as any
      deadlinesError = retry.error as any
    }

    if (deadlinesError) throw deadlinesError

    let syncLogQuery = client
      .from('process_sync_log')
      .select('sync_status, last_sync, error_message')
      .eq('process_id', processId)
      .eq('environment', ctx.environment)
    if (ctx.organizationId) syncLogQuery = syncLogQuery.eq('organization_id', ctx.organizationId)
    let { data: syncLog, error: syncLogError } = await syncLogQuery.maybeSingle()
    if (syncLogError && ctx.organizationId && isMissingOrganizationIdColumn(syncLogError)) {
      const retry = await client
        .from('process_sync_log')
        .select('sync_status, last_sync, error_message')
        .eq('process_id', processId)
        .eq('environment', ctx.environment)
        .maybeSingle()
      syncLog = retry.data as any
      syncLogError = retry.error as any
    }

    if (syncLogError) throw syncLogError

    const lastSyncTime = syncLog?.last_sync ? Date.parse(String(syncLog.last_sync)) : 0
    const stale = !lastSyncTime || Date.now() - lastSyncTime > 30 * 60 * 1000
    const degraded = !syncLog || syncLog.sync_status !== 'Sincronizado'

    const timeline = buildProcessTimeline({
      processId,
      processNumber: String(processRow.number || ''),
      history: processRow.history,
      publications: publications || [],
      deadlines: deadlines || [],
      degraded,
      stale,
      sync: syncLog
        ? {
            status: syncLog.sync_status ? String(syncLog.sync_status) : null,
            lastSync: syncLog.last_sync ? String(syncLog.last_sync) : null,
            error: syncLog.error_message ? String(syncLog.error_message) : null,
          }
        : null,
    })

    return NextResponse.json(timeline)
  } catch (error) {
    console.error('[processes/timeline]', errorMessage(error))
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: 'Servidor sem configuração de acesso aos dados.' }, { status: 503 })
    }
    return NextResponse.json(
      { error: 'Não foi possível montar a timeline do processo.' },
      { status: 500 }
    )
  }
}
