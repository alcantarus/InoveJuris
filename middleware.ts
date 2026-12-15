import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

const isDev = process.env.NODE_ENV !== 'production'

// Host do projeto Supabase (REST + Realtime). Mantido explícito: um `https:`
// genérico em connect-src permitiria exfiltração para qualquer host.
const SUPABASE_HOST = 'https://jhlxzqsgmudkbjkynqdl.supabase.co'
const SUPABASE_WS = 'wss://jhlxzqsgmudkbjkynqdl.supabase.co'
// Upload resumível do Acervo: o navegador envia os bytes direto ao Google Drive.
const GOOGLE_UPLOAD = 'https://www.googleapis.com'

/**
 * CSP por nonce: o Next marca os próprios scripts inline com o nonce desta
 * requisição (lido do header Content-Security-Policy). `strict-dynamic` faz os
 * scripts carregados pelo Next herdarem a confiança. 'unsafe-inline' sai do
 * script-src; estilos ainda precisam dele (Tailwind/estilos inline do React).
 */
function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self' ${SUPABASE_HOST} ${SUPABASE_WS} https://viacep.com.br ${GOOGLE_UPLOAD}`,
    "media-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "frame-src 'self' blob: data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  const nonce = crypto.randomUUID()
  const csp = buildCsp(nonce)

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', csp)

  // Segue para a aplicação com o nonce disponível à renderização.
  const proceed = () => {
    const response = NextResponse.next({ request: { headers: requestHeaders } })
    response.headers.set('Content-Security-Policy', csp)
    return response
  }

  // Rotas públicas que não precisam de sessão.
  // Onboarding e portal do indicador usam o token do link (header próprio),
  // não os cookies de sessão; o middleware não pode redirecioná-los para /login.
  if (
    pathname.startsWith('/login') ||
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/invites') ||
    /^\/api\/public\/(?:onboarding|indicator-portal)\/?$/.test(pathname) ||
    // Crons da Vercel: sem cookie de sessão; cada rota valida o CRON_SECRET.
    pathname === '/api/backup/run-scheduled' ||
    pathname === '/api/maintenance/cleanup-logs' ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon.ico') ||
    pathname.startsWith('/icon.svg') ||
    pathname.startsWith('/apple-icon') ||
    /^\/onboarding\/[^/]+\/?$/.test(pathname) ||
    /^\/convite\/[^/]+\/?$/.test(pathname) ||
    /^\/portal\/indicador\/[^/]+\/?$/.test(pathname)
  ) {
    return proceed()
  }

  // O cookie é de sessão (sem Max-Age/Expires) e é validado no servidor
  // pela API /api/auth/session ao carregar a aplicação. Aqui apenas
  // bloqueamos requisições que nem chegaram a receber os cookies.
  const sessionId = request.cookies.get('session_id')?.value
  const appEnv = request.cookies.get('app_env')?.value
  const validEnv = appEnv === 'production' || appEnv === 'test'

  if (!sessionId) {
    const response = NextResponse.redirect(new URL('/login', request.url))
    response.cookies.delete('session_id')
    response.cookies.delete('app_env')
    return response
  }

  // app_env ausente/inválido NÃO descarta a sessão: a rota de validação
  // recupera o ambiente real da sessão no banco e regrava o cookie.
  if (!validEnv) {
    const response = proceed()
    if (appEnv) response.cookies.delete('app_env')
    return response
  }

  return proceed()
}

export const config = {
  matcher: '/((?!_next/static|_next/image|favicon.ico).*)',
}
