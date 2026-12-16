import { NextResponse, after } from 'next/server'
import {
  fetchDjenCommunications,
  normalizeDjenItem,
  type DjenSyncFilters,
} from '@/lib/djen'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { getClientIp, rateLimit as rateLimitRequest } from '@/lib/rate-limit'
import { classifyDjenPublications } from '@/lib/djen-scope'
import { safeErrorLabel } from '@/lib/safe-log'
import { requireSameOrigin } from '@/lib/same-origin'

interface SelectedLawyer {
  id: number
  name: string
  oab_number: string
  uf_oab: string
  label: string
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T12:00:00`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function isMissingTable(error: any): boolean {
  const message = String(error?.message || error || '')
  return message.includes('42P01') || message.includes('relation "public.publications" does not exist')
}

function isRateLimitError(message: string): boolean {
  return message.includes('429') || /limiti/i.test(message)
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function chunk<T>(values: T[], size: number): T[][] {
  const result: T[][] = []
  for (let i = 0; i < values.length; i += size) result.push(values.slice(i, i + size))
  return result
}

/** Retentativa curta e limitada; se o 429 persistir, a mensagem orienta aguardar ~1 minuto. */
async function fetchWithRetry(filters: DjenSyncFilters) {
  const waits = [0, 2000, 5000]
  for (let attempt = 0; attempt < waits.length; attempt++) {
    if (waits[attempt]) await sleep(waits[attempt] as number)
    try {
      return await fetchDjenCommunications(filters)
    } catch (error: any) {
      const message = String(error?.message || error)
      if (!isRateLimitError(message) || attempt === waits.length - 1) throw error
    }
  }
  throw new Error('Não foi possível consultar o DJEN.')
}

/**
 * Processos do escopo (environment + organization) paginados de verdade:
 * páginas de 1.000 com range e total exato, sem teto silencioso. Se o total
 * mudar durante a leitura, avisa no log em vez de fingir completude.
 */
async function fetchAllProcesses(
  client: ReturnType<typeof createServiceRoleClient>,
  environment: string,
  organizationId: string | null,
): Promise<{ rows: any[]; total: number }> {
  const pageSize = 1000
  const rows: any[] = []
  let total = 0
  for (let from = 0; ; from += pageSize) {
    let query = client
      .from('processes')
      .select('id, number', { count: 'exact' })
      .eq('environment', environment)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1)
    if (organizationId) query = query.eq('organization_id', organizationId)
    const { data, error, count } = await query
    if (error) throw error
    if (from === 0) total = count ?? 0
    rows.push(...(data || []))
    if (!data || data.length < pageSize || rows.length >= total) break
  }
  if (rows.length !== total) {
    console.warn(`[djen-sync] processos lidos ${rows.length} de ${total} no escopo ${environment}; total mudou durante a leitura.`)
  }
  return { rows, total }
}

export async function POST(req: Request) {
  let logId: number | null = null
  let environment = 'production'
  const startedAt = new Date().toISOString()

  try {
    const originError = requireSameOrigin(req)
    if (originError) return originError
    const ctx = await requireSessionContext()
    environment = ctx.environment
    // M4: o rate-limit era importado e nunca aplicado (M7 da auditoria).
    const rl = rateLimitRequest(`djen-sync:${ctx.userId}:${getClientIp(req)}`, 10, 10 * 60 * 1000)
    if (!rl.ok) {
      return NextResponse.json(
        { error: 'Muitas sincronizações em pouco tempo. Aguarde alguns minutos.' },
        { status: 429 }
      )
    }
    if (!(await serverCan(ctx, 'publicacoes.create'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 })
    }
    if (!ctx.organizationId) {
      return NextResponse.json(
        { success: false, error: 'Sua sessão não está vinculada a uma organização. Recarregue a página e tente de novo.' },
        { status: 403 }
      )
    }
    const organizationId = ctx.organizationId
    // M7: limite da rota (antes importado e não usado). Sincronização é
    // pesada e chama o DJEN por advogado: 5/min por pessoa+organização.
    const limit = rateLimitRequest(
      `djen-sync:${environment}:${organizationId}:${ctx.userId}:${getClientIp(req)}`,
      5,
      60_000
    )
    if (!limit.ok) {
      const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000))
      return NextResponse.json(
        { success: false, error: 'Muitas sincronizações em pouco tempo. Aguarde um minuto.' },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      )
    }

    const body = await req.json()
    const startDate = String(body.startDate || '').trim()
    const endDate = String(body.endDate || '').trim()

    if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
      return NextResponse.json({ success: false, error: 'Informe datas válidas no formato yyyy-mm-dd.' }, { status: 400 })
    }
    if (startDate > endDate) {
      return NextResponse.json({ success: false, error: 'A data inicial não pode ser maior que a final.' }, { status: 400 })
    }

    const rawIds: unknown[] = Array.isArray(body.lawyerIds) ? body.lawyerIds : []
    const lawyerIds: number[] = Array.from(new Set<number>(rawIds.map(value => Number(value))))
      .filter((id): id is number => Number.isInteger(id) && id > 0)
      .slice(0, 200)

    if (lawyerIds.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Selecione ao menos um advogado cadastrado para capturar as publicações.' },
        { status: 400 }
      )
    }

    const pageSize = Number(body.pageSize) === 5 ? 5 : 100
    const requestedMaxPages = Number(body.maxPages)
    const commonFilters: DjenSyncFilters = {
      startDate,
      endDate,
      tribunal: String(body.tribunal || '').trim() || undefined,
      processNumber: String(body.processNumber || '').trim() || undefined,
      page: 1,
      pageSize,
      maxPages: Number.isFinite(requestedMaxPages) && requestedMaxPages > 0
        ? Math.min(Math.floor(requestedMaxPages), 20)
        : 5,
    }

    const client = createServiceRoleClient()

    const { data: lawyerRows, error: lawyerError } = await client
      .from('lawyers')
      .select('id, name, oab_number, uf_oab, environment')
      .eq('environment', environment)
      .eq('organization_id', organizationId)
      .in('id', lawyerIds)
      .limit(200)

    if (lawyerError) {
      throw new Error(`Não foi possível consultar os advogados cadastrados: ${lawyerError.message}`)
    }

    const lawyerById = new Map<number, any>()
    ;(lawyerRows || []).forEach((row: any) => lawyerById.set(Number(row.id), row))

    const missingLawyers = lawyerIds.filter(id => !lawyerById.has(id))
    const invalidLawyers: string[] = []
    const validLawyers: SelectedLawyer[] = []

    // Mantém a ordem em que o usuário selecionou os advogados.
    lawyerIds.forEach(id => {
      const row = lawyerById.get(id)
      if (!row) return

      const oabNumber = String(row.oab_number || '').replace(/\D/g, '')
      const ufOab = String(row.uf_oab || '').trim().toUpperCase()
      const label = row.name
        ? `${row.name} Â· ${oabNumber}/${ufOab || '--'}`
        : `${oabNumber}/${ufOab || '--'}`

      if (!/^\d{1,10}$/.test(oabNumber) || !/^[A-Z]{2}$/.test(ufOab)) {
        invalidLawyers.push(label)
        return
      }

      validLawyers.push({ id, name: row.name || '', oab_number: oabNumber, uf_oab: ufOab, label })
    })

    if (validLawyers.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'Nenhum advogado selecionado possui OAB e UF válidas. Revise o cadastro no Módulo Advogados.',
        invalidLawyers,
        missingLawyers,
      }, { status: 400 })
    }

    const lawyerOabs = validLawyers.map(lawyer => `${lawyer.oab_number}/${lawyer.uf_oab}`).join(', ')

    // Registro da tentativa. Não impede a sincronização se a tabela de log não existir.
    const logPayload: Record<string, unknown> = {
      sync_status: 'Pendente',
      started_at: startedAt,
      date_start: startDate,
      date_end: endDate,
      tribunal: commonFilters.tribunal || null,
      process_number: commonFilters.processNumber || null,
      lawyer_oabs: lawyerOabs,
      environment,
      organization_id: organizationId,
    }
    const logInsert = await client.from('publication_sync_log').insert(logPayload).select('id').single()
    logId = logInsert.data?.id != null ? Number(logInsert.data.id) : null

    const seenExternalIds = new Set<string>()
    const normalized: any[] = []
    const processedLawyers: SelectedLawyer[] = []
    const failedLawyers: Array<{ id: number; label: string; error: string }> = []
    let rawFetched = 0
    let totalAvailable = 0
    let pagesFetched = 0
    let rateLimitRemaining: number | null = null
    let rateLimited = false

    // Um request por advogado: a API do DJEN não combina OABs diferentes de forma confiável.
    for (const lawyer of validLawyers) {
      try {
        const syncResult = await fetchWithRetry({
          ...commonFilters,
          oab: lawyer.oab_number,
          ufOab: lawyer.uf_oab,
        })

        rawFetched += syncResult.items.length
        totalAvailable += syncResult.total
        pagesFetched += syncResult.pagesFetched
        rateLimitRemaining = syncResult.rateLimitRemaining ?? rateLimitRemaining

        syncResult.items.forEach(item => {
          const publication = normalizeDjenItem(item)
          if (!publication.external_id || seenExternalIds.has(publication.external_id)) return
          seenExternalIds.add(publication.external_id)
          normalized.push(publication)
        })

        processedLawyers.push(lawyer)
      } catch (error: any) {
        const message = String(error?.message || error)
        failedLawyers.push({ id: lawyer.id, label: lawyer.label, error: message.slice(0, 300) })
        if (isRateLimitError(message)) {
          rateLimited = true
          break
        }
      }

      // Pausa curta entre advogados para não abusar do limite por IP.
      await sleep(400)
    }

    let processRows: any[]
    try {
      processRows = (await fetchAllProcesses(client, environment, organizationId)).rows
    } catch (processError: any) {
      throw new Error(`Não foi possível consultar os processos: ${processError.message}`)
    }

    const processByNumber = new Map<string, number>()
    ;(processRows || []).forEach((process: any) => {
      const digits = String(process.number || '').replace(/\D/g, '')
      if (digits.length === 20 && !processByNumber.has(digits)) {
        processByNumber.set(digits, Number(process.id))
      }
    })

    // M7: existentes são lidos SEM filtro de organização de propósito —
    // só para saber o que NÃO tocar. Publicação de outra organização
    // (mesmo environment) é pulada, nunca reatribuída pelo upsert.
    const existingRows: Array<{ id: number; external_id: string; organization_id: string | null }> = []
    for (const group of chunk(normalized.map(item => item.external_id), 200)) {
      const { data, error } = await client
        .from('publications')
        .select('id, external_id, organization_id')
        .eq('environment', environment)
        .eq('source', 'DJEN')
        .in('external_id', group)
      if (error) throw error
      existingRows.push(...(data || []))
    }
    const actions = classifyDjenPublications(
      normalized.map(item => String(item.external_id)),
      existingRows,
      organizationId
    )
    const actionByExternalId = new Map(actions.map(action => [action.externalId, action]))

    const now = new Date().toISOString()
    const toInsert: any[] = []
    const toUpdate: Array<{ id: number; row: Record<string, unknown> }> = []
    let skippedOtherOrganization = 0

    normalized.forEach(item => {
      const action = actionByExternalId.get(String(item.external_id))
      if (!action || action.kind === 'skip_other_organization') {
        skippedOtherOrganization += 1
        return
      }
      const processId = item.process_number ? (processByNumber.get(item.process_number) || null) : null

      // Só campos de fonte entram no payload: status, decisão, responsável,
      // leitura, prazo e importância permanecem sob controle humano.
      // organization_id só nasce no insert; update nunca o carrega (M7).
      const row: Record<string, unknown> = {
        source: 'DJEN',
        external_id: item.external_id,
        environment,
        process_number: item.process_number,
        process_number_masked: item.process_number_masked,
        process_id: processId,
        court: item.court,
        unit: item.unit,
        publication_date: item.publication_date,
        page: item.page,
        communication_number: item.communication_number,
        chamber: item.chamber,
        content: item.content,
        link: item.link,
        document_type: item.document_type,
        communication_type: item.communication_type,
        recipients: item.recipients,
        raw_payload: item.raw_payload,
        synced_at: item.synced_at,
        updated_at: now,
      }
      if (action.kind === 'insert') {
        toInsert.push({ ...row, organization_id: organizationId })
      } else {
        toUpdate.push({ id: action.id, row })
      }
    })

    let insertedCount = 0
    for (const group of chunk(toInsert, 200)) {
      const { data, error } = await client.from('publications').insert(group).select('id')
      if (!error) {
        insertedCount += data?.length || 0
        continue
      }
      // Corrida com outra organização inserindo o mesmo external_id entre
      // a leitura e a escrita: insert (não upsert) falha em vez de mover
      // a publicação. Reprocessa linha a linha pulando só o conflito.
      for (const row of group) {
        const single = await client.from('publications').insert(row).select('id')
        if (!single.error) {
          insertedCount += single.data?.length || 0
        } else if (String((single.error as any).code || '') === '23505') {
          skippedOtherOrganization += 1
        } else {
          throw single.error
        }
      }
    }

    let updatedCount = 0
    for (const entry of toUpdate) {
      const { data, error } = await client
        .from('publications')
        .update(entry.row)
        .eq('id', entry.id)
        .eq('organization_id', organizationId)
        .eq('environment', environment)
        .eq('source', 'DJEN')
        .select('id')
      if (error) throw error
      updatedCount += data?.length || 0
    }

    const result = {
      success: true,
      fetched: normalized.length,
      rawFetched,
      totalAvailable,
      pagesFetched,
      inserted: insertedCount,
      updated: updatedCount,
      skipped: rawFetched - normalized.length + skippedOtherOrganization,
      skippedOtherOrganization,
      matchedProcesses: normalized.filter(item => item.process_number && processByNumber.has(item.process_number)).length,
      rateLimitRemaining,
      lawyersSelected: lawyerIds.length,
      lawyersProcessed: processedLawyers.map(lawyer => lawyer.label),
      invalidLawyers,
      missingLawyers,
      failedLawyers,
      rateLimited,
    }

    if (logId != null) {
      // O fechamento do log não é necessário para devolver o resultado ao
      // usuário. Após a resposta, a plataforma mantém a função viva o bastante
      // para concluir esta escrita.
      after(async () => {
        const finishPayload = {
          sync_status: failedLawyers.length === validLawyers.length ? 'Erro' : 'Sincronizado',
          finished_at: new Date().toISOString(),
          fetched_count: result.fetched,
          inserted_count: result.inserted,
          updated_count: result.updated,
          skipped_count: result.skipped,
          pages_fetched: result.pagesFetched,
          error_message: failedLawyers.length > 0
            ? failedLawyers.map(item => `${item.label}: ${item.error}`).join(' | ').slice(0, 1000)
            : null,
        }
        try {
          const logClient = createServiceRoleClient()
          const { error: logError } = await logClient
            .from('publication_sync_log')
            .update(finishPayload)
            .eq('id', logId)
          if (logError) throw logError
        } catch (logError) {
          console.error('[djen-sync] erro ao registrar conclusão:', safeErrorLabel(logError))
        }
      })
    }

    return NextResponse.json(result)
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized

    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json(
        { success: false, error: 'Servidor sem configuração de service role.' },
        { status: 503 }
      )
    }

    console.error('[djen-sync] erro:', safeErrorLabel(error))
    const message = isMissingTable(error)
      ? 'A tabela de Publicações ainda não existe. Aplique a migration 20261118120000_create_publications.sql no Supabase.'
      : (error?.message || 'Erro interno na sincronização com o DJEN.')
    const status = isRateLimitError(message) ? 502 : 500

    if (logId != null) {
      after(async () => {
        try {
          const logClient = createServiceRoleClient()
          const { error: logError } = await logClient
            .from('publication_sync_log')
            .update({
              sync_status: 'Erro',
              finished_at: new Date().toISOString(),
              error_message: message.slice(0, 1000),
            })
            .eq('id', logId)
          if (logError) throw logError
        } catch (logError) {
          console.error('[djen-sync] erro ao registrar falha:', safeErrorLabel(logError))
        }
      })
    }

    return NextResponse.json({ success: false, error: message }, { status })
  }
}

