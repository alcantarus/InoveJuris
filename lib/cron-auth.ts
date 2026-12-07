import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'

/**
 * Autoriza chamadas de cron (Vercel) pelo header `Authorization: Bearer <CRON_SECRET>`.
 *
 * - Sem CRON_SECRET configurado: falha fechado (503).
 * - Comparação em tempo constante para não vazar o segredo por timing.
 *
 * Retorna a resposta de erro, ou null quando a requisição está autorizada.
 */
export function authorizeCron(request: Request): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    return NextResponse.json(
      { error: 'CRON_SECRET não configurado no servidor. Endpoint bloqueado por segurança.' },
      { status: 503 }
    )
  }

  const received = Buffer.from(request.headers.get('authorization') || '')
  const expected = Buffer.from(`Bearer ${cronSecret}`)

  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  return null
}
