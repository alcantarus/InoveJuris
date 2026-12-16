import { NextResponse } from 'next/server'
import { createTemplateVersion, UUID_RE } from '@/lib/documents/template-versions'
import { documentErrorResponse, jsonFail, requireDocumentRoute } from '@/lib/documents/http'

export const runtime = 'nodejs'

const MAX_DOCX_BYTES = 15 * 1024 * 1024

/**
 * Salva nova versão rascunho a partir do arquivo Word enviado.
 * O servidor guarda o DOCX no Acervo (Documentos/Modelos) e cria a versão
 * + bindings — o upload antigo para o bucket "templates" não servia ao
 * motor, que exige o arquivo no Acervo.
 * POST multipart: file (.docx), bindings (JSON), editorContent (JSON, opcional)
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requireDocumentRoute(request, {
      permission: 'doc_templates.create',
      rateKey: 'template-upload',
      rateMax: 20,
    })
    if ('response' in gate) return gate.response

    const { id } = await params
    if (!UUID_RE.test(id)) return jsonFail('Modelo inválido.')

    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File) || file.size === 0) return jsonFail('Envie o arquivo Word do modelo.')
    if (file.size > MAX_DOCX_BYTES) return jsonFail('Arquivo grande demais (máximo 15 MB).')
    if (!/\.docx$/i.test(file.name)) return jsonFail('O modelo precisa ser um arquivo .docx.')

    const parseJsonField = (name: string): unknown => {
      const raw = form?.get(name)
      if (typeof raw !== 'string' || !raw.trim()) return undefined
      try {
        return JSON.parse(raw)
      } catch {
        return null
      }
    }
    const bindings = parseJsonField('bindings')
    if (bindings === null) return jsonFail('Vínculos de variáveis inválidos.')
    const editorContent = parseJsonField('editorContent')
    if (editorContent === null) return jsonFail('Conteúdo do editor inválido.')

    const buffer = Buffer.from(await file.arrayBuffer())
    const result = await createTemplateVersion(gate.ctx, {
      templateId: id,
      buffer,
      bindings,
      // Com arquivo enviado, o DOCX original manda; editorContent é só o
      // registro para reabrir no editor sem reler o Word (quando houver SQL).
      editorContentRecord: editorContent,
    })

    return NextResponse.json({ success: true, ...result }, { status: 201 })
  } catch (error) {
    const response = documentErrorResponse(error)
    if (response) return response
    console.error('[documents/templates/upload]', error instanceof Error ? error.message : 'erro')
    return jsonFail('Falha ao salvar a versão.', 500)
  }
}
