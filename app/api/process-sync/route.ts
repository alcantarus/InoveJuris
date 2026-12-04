import { NextResponse } from 'next/server'
import { fetchDatajud } from '@/lib/datajud'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { getClientIp, rateLimit } from '@/lib/rate-limit'

type SupabaseClient = any

interface SyncRow {
  process_id: number
  process_number: string
  sync_status: string
  last_sync: string
  error_message: string | null
  environment?: string
  organization_id?: string | null
}

function isMissingEnvironment(error: any): boolean {
  const message = String(error?.message || error || '')
  return message.includes('42703') || message.includes('process_sync_log.environment')
}

function isMissingOrganizationIdColumn(error: any): boolean {
  const message = String(error?.message || error || '')
  return /organization_id/i.test(message) && (/42703/.test(message) || /column .*organization_id.* does not exist/i.test(message) || /Could not find the 'organization_id' column/i.test(message))
}

async function saveSyncStatus(client: SupabaseClient, row: SyncRow): Promise<void> {
  const persist = async (payload: SyncRow) => {
    const { data, error } = await client
      .from('process_sync_log')
      .update(payload)
      .eq('process_id', payload.process_id)
      .select()

    if (error) throw error

    if (!data || data.length === 0) {
      const { error: insertError } = await client.from('process_sync_log').insert(payload)
      if (insertError) throw insertError
    }
  }

  try {
    await persist(row)
  } catch (error) {
    // 9.5 fallback defensivo: tabelas legadas sem organization_id.
    if (isMissingOrganizationIdColumn(error) && row.organization_id !== undefined) {
      const fallback = { ...row }
      delete fallback.organization_id
      await saveSyncStatus(client, fallback)
      return
    }
    // Compatibilidade com bancos que ainda nÃ£o receberam a migration da coluna environment.
    if (!isMissingEnvironment(error) || !row.environment) throw error
    const fallback = { ...row }
    delete fallback.environment
    await persist(fallback)
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireSessionContext()

    if (!(await serverCan(ctx, 'processes.update'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 })
    }

    const body = await req.json()
    const processId = Number(body.process_id)
    const processNumber = String(body.process_number || '').trim()

    if (!Number.isInteger(processId) || processId <= 0 || !processNumber) {
      return NextResponse.json(
        { success: false, error: 'process_id e process_number sÃ£o obrigatÃ³rios.' },
        { status: 400 }
      )
    }

    const apiKey = process.env.DATAJUD_API_KEY
    const env = ctx.environment
    const client = createServiceRoleClient()
    const now = new Date().toISOString()

    // 9.5: service_role bypassa RLS; valida ownership do processo no tenant da sessao.
    let processQuery = client
      .from('processes')
      .select('id, organization_id')
      .eq('id', processId)
      .eq('environment', env)
    if (ctx.organizationId) processQuery = processQuery.eq('organization_id', ctx.organizationId)
    let { data: processRow, error: processLookupError } = await processQuery.maybeSingle()
    if (processLookupError && ctx.organizationId && isMissingOrganizationIdColumn(processLookupError)) {
      const retry = await client
        .from('processes')
        .select('id')
        .eq('id', processId)
        .eq('environment', env)
        .maybeSingle()
      processRow = retry.data as any
      processLookupError = retry.error as any
    }
    if (processLookupError) throw new Error(`NÃ£o foi possÃ­vel validar o processo: ${processLookupError.message}`)
    if (!processRow) {
      return NextResponse.json({ success: false, error: 'Processo nÃ£o encontrado neste ambiente.' }, { status: 404 })
    }
    if (ctx.organizationId && processRow.organization_id && processRow.organization_id !== ctx.organizationId) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 })
    }

    let result
    try {
      result = await fetchDatajud(processNumber, apiKey || '')
    } catch (error: any) {
      const message = error?.message || 'Falha ao consultar o DataJud.'
      await saveSyncStatus(client, {
        process_id: processId,
        process_number: processNumber,
        sync_status: 'Erro',
        last_sync: now,
        error_message: message,
        environment: env,
        organization_id: ctx.organizationId || null,
      }).catch((saveError) => console.error('[process-sync] erro ao registrar falha:', saveError))

      const status = message.includes('DATAJUD_API_KEY') || message.includes('invÃ¡lida') ? 500 : 502
      return NextResponse.json({ success: false, error: message }, { status })
    }

    const lastUpdate = result.meta.mostRecentUpdate || now

    let updateQuery = client
      .from('processes')
      .update({
        history: result.history,
        last_update: lastUpdate,
      })
      .eq('id', processId)
      .eq('environment', env)
    if (ctx.organizationId) updateQuery = updateQuery.eq('organization_id', ctx.organizationId)
    let { error: updateError } = await updateQuery
    if (updateError && ctx.organizationId && isMissingOrganizationIdColumn(updateError)) {
      const retry = await client
        .from('processes')
        .update({ history: result.history, last_update: lastUpdate })
        .eq('id', processId)
        .eq('environment', env)
      updateError = retry.error as any
    }

    if (updateError) {
      throw new Error(`NÃ£o foi possÃ­vel salvar os andamentos no processo: ${updateError.message}`)
    }

    await saveSyncStatus(client, {
      process_id: processId,
      process_number: processNumber,
      sync_status: 'Sincronizado',
      last_sync: now,
      error_message: null,
      environment: env,
      organization_id: ctx.organizationId || null,
    })

    return NextResponse.json({
      success: true,
      processNumber: result.processNumber,
      history: result.history,
      movements: result.history.length,
      lastUpdate,
    })
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized

    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json(
        { success: false, error: 'Servidor sem configuraÃ§Ã£o de service role.' },
        { status: 503 }
      )
    }

    console.error('[process-sync] erro:', error)
    return NextResponse.json(
      { success: false, error: error?.message || 'Erro interno na sincronizaÃ§Ã£o.' },
      { status: 500 }
    )
  }
}

