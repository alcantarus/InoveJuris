import { upsertSupplierProfile } from '@/lib/parceiros/server'
import { handleError, json, parseId, readBody, requirePermission } from '../../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** PUT — perfil do fornecedor (serviços, PIX/dados bancários). */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission('clients.update')
    const { id } = await params
    const body = await readBody(request)
    const data = await upsertSupplierProfile(ctx, parseId(id), body)
    return json({ success: true, data })
  } catch (error) {
    return handleError(error)
  }
}
