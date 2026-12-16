import { getParceiro } from '@/lib/parceiros/server'
import { handleError, json, parseId, requirePermission } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission('clients.read')
    const { id } = await params
    const person = await getParceiro(ctx, parseId(id))
    return json({ success: true, data: person })
  } catch (error) {
    return handleError(error)
  }
}
