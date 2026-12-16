import { NextResponse } from 'next/server'
import {
  getTemplateVersion,
  replaceVersionBindings,
  UUID_RE,
} from '@/lib/documents/template-versions'
import { documentErrorResponse, jsonFail, requireDocumentRoute } from '@/lib/documents/http'

export const runtime = 'nodejs'

/**
 * Lê uma versão para editar sem reenviar o Word:
 * tags + bindings (catalog/fixed/manual) + conteúdo do editor quando salvo.
 * Sem editor_content (pré-SQL ou versão de Word), a tela baixa o DOCX em
 * ./download e relê localmente.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  try {
    const gate = await requireDocumentRoute(request, {
      permission: 'doc_templates.read',
      rateKey: 'template-version-read',
      rateMax: 60,
    })
    if ('response' in gate) return gate.response

    const { id, versionId } = await params
    if (!UUID_RE.test(id) || !UUID_RE.test(versionId)) return jsonFail('Modelo ou versão inválida.')

    const detail = await getTemplateVersion(gate.ctx, id, versionId)
    return NextResponse.json({ success: true, ...detail })
  } catch (error) {
    const response = documentErrorResponse(error)
    if (response) return response
    console.error('[documents/templates/version]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao ler a versão.', 500)
  }
}

/** Substitui os bindings de versão rascunho/em revisão (publicada é imutável). */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  try {
    const gate = await requireDocumentRoute(request, {
      permission: 'doc_templates.update',
      rateKey: 'template-version-bindings',
      rateMax: 30,
    })
    if ('response' in gate) return gate.response

    const { id, versionId } = await params
    if (!UUID_RE.test(id) || !UUID_RE.test(versionId)) return jsonFail('Modelo ou versão inválida.')

    const body = await request.json().catch(() => ({}))
    const result = await replaceVersionBindings(gate.ctx, id, versionId, body.bindings ?? body.tags)
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    const response = documentErrorResponse(error)
    if (response) return response
    console.error('[documents/templates/version]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao salvar as variáveis.', 500)
  }
}
