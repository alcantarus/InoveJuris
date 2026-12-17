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
import { testDriveUpload } from '@/lib/google-drive'
import { logAccessAudit } from '@/lib/access-audit'

export const dynamic = 'force-dynamic'

/**
 * Teste real de envio ao Google Drive.
 *
 * Sobe um arquivo pequeno na pasta InoveJuris/Backups, confirma a escrita e o
 * remove. Nao toca nos backups existentes.
 */
export async function POST() {
  try {
    const admin = await requireAdminContext('settings')
    if (
      !(await serverCan(admin, 'backup.create')) &&
      !(await serverCan(admin, 'settings.update'))
    ) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    const supabase = createServiceRoleClient()
    const result = await testDriveUpload(
      supabase,
      admin.environment,
      admin.organizationId,
      admin.userId
    )

    await logAccessAudit({
      action: 'BACKUP_DRIVE_TEST',
      resource: 'backup_google_drive',
      actorId: admin.userId,
      environment: admin.environment,
      organizationId: admin.organizationId || null,
      ok: Boolean(result?.ok),
      meta: { endpoint: 'google/test' },
    })

    return NextResponse.json(result, {
      status: result.ok ? 200 : 502,
      headers: { 'Cache-Control': 'no-store' },
    })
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
      { error: error?.message || 'Falha ao testar o Google Drive.' },
      { status: 500 }
    )
  }
}
