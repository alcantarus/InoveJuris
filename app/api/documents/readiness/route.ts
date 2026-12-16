import { NextResponse } from 'next/server'
import { checkReadiness, parseBatchItems } from '@/lib/documents/batch'
import { documentErrorResponse, jsonFail, requireDocumentRoute } from '@/lib/documents/http'

export const runtime = 'nodejs'

/**
 * Checklist pre-geracao do lote: pendencias, tags sem valor, nome sugerido
 * e situacao do menor/responsavel, sem gerar documento nenhum.
 * POST { items: [{ templateId, clientId, secondClientId?, processId?,
 * contractId?, productId?, lawyerId?, manualValues? }] }
 * -> { items: [{ index, ready, pendencies, missingTags,
 * fileNameSuggestion, minor? }] }
 */
export async function POST(request: Request) {
  try {
    const gate = await requireDocumentRoute(request, {
      permission: 'doc_generation.create',
      rateKey: 'readiness',
      rateMax: 60,
    })
    if ('response' in gate) return gate.response

    const body = await request.json().catch(() => ({}))
    const items = parseBatchItems(body)
    const result = await checkReadiness(gate.ctx, items)
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    const response = documentErrorResponse(error)
    if (response) return response
    console.error('[documents/readiness]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao conferir os documentos.', 500)
  }
}
