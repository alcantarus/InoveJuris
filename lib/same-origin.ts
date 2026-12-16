// M3 (auditoria 16/12/2026): checagem única de origem para mutações.
//
// Antes só Documentos e o portal conferiam `Origin`; organização, multiarea,
// parceiros, backup, lawyers e djen-sync aceitavam POST cross-site com o
// cookie de sessão (CSRF), dependendo só do SameSite do cookie — que não é
// auditável no espelho. Este helper é a defesa em profundidade padrão:
//
// - `Origin` presente (navegador manda em toda mutação fetch/form): tem de
//   ser exatamente a origem da URL da requisição. `Origin: null` (sandbox/
//   file://) é recusado.
// - `Sec-Fetch-Site: cross-site` é recusado mesmo sem Origin.
// - Sem Origin e sem Sec-Fetch-Site (cliente não-navegador, ex.: curl com
//   sessão própria): passa — CSRF de navegador sempre manda um dos dois.
// - `Referer` presente e de outra origem também recusa (cobre navegador
//   antigo sem Origin em form POST same-site->cross-site).

import { NextResponse } from 'next/server'

export function isSameOriginRequest(request: Request): boolean {
  let selfOrigin: string
  try {
    selfOrigin = new URL(request.url).origin
  } catch {
    return false
  }

  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase()
  if (secFetchSite === 'cross-site') return false

  const origin = request.headers.get('origin')?.trim()
  if (origin) {
    if (origin === 'null') return false
    try {
      return new URL(origin).origin === selfOrigin
    } catch {
      return false
    }
  }

  const referer = request.headers.get('referer')?.trim()
  if (referer) {
    try {
      return new URL(referer).origin === selfOrigin
    } catch {
      return false
    }
  }

  return true
}

/**
 * Uso nas rotas de mutação, antes de qualquer leitura de corpo/escrita:
 *
 *   const originError = requireSameOrigin(request)
 *   if (originError) return originError
 */
export function requireSameOrigin(request: Request): NextResponse | null {
  if (isSameOriginRequest(request)) return null
  return NextResponse.json(
    { success: false, error: 'Origem inválida.' },
    { status: 403, headers: { 'Cache-Control': 'no-store' } }
  )
}
