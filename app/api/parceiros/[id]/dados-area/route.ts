import {
  getDadosPorArea, gravarValor, limparInssLegado, migrarInssLegado,
  registrarConsentimento, registrarCopia, removerValor, revelarValor,
} from '@/lib/cofre/server'
import { PartnerError } from '@/lib/parceiros/server'
import { handleError, json, parseId, readBody, requirePermission } from '../../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET — seções "Dados por Área" visíveis para esta pessoa (sem segredo). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission('clients.read')
    const { id } = await params
    const result = await getDadosPorArea(ctx, parseId(id))
    return json({ success: true, ...result })
  } catch (error) {
    return handleError(error)
  }
}

/**
 * POST { action, ... } — revelar exige confirm:true e fica auditado;
 * gravar cofre cifra no servidor. Escopo sempre da sessão.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission('clients.read')
    const { id } = await params
    const clientId = parseId(id)
    const body = await readBody(request)
    const alvo = {
      areaCode: String(body.area_code || ''),
      defId: body.def_id != null ? Number(body.def_id) : undefined,
      systemKey: typeof body.system_key === 'string' ? body.system_key : undefined,
    }
    switch (body.action) {
      case 'reveal':
        return json({ success: true, ...(await revelarValor(ctx, clientId, { ...alvo, confirm: body.confirm === true })) })
      case 'copy':
        return json({ success: true, ...(await registrarCopia(ctx, clientId, alvo)) })
      case 'set':
        return json({
          success: true,
          ...(await gravarValor(ctx, clientId, {
            ...alvo, valor: String(body.valor ?? ''),
            consentimentoConfirmado: body.consentimento_confirmado === true,
            consentimentoFonte: typeof body.consentimento_fonte === 'string' ? body.consentimento_fonte : undefined,
          })),
        })
      case 'remove':
        return json({ success: true, ...(await removerValor(ctx, clientId, { ...alvo, confirm: body.confirm === true })) })
      case 'consent':
        return json({
          success: true,
          ...(await registrarConsentimento(ctx, clientId, {
            ...alvo, fonte: typeof body.fonte === 'string' ? body.fonte : undefined,
          })),
        })
      case 'migrate_inss':
        return json({ success: true, ...(await migrarInssLegado(ctx, clientId)) })
      case 'clear_legacy_inss':
        return json({ success: true, ...(await limparInssLegado(ctx, clientId, { confirm: body.confirm === true })) })
      default:
        throw new PartnerError('Ação inválida.', 400)
    }
  } catch (error) {
    return handleError(error)
  }
}
