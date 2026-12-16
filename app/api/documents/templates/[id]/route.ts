import { NextResponse } from 'next/server'
import { archiveOrDeleteTemplate } from '@/lib/documents/template-versions'
import { documentErrorResponse, jsonFail, requireDocumentRoute } from '@/lib/documents/http'

export const runtime = 'nodejs'

/**
 * Arquiva ou apaga o modelo, pela regra do servidor:
 * publicado/com documento gerado arquiva (histórico preservado, some da
 * geração); só rascunho nunca publicado apaga de verdade.
 */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireDocumentRoute(request, {
      permission: 'doc_templates.delete',
      rateKey: 'template-delete',
      rateMax: 20,
    })
    if ('response' in gate) return gate.response
    const { id } = await context.params
    const result = await archiveOrDeleteTemplate(gate.ctx, id)
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    const response = documentErrorResponse(error)
    if (response) return response
    console.error('[documents/templates/delete]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao arquivar/apagar o modelo.', 500)
  }
}
