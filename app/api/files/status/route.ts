import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { driveConfigFromEnv, getAccessToken, getFileMetadata } from '@/lib/files/drive'

export const runtime = 'nodejs'

/**
 * Diagnóstico do armazenamento: diz se o Drive está configurado, conectado e
 * qual pasta raiz está sendo usada. Nunca devolve credencial nem token.
 */
export async function GET() {
  try {
    const ctx = await requireSessionContext()
    if (!(await serverCan(ctx, 'users.read'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 })
    }

    const config = driveConfigFromEnv()
    if (!config) {
      return NextResponse.json({
        success: true,
        configured: false,
        connected: false,
        message: 'Armazenamento no Drive não configurado neste ambiente.',
      })
    }

    try {
      const token = await getAccessToken(config)
      const pasta = await getFileMetadata(config.rootFolderId, token)
      return NextResponse.json({
        success: true,
        configured: true,
        connected: true,
        folder: { id: pasta.id, name: pasta.name ?? null },
      })
    } catch {
      return NextResponse.json({
        success: true,
        configured: true,
        connected: false,
        message: 'Não foi possível conectar ao Drive. Verifique a credencial e o compartilhamento da pasta.',
      })
    }
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[files/status]', error instanceof Error ? error.message : 'erro')
    return NextResponse.json({ success: false, error: 'Falha ao verificar o armazenamento.' }, { status: 500 })
  }
}
