import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { validateCPF, validateCNPJ } from '@/lib/utils'
import { readLimitedJson } from '@/lib/read-limited-json'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CLIENT_FIELDS = 'name, email, phone, type, document, address, addressNumber, addressComplement, neighborhood, city, uf, cep, civilStatus, profession, birthDate, lgpd_consent'
const FORM_FIELDS = [
  'name', 'email', 'phone', 'type', 'document', 'address', 'addressNumber',
  'addressComplement', 'neighborhood', 'city', 'uf', 'cep', 'civilStatus',
  'profession', 'birthDate', 'lgpd_consent',
] as const

function respond(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store, max-age=0', Pragma: 'no-cache' } })
}

function validToken(token: unknown): token is string {
  return typeof token === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function sanitizeForm(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const data = raw as Record<string, unknown>
  if (Object.keys(data).length !== FORM_FIELDS.length || Object.keys(data).some(key => !FORM_FIELDS.includes(key as typeof FORM_FIELDS[number]))) return null
  if (data.lgpd_consent !== true || (data.type !== 'Pessoa Física' && data.type !== 'Pessoa Jurídica')) return null
  const limits: Record<string, number> = { name: 200, email: 320, phone: 40, document: 32, address: 250, addressNumber: 40, addressComplement: 120, neighborhood: 120, city: 120, uf: 2, cep: 16, civilStatus: 50, profession: 120 }
  for (const [field, limit] of Object.entries(limits)) if (typeof data[field] !== 'string' || (data[field] as string).length > limit) return null
  if (!(data.name as string).trim()) return null
  if (data.birthDate !== '' && (typeof data.birthDate !== 'string' || !validDate(data.birthDate))) return null
  const documentOk = data.type === 'Pessoa Física' ? validateCPF(data.document as string) : validateCNPJ(data.document as string)
  if (!documentOk) return null
  return { ...data, birthDate: data.birthDate || null }
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin || origin !== new URL(request.url).origin) return respond({ success: false, error: 'Origem inválida.' }, 403)
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    return respond({ success: false, error: 'Content-Type inválido.' }, 415)
  }
  const parsed = await readLimitedJson(request, 16_000)
  if (!parsed.ok && parsed.reason === 'too_large') return respond({ success: false, error: 'Solicitação excede o limite.' }, 413)
  const body = parsed.ok ? parsed.value : null
  if (!body || typeof body !== 'object' || Array.isArray(body)) return respond({ success: false, error: 'Solicitação inválida.' }, 400)
  const input = body as Record<string, unknown>
  const token = input.token
  if (Object.keys(input).some(key => !['action', 'token', 'data'].includes(key)) || !validToken(token)) return respond({ success: false, error: 'Solicitação inválida.' }, 400)
  if (input.action !== 'read' && input.action !== 'submit') return respond({ success: false, error: 'Ação inválida.' }, 400)

  const db = createServiceRoleClient()
  if (input.action === 'read') {
    if ('data' in input) return respond({ success: false, error: 'Solicitação inválida.' }, 400)
    const { data: link, error: linkError } = await db.from('client_onboarding_tokens')
      .select('client_id, used, expires_at, environment, organization_id').eq('token', token).maybeSingle()
    if (linkError || !link) return respond({ success: false, reason: 'invalid' }, 404)
    if (link.used) return respond({ success: false, reason: 'used' }, 410)
    if (!link.expires_at || new Date(link.expires_at).getTime() <= Date.now()) return respond({ success: false, reason: 'expired' }, 410)
    if (!link.environment || !link.organization_id) return respond({ success: false, reason: 'invalid' }, 404)
    let query = db.from('clients').select(CLIENT_FIELDS).eq('id', link.client_id)
    query = query.eq('environment', link.environment).eq('organization_id', link.organization_id)
    const { data: client, error } = await query.maybeSingle()
    if (error || !client) return respond({ success: false, reason: 'invalid' }, 404)
    return respond({ success: true, environment: link.environment, client })
  }

  const payload = sanitizeForm(input.data)
  if (!payload) return respond({ success: false, error: 'Dados do formulário inválidos.' }, 400)
  const { data, error } = await db.rpc('app_submit_client_onboarding', { p_token: token, p_payload: payload })
  if (error) {
    console.error('[api/public/onboarding] submissão falhou:', error.code || 'unknown')
    return respond({ success: false, error: 'Não foi possível concluir o formulário.' }, 503)
  }
  if (data !== true) return respond({ success: false, reason: 'used_or_expired' }, 410)
  return respond({ success: true })
}
