import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { readLimitedJson } from '@/lib/read-limited-json'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import {
  PORTAL_RATE_LIMIT, hashPortalToken, isMissingTokenHashColumn,
  isPortalLinkExpired, isValidPortalTokenFormat, portalRateLimitKeys,
} from '@/lib/portal-indicador'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function respond(body: Record<string, unknown>, status = 200, extraHeaders: Record<string, string> = {}) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store, max-age=0', Pragma: 'no-cache', ...extraHeaders },
  })
}

// Mensagem única para token inexistente, revogado ou fora de escopo: a
// resposta não revela se o link já existiu.
const INVALID_LINK = 'Este link é inválido ou foi revogado. Peça um novo link ao escritório.'
const EXPIRED_LINK = 'Este link expirou. Peça um novo link ao escritório.'
const LOAD_FAILED = 'Não foi possível carregar o portal. Tente novamente em instantes.'

const LINK_COLUMNS = 'id, indicator_id, expires_at, is_active, environment, organization_id, indicators(name, organization_id, environment)'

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
    return respond({ success: false, error: INVALID_LINK }, 400)
  }
  const input = body as Record<string, unknown>
  const token = input.token
  if (Object.keys(input).length !== 1 || !isValidPortalTokenFormat(token)) {
    return respond({ success: false, error: INVALID_LINK }, 400)
  }

  // Rate-limit antes de qualquer consulta, por IP e por IP+token (chave com
  // o hash, nunca o token em claro). Vale igual para token válido ou não,
  // então o 429 também não revela existência do link.
  const tokenHash = await hashPortalToken(token)
  const keys = portalRateLimitKeys(getClientIp(request), tokenHash)
  const perIpAndToken = rateLimit(keys.perIpAndToken, PORTAL_RATE_LIMIT.perIpAndToken, PORTAL_RATE_LIMIT.windowMs)
  const perIp = rateLimit(keys.perIp, PORTAL_RATE_LIMIT.perIp, PORTAL_RATE_LIMIT.windowMs)
  if (!perIpAndToken.ok || !perIp.ok) {
    const resetAt = Math.max(perIpAndToken.ok ? 0 : perIpAndToken.resetAt, perIp.ok ? 0 : perIp.resetAt)
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60))
    return respond(
      { success: false, error: `Muitas tentativas de acesso. Aguarde ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} e tente novamente.` },
      429,
      { 'Retry-After': String(retryAfterSeconds) },
    )
  }

  const db = createServiceRoleClient()

  // Busca pelo hash. Linha legada (token em claro, pré-SQL ou inserida por
  // tela antiga) continua valendo: cai para a busca legada e migra no uso.
  // Se a coluna token_hash ainda não existe, só o caminho legado roda.
  let hashColumnAvailable = true
  let link: any = null
  let matchedLegacy = false
  const byHash = await db.from('indicator_tokens')
    .select(LINK_COLUMNS)
    .eq('token_hash', tokenHash).maybeSingle()
  if (byHash.error && isMissingTokenHashColumn(byHash.error)) {
    hashColumnAvailable = false
  } else if (byHash.error) {
    console.error('[api/public/indicator-portal] falha ao validar o link:', byHash.error.code || 'unknown')
    return respond({ success: false, error: LOAD_FAILED }, 503)
  } else {
    link = byHash.data
  }

  if (!link) {
    const byLegacyToken = await db.from('indicator_tokens')
      .select(LINK_COLUMNS)
      .eq('token', token).maybeSingle()
    if (byLegacyToken.error) {
      console.error('[api/public/indicator-portal] falha ao validar o link:', byLegacyToken.error.code || 'unknown')
      return respond({ success: false, error: LOAD_FAILED }, 503)
    }
    link = byLegacyToken.data
    matchedLegacy = Boolean(link)
  }

  if (!link || link.is_active !== true) return respond({ success: false, error: INVALID_LINK }, 404)
  if (isPortalLinkExpired(link.expires_at)) return respond({ success: false, error: EXPIRED_LINK }, 410)

  const indicator = Array.isArray(link.indicators) ? link.indicators[0] : link.indicators
  if (!indicator || !link.indicator_id || indicator.organization_id !== link.organization_id || indicator.environment !== link.environment) {
    return respond({ success: false, error: INVALID_LINK }, 404)
  }

  // Migração no uso: link legado que acabou de provar posse vira hash e o
  // token em claro sai do banco. Falha aqui não quebra o acesso de quem já
  // tem o link — fica registrada para a próxima tentativa/SQL resolver.
  if (matchedLegacy && hashColumnAvailable) {
    const migrated = await db.from('indicator_tokens')
      .update({ token_hash: tokenHash, token: null })
      .eq('id', link.id)
      .eq('organization_id', link.organization_id)
      .eq('environment', link.environment)
      .eq('token', token)
    if (migrated.error) {
      console.error('[api/public/indicator-portal] não foi possível migrar o link legado para hash:', migrated.error.code || 'unknown')
    }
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
    return respond({ success: false, error: LOAD_FAILED }, 503)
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
