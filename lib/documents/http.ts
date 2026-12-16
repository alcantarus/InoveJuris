// Padrao compartilhado das rotas de documentos: origem, permissao,
// rate-limit e mapeamento de erro. Mesmo comportamento das rotas existentes.

import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan, type SessionContext } from '@/lib/server-auth'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { DocumentTemplateError } from './types'

export function jsonFail(error: string, status = 400): NextResponse {
  return NextResponse.json({ success: false, error }, { status })
}

const NOT_FOUND_CODES = new Set([
  'TEMPLATE_NOT_FOUND',
  'TEMPLATE_UNAVAILABLE',
  'CLIENT_NOT_FOUND',
  'PROCESS_NOT_FOUND',
  'CONTRACT_NOT_FOUND',
  'PRODUCT_NOT_FOUND',
  'LAWYER_NOT_FOUND',
  'DOCUMENT_NOT_FOUND',
  'VERSION_NOT_FOUND',
])

export function documentErrorResponse(error: unknown): NextResponse | null {
  const authResponse = authErrorResponse(error)
  if (authResponse) return authResponse
  if (!(error instanceof DocumentTemplateError)) return null
  const code = error.issues[0]?.code ?? ''
  const status = NOT_FOUND_CODES.has(code)
    ? 404
    : code === 'ACERVO_NOT_CONFIGURED' || code === 'PDF_NOT_CONFIGURED'
      ? 503
      : code === 'INTEGRITY_MISMATCH' || code === 'VERSION_IMMUTABLE'
        ? 409
        : code === 'TEMPLATE_NOT_PUBLISHED' ||
            code.endsWith('_MISMATCH') ||
            code.endsWith('_UNLINKED') ||
            code === 'GUARDIAN_REQUIRED' ||
            code === 'GUARDIAN_CPF_MISSING'
          ? 422
          : 400
  return NextResponse.json(
    { success: false, error: error.message, issues: error.issues },
    { status }
  )
}

/**
 * Origem + sessao + permissao + rate-limit, na ordem das rotas existentes.
 * Devolve o contexto ou a resposta de erro pronta.
 */
export async function requireDocumentRoute(
  request: Request,
  input: { permission: string; rateKey: string; rateMax: number }
): Promise<{ ctx: SessionContext } | { response: NextResponse }> {
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) {
    return { response: jsonFail('Origem inválida.', 403) }
  }

  const ctx = await requireSessionContext()
  if (!ctx.organizationId) {
    return { response: jsonFail('Sessão sem organização ativa.', 403) }
  }
  if (!(await serverCan(ctx, input.permission))) {
    return { response: jsonFail('Acesso negado.', 403) }
  }

  const limit = rateLimit(
    `documents:${input.rateKey}:${ctx.userId}:${getClientIp(request)}`,
    input.rateMax,
    60_000
  )
  if (!limit.ok) {
    const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000))
    return {
      response: NextResponse.json(
        { success: false, error: 'Muitas solicitações em pouco tempo. Aguarde um minuto.' },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      ),
    }
  }

  return { ctx }
}
