import { NextResponse } from 'next/server'
import {
  authErrorResponse,
  requireAdminContext,
  serverCan,
} from '@/lib/server-auth'
import {
  createServiceRoleClient,
  ServiceRoleConfigError,
} from '@/lib/supabase-service'
import {
  getDriveConnectionStatus,
  mergeBackupConfig,
} from '@/lib/google-drive'

export const dynamic = 'force-dynamic'

/**
 * Status real do Google Drive.
 *
 * Nao confia apenas no flag `backup_config.googleDriveConnected`: le o token,
 * renova se necessario e testa a pasta no Drive. Tambem corrige o flag salvo
 * para a UI e para os proximos backups.
 */
export async function GET() {
  try {
    const admin = await requireAdminContext('settings')
    if (
      !(await serverCan(admin, 'backup.create')) &&
      !(await serverCan(admin, 'settings.update'))
    ) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    const supabase = createServiceRoleClient()
    const status = await getDriveConnectionStatus(
      supabase,
      admin.environment,
      admin.organizationId,
      admin.userId
    )

    const config = await mergeBackupConfig(
      supabase,
      admin.environment,
      admin.organizationId,
      {
        googleDriveConnected: status.connected,
        googleDriveEmail: status.email || '',
        googleDriveError: status.error || null,
        googleDriveCheckedAt: new Date().toISOString(),
      }
    )

    return NextResponse.json(
      {
        ...status,
        destinations: Array.isArray(config.destinations)
          ? config.destinations
          : [],
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json(
        { error: 'Servidor sem configuracao de service role.' },
        { status: 503 }
      )
    }
    return NextResponse.json(
      { error: error?.message || 'Falha ao verificar o Google Drive.' },
      { status: 500 }
    )
  }
}
