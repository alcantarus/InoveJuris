import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan, type SessionContext } from '@/lib/server-auth'
import { readLimitedJson } from '@/lib/read-limited-json'
import { PartnerError } from '@/lib/parceiros/server'
import { isSameOriginRequest } from '@/lib/same-origin'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { safeErrorLabel } from '@/lib/safe-log'

export function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function requirePermission(slug: string): Promise<SessionContext> {
  const ctx = await requireSessionContext()
  if (!(await serverCan(ctx, slug))) throw new PartnerError('Acesso negado.', 403)
  return ctx
}

export async function readBody(request: Request): Promise<Record<string, any>> {
  // M3/M4: toda mutação de Parceiros passa por aqui — origem conferida e
  // teto de abuso por IP antes de ler o corpo.
  if (!isSameOriginRequest(request)) throw new PartnerError('Origem inválida.', 403)
  const rl = rateLimit(`parceiros:${getClientIp(request)}`, 600, 60_000)
  if (!rl.ok) throw new PartnerError('Muitas solicitações em pouco tempo. Aguarde um minuto.', 429)
  const parsed = await readLimitedJson(request, 32_000)
  if (!parsed.ok) throw new PartnerError(parsed.reason === 'too_large' ? 'Solicitação excede o limite.' : 'JSON inválido.', parsed.reason === 'too_large' ? 413 : 400)
  if (!parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
    throw new PartnerError('Corpo inválido.', 400)
  }
  return parsed.value as Record<string, any>
}

export function handleError(error: unknown) {
  const auth = authErrorResponse(error)
  if (auth) return auth
  if (error instanceof PartnerError) return json({ success: false, error: error.message }, error.status)
  console.error('[api/parceiros]', safeErrorLabel(error))
  return json({ success: false, error: 'Erro interno.' }, 500)
}

export function parseId(value: string): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) throw new PartnerError('Id inválido.', 400)
  return id
}
