import { NextResponse } from 'next/server'
import { deleteGeneratedDocument } from '@/lib/documents/generated-removal'
import { documentErrorResponse, jsonFail, requireDocumentRoute } from '@/lib/documents/http'

export const runtime = 'nodejs'

/** Exclui só prévia/erro; documento emitido é registro e não apaga. */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireDocumentRoute(request, {
      permission: 'documents.delete',
      rateKey: 'generated-delete',
      rateMax: 20,
    })
    if ('response' in gate) return gate.response
    const { id } = await context.params
    const result = await deleteGeneratedDocument(gate.ctx, id)
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    const response = documentErrorResponse(error)
    if (response) return response
    console.error('[documents/generated/delete]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao excluir o documento.', 500)
  }
}
