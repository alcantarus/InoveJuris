import { NextResponse } from 'next/server'
import { generateBatch, parseBatchItems } from '@/lib/documents/batch'
import { documentErrorResponse, jsonFail, requireDocumentRoute } from '@/lib/documents/http'
import { serverCan } from '@/lib/server-auth'
import type { BatchFormat } from '@/lib/documents/service'

export const runtime = 'nodejs'

/**
 * Geracao em lote (modelos x clientes). Item com pendencia e bloqueado,
 * nao gera em branco. Limite de 100 itens por lote.
 * POST { items: [...], format: 'docx'|'pdf'|'both', saveToAcervo: boolean }
 * -> { batchId, results: [{ index, status, generatedDocumentId?, fileName?,
 * files, missingTags, error?, acervoStatus }] }
 */
export async function POST(request: Request) {
  try {
    const gate = await requireDocumentRoute(request, {
      permission: 'doc_generation.create',
      rateKey: 'generate-batch',
      rateMax: 10,
    })
    if ('response' in gate) return gate.response

    const body = await request.json().catch(() => ({}))
    const items = parseBatchItems(body)
    const format: BatchFormat =
      body.format === 'pdf' || body.format === 'both' ? body.format : 'docx'
    if (body.format !== undefined && !['docx', 'pdf', 'both'].includes(body.format)) {
      return jsonFail('Formato inválido. Use docx, pdf ou both.')
    }

    const result = await generateBatch(
      gate.ctx,
      {
        items,
        format,
        saveToAcervo: body.saveToAcervo === true,
      },
      {
        // Completar dado do cadastro na geração exige permissão de editar cliente.
        canEditClients: await serverCan(gate.ctx, 'clients.update'),
      }
    )
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    const response = documentErrorResponse(error)
    if (response) return response
    console.error('[documents/generate-batch]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao gerar os documentos.', 500)
  }
}
