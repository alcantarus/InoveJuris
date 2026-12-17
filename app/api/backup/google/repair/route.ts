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
import { repairDriveFolders } from '@/lib/google-drive'
import { logAccessAudit } from '@/lib/access-audit'

export const dynamic = 'force-dynamic'

/**
 * Consolida pastas duplicadas no Google Drive.
 *
 * Escolhe a `InoveJuris` mais antiga, move os arquivos das `Backups`
 * duplicadas para ela e remove as duplicatas vazias. Idempotente: pode ser
 * chamado mais de uma vez sem efeito colateral.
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
    const result = await repairDriveFolders(
      supabase,
      admin.environment,
      admin.organizationId,
      admin.userId
    )

    await logAccessAudit({
      action: 'BACKUP_DRIVE_REPAIR',
      resource: 'backup_google_drive',
      actorId: admin.userId,
      environment: admin.environment,
      organizationId: admin.organizationId || null,
      ok: Boolean((result as any)?.ok ?? true),
      meta: { endpoint: 'google/repair' },
    })

    return NextResponse.json(result, {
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
      { error: error?.message || 'Falha ao reparar as pastas do Drive.' },
      { status: 500 }
    )
  }
}
