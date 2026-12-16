import { NextResponse } from 'next/server'
import { retryAcervoSave } from '@/lib/documents/batch'
import { documentErrorResponse, jsonFail, requireDocumentRoute } from '@/lib/documents/http'

export const runtime = 'nodejs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Reenvia ao Acervo um documento gerado pendente. Idempotente: chamar de
 * novo depois de salvo devolve o arquivo existente, sem duplicar.
 * -> item no mesmo formato de um resultado do lote.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requireDocumentRoute(request, {
      permission: 'doc_generation.create',
      rateKey: 'retry-acervo',
      rateMax: 30,
    })
    if ('response' in gate) return gate.response

    const { id } = await params
    if (!UUID_RE.test(id)) return jsonFail('Documento inválido.')

    const result = await retryAcervoSave(gate.ctx, id)
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    const response = documentErrorResponse(error)
    if (response) return response
    console.error('[documents/retry-acervo]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao reenviar o documento ao Acervo.', 500)
  }
}
