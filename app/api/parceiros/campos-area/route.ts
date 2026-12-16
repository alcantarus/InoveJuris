import { criarCampoArea, editarCampoArea } from '@/lib/cofre/server'
import { PartnerError } from '@/lib/parceiros/server'
import { handleError, json, readBody, requirePermission } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Campos personalizados por área: criar/editar escolhendo ÁREA + NÍVEL DE
 * CUIDADO (Normal/Sensível/Cofre). O campo nasce na seção da área na ficha.
 * Cofre/sensível nunca viram variável de documento (bloqueio no servidor).
 */
export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('clients.read')
    const body = await readBody(request)
    if (body.action === 'create') {
      const result = await criarCampoArea(ctx, {
        areaCode: String(body.area_code || ''),
        label: String(body.label || ''),
        nivel: body.nivel,
        fieldType: typeof body.field_type === 'string' ? body.field_type : undefined,
        isDocumentVariable: body.is_document_variable === true,
      })
      return json({ success: true, ...result }, 201)
    }
    if (body.action === 'update') {
      const defId = Number(body.def_id)
      if (!Number.isInteger(defId) || defId <= 0) throw new PartnerError('Campo inválido.', 400)
      const result = await editarCampoArea(ctx, defId, {
        label: typeof body.label === 'string' ? body.label : undefined,
        nivel: body.nivel,
        isDocumentVariable: typeof body.is_document_variable === 'boolean' ? body.is_document_variable : undefined,
        confirmWarnings: body.confirm_warnings === true,
      })
      return json({ success: result.ok, ...result }, result.ok ? 200 : 409)
    }
    throw new PartnerError('Ação inválida.', 400)
  } catch (error) {
    return handleError(error)
  }
}
