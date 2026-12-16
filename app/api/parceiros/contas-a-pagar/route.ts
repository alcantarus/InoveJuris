import { createPartnerPayable } from '@/lib/parceiros/server'
import { handleError, json, readBody, requirePermission } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** POST { client_id, description, amount, due_date, category? } */
export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('clients.update')
    const body = await readBody(request)
    const data = await createPartnerPayable(ctx, body as any)
    return json({ success: true, data }, 201)
  } catch (error) {
    return handleError(error)
  }
}
