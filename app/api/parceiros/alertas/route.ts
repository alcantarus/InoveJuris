import { listPartnerAlerts } from '@/lib/parceiros/server'
import { handleError, json, requirePermission } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET — alertas 16/18, menor sem responsável/nascimento (F5, sem cron). */
export async function GET() {
  try {
    const ctx = await requirePermission('clients.read')
    const data = await listPartnerAlerts(ctx)
    return json({ success: true, data })
  } catch (error) {
    return handleError(error)
  }
}
