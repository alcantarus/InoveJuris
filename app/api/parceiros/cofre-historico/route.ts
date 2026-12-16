import { historicoCofre } from '@/lib/cofre/server'
import { handleError, json, requirePermission } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET ?client_id=&actor_id=&area_code=&action= — quem revelou, quando, qual cliente. */
export async function GET(request: Request) {
  try {
    const ctx = await requirePermission('clients.read')
    const url = new URL(request.url)
    const num = (name: string) => {
      const n = Number(url.searchParams.get(name))
      return Number.isInteger(n) && n > 0 ? n : undefined
    }
    const result = await historicoCofre(ctx, {
      clientId: num('client_id'),
      actorId: num('actor_id'),
      areaCode: url.searchParams.get('area_code') || undefined,
      action: url.searchParams.get('action') || undefined,
      limit: num('limit'),
    })
    return json({ success: true, ...result })
  } catch (error) {
    return handleError(error)
  }
}
