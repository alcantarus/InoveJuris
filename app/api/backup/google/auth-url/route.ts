import { NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { backupRoute, MSG_BACKUP_SEM_CONEXAO } from '@/lib/google/routine-switch'

export async function GET(request: Request) {
  try {
    const rl = rateLimit(`backup-google-auth:${getClientIp(request)}`, 20, 10 * 60 * 1000)
    if (!rl.ok) return NextResponse.json({ error: 'Muitas tentativas. Aguarde alguns minutos.' }, { status: 429 })
    const admin = await requireAdminContext('settings')
    if (!(await serverCan(admin, 'settings.update'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }
    // Rota tenant: a conta conecta em Integrações Google (token cifrado);
    // o OAuth legado de backup não grava mais token em claro para ela.
    if (admin.organizationId) {
      const rota = backupRoute({
        environment: admin.environment,
        organizationId: admin.organizationId,
      })
      if (rota === 'tenant') {
        return NextResponse.json(
          { error: 'Este escritório já usa a conta Google conectada em Configurações › Integrações › Google para o backup.' },
          { status: 409 }
        )
      }
      if (rota === 'bloqueado') {
        return NextResponse.json({ error: MSG_BACKUP_SEM_CONEXAO }, { status: 409 })
      }
    }
    const clientId = process.env.GOOGLE_CLIENT_ID
    const redirectUri = process.env.GOOGLE_BACKUP_REDIRECT_URI || `${new URL(request.url).origin}/api/backup/google/callback`
    if (!clientId) return NextResponse.json({ error: 'GOOGLE_CLIENT_ID não configurado no servidor.' }, { status: 500 })

    const nonce = randomBytes(16).toString('hex')
    const state = `${nonce}:google_drive_backup`
    const cookieStore = await cookies()
    const opts = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/', maxAge: 10 * 60 }
    cookieStore.set('oauth_backup_state', state, opts)
    cookieStore.set('oauth_backup_ctx', JSON.stringify({ organizationId: admin.organizationId, environment: admin.environment, userId: admin.userId }), opts)

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/drive.file email profile',
      access_type: 'offline',
      prompt: 'consent',
      state,
    })
    return NextResponse.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` })
  } catch (error) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    return NextResponse.json({ error: 'Falha ao iniciar OAuth do Google Drive.' }, { status: 500 })
  }
}

