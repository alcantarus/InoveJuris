import { endRole, grantRole } from '@/lib/parceiros/server'
import { isPartnerRole } from '@/lib/parceiros/roles'
import { handleError, json, parseId, readBody, requirePermission } from '../../_shared'
import { PartnerError } from '@/lib/parceiros/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** POST { role, source? } — concede papel (ex.: responsável virar cliente). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission('clients.update')
    const { id } = await params
    const body = await readBody(request)
    if (!isPartnerRole(body.role)) throw new PartnerError('Papel inválido.')
    const result = await grantRole(ctx, parseId(id), body.role, body.source || 'manual')
    return json({ success: true, ...result })
  } catch (error) {
    return handleError(error)
  }
}

/** DELETE { role, reason? } — encerra vigência (nunca apaga; D6 bloqueia cliente ativo). */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission('clients.update')
    const { id } = await params
    const body = await readBody(request)
    if (!isPartnerRole(body.role)) throw new PartnerError('Papel inválido.')
    const result = await endRole(ctx, parseId(id), body.role, typeof body.reason === 'string' ? body.reason : null)
    return json({ success: true, ...result })
  } catch (error) {
    return handleError(error)
  }
}
