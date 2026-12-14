import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { readLimitedJson } from '@/lib/read-limited-json'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function respond(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store, max-age=0', Pragma: 'no-cache' } })
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin || origin !== new URL(request.url).origin) return respond({ success: false, error: 'Origem inválida.' }, 403)
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    return respond({ success: false, error: 'Content-Type inválido.' }, 415)
  }
  const parsed = await readLimitedJson(request, 4_000)
  if (!parsed.ok && parsed.reason === 'too_large') return respond({ success: false, error: 'Solicitação excede o limite.' }, 413)
  const body = parsed.ok ? parsed.value : null
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return respond({ success: false, error: 'Token inválido.' }, 400)
  }
  const input = body as Record<string, unknown>
  const token = input.token
  if (Object.keys(input).length !== 1 || typeof token !== 'string' || token.length < 16 || token.length > 256 || /\s/.test(token)) {
    return respond({ success: false, error: 'Token inválido.' }, 400)
  }

  const db = createServiceRoleClient()
  const { data: link, error: tokenError } = await db.from('indicator_tokens')
    .select('id, indicator_id, expires_at, is_active, environment, organization_id, indicators(name, organization_id, environment)')
    .eq('token', token).maybeSingle()
  if (tokenError || !link || link.is_active !== true) return respond({ success: false, error: 'Token inválido ou revogado.' }, 404)
  if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) return respond({ success: false, error: 'Este link expirou.' }, 410)

  const indicator = Array.isArray(link.indicators) ? link.indicators[0] : link.indicators
  if (!indicator || !link.indicator_id || indicator.organization_id !== link.organization_id || indicator.environment !== link.environment) {
    return respond({ success: false, error: 'Escopo do link inválido.' }, 404)
  }

  const touch = await db.from('indicator_tokens')
    .update({ last_accessed_at: new Date().toISOString() })
    .eq('id', link.id)
    .eq('organization_id', link.organization_id)
    .eq('environment', link.environment)
    .eq('is_active', true)
  if (touch.error) console.error('[api/public/indicator-portal] não foi possível registrar o acesso:', touch.error.code || 'unknown')

  // A view de comissões não expõe organization_id; o escopo dela é o
  // indicator_id (já conferido contra a organização e o ambiente do link) mais
  // o ambiente. Nas tabelas base a organização também é filtrada.
  const scope = (query: any, withOrganization: boolean) => {
    const scoped = query.eq('indicator_id', link.indicator_id).eq('environment', link.environment)
    return withOrganization ? scoped.eq('organization_id', link.organization_id) : scoped
  }

  const [viewResult, paymentResult, contractResult] = await Promise.all([
    scope(db.from('vw_portal_commission_details').select('contract_id, client_name, contract_status, base_comissao, commissionPercent, total_commission, total_paid, remaining_balance, payment_status'), false),
    scope(db.from('commission_payments').select('id, contract_id, amount_paid, description, created_at'), true),
    scope(db.from('contracts').select('id, status'), true),
  ])

  if (viewResult.error || paymentResult.error || contractResult.error) {
    console.error('[api/public/indicator-portal] falha ao carregar projeção:', viewResult.error?.code || paymentResult.error?.code || contractResult.error?.code || 'unknown')
    return respond({ success: false, error: 'Não foi possível carregar o portal.' }, 503)
  }

  const contracts = new Map((contractResult.data || []).map((row: any) => [String(row.id), row.status]))
  const payments = new Map<string, any[]>()
  for (const payment of paymentResult.data || []) {
    const key = String(payment.contract_id)
    const list = payments.get(key) || []
    list.push({ id: payment.id, created_at: payment.created_at, amount_paid: payment.amount_paid, description: payment.description })
    payments.set(key, list)
  }

  const processes = (viewResult.data || []).map((row: any) => ({
    contract_id: Number(row.contract_id),
    client_name: row.client_name || 'Cliente',
    base_comissao: Number(row.base_comissao || 0),
    commissionPercent: Number(row.commissionPercent || 0),
    total_commission: Number(row.total_commission || 0),
    total_paid: Number(row.total_paid || 0),
    remaining_balance: Number(row.remaining_balance || 0),
    contract_status: contracts.get(String(row.contract_id)) || row.contract_status || 'Aberto',
    payment_status: row.payment_status || 'Pendente',
    payments: payments.get(String(row.contract_id)) || [],
  }))

  return respond({ success: true, environment: link.environment, indicator_name: indicator.name || 'Indicador', processes })
}
