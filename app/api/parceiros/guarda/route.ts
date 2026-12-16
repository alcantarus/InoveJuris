import { createCustodyWaiver, evaluateCustodyForClient, PartnerError } from '@/lib/parceiros/server'
import { handleError, json, readBody, requirePermission } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET ?client_id=&scope=procuracao|contrato — regra D5 (contrato p/ Documentos). */
export async function GET(request: Request) {
  try {
    const ctx = await requirePermission('clients.read')
    const url = new URL(request.url)
    const clientId = Number(url.searchParams.get('client_id'))
    if (!Number.isInteger(clientId) || clientId <= 0) throw new PartnerError('client_id inválido.')
    const scope = url.searchParams.get('scope')
    const result = await evaluateCustodyForClient(
      ctx, clientId, scope === 'procuracao' || scope === 'contrato' ? scope : undefined,
    )
    return json({ success: true, ...result })
  } catch (error) {
    return handleError(error)
  }
}

/** POST { client_id, reason, scope?, valid_until? } — dispensa registrada. */
export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('clients.update')
    const body = await readBody(request)
    const data = await createCustodyWaiver(ctx, body as any)
    return json({ success: true, data }, 201)
  } catch (error) {
    return handleError(error)
  }
}
