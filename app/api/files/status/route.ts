import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { driveConfigFromEnv, getAccessToken, getFileMetadata } from '@/lib/files/drive'

export const runtime = 'nodejs'

const DRIVE_API = 'https://www.googleapis.com/drive/v3'

/**
 * Diagnóstico do armazenamento: conexão, pasta raiz, cota real do Drive,
 * arquivos indexados da organização e os mais recentes. Nunca devolve
 * credencial nem token.
 */
export async function GET() {
  try {
    const ctx = await requireSessionContext()
    if (!(await serverCan(ctx, 'users.read'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 })
    }

    const admin = createServiceRoleClient()
    const [org, contagem, recentes] = await Promise.all([
      admin.from('organizations').select('id, name, is_demo').eq('id', ctx.organizationId).maybeSingle(),
      admin.from('files').select('id', { count: 'exact', head: true })
        .eq('organization_id', ctx.organizationId).eq('status', 'active'),
      admin.from('files')
        .select('id, name, mime, size, module, created_at')
        .eq('organization_id', ctx.organizationId).eq('status', 'active')
        .order('created_at', { ascending: false }).limit(5),
    ])

    const organizacao = org.data
      ? { id: org.data.id, name: org.data.name, is_demo: Boolean(org.data.is_demo) }
      : null

    const config = driveConfigFromEnv()
    if (!config) {
      return NextResponse.json({
        success: true,
        configured: false,
        connected: false,
        organization: organizacao,
        files_count: contagem.count ?? 0,
        recent_files: recentes.data || [],
        quota: null,
        message: 'Armazenamento no Drive não configurado neste ambiente.',
      })
    }

    try {
      const token = await getAccessToken(config)
      const pasta = await getFileMetadata(config.rootFolderId, token)

      let quota: { limit: number | null; usage: number | null } | null = null
      try {
        const qr = await fetch(`${DRIVE_API}/about?fields=storageQuota`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (qr.ok) {
          const qj: any = await qr.json().catch(() => null)
          quota = {
            limit: qj?.storageQuota?.limit ? Number(qj.storageQuota.limit) : null,
            usage: qj?.storageQuota?.usage ? Number(qj.storageQuota.usage) : null,
          }
        }
      } catch { /* cota é informativa: segue sem ela */ }

      return NextResponse.json({
        success: true,
        configured: true,
        connected: true,
        organization: organizacao,
        folder: { id: pasta.id, name: pasta.name ?? null },
        files_count: contagem.count ?? 0,
        recent_files: recentes.data || [],
        quota,
      })
    } catch {
      return NextResponse.json({
        success: true,
        configured: true,
        connected: false,
        organization: organizacao,
        files_count: contagem.count ?? 0,
        recent_files: recentes.data || [],
        quota: null,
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
