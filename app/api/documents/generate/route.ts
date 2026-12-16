import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { DOCX_MIME } from '@/lib/documents/render'
import { generateDocument } from '@/lib/documents/service'
import { DocumentTemplateError } from '@/lib/documents/types'
import { getClientIp, rateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'

const NOT_FOUND_CODES = new Set([
  'TEMPLATE_NOT_FOUND',
  'TEMPLATE_UNAVAILABLE',
  'CLIENT_NOT_FOUND',
  'PROCESS_NOT_FOUND',
  'CONTRACT_NOT_FOUND',
  'PRODUCT_NOT_FOUND',
  'LAWYER_NOT_FOUND',
])

function documentErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof DocumentTemplateError)) return null
  const code = error.issues[0]?.code ?? ''
  const status = NOT_FOUND_CODES.has(code)
    ? 404
    : code === 'ACERVO_NOT_CONFIGURED'
      ? 503
      : code === 'INTEGRITY_MISMATCH'
        ? 409
        : code === 'TEMPLATE_NOT_PUBLISHED' ||
            code.endsWith('_MISMATCH') ||
            code.endsWith('_UNLINKED') ||
            code === 'GUARDIAN_REQUIRED' ||
            code === 'GUARDIAN_CPF_MISSING'
          ? 422
          : 400
  return NextResponse.json(
    { success: false, error: error.message, issues: error.issues },
    { status }
  )
}

/** Inteiro positivo, null quando ausente, undefined quando invalido. */
function intOrNull(value: unknown): number | null | undefined {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : undefined
}

/** Gera o DOCX a partir de uma versao publicada do modelo. */
export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin')
    if (origin && origin !== new URL(request.url).origin) {
      return NextResponse.json({ success: false, error: 'Origem invalida.' }, { status: 403 })
    }

    const ctx = await requireSessionContext()
    if (!(await serverCan(ctx, 'doc_generation.create'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 })
    }

    const limit = rateLimit(`documents:generate:${ctx.userId}:${getClientIp(request)}`, 30, 60_000)
    if (!limit.ok) {
      const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000))
      return NextResponse.json(
        { success: false, error: 'Muitas geracoes em pouco tempo. Aguarde um minuto.' },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      )
    }

    const body = await request.json().catch(() => ({}))
    const clientId = intOrNull(body.clientId)
    const client2Id = intOrNull(body.secondClientId ?? body.client2Id)
    const processId = intOrNull(body.processId)
    const contractId = intOrNull(body.contractId)
    const productId = intOrNull(body.productId)
    const lawyerId = intOrNull(body.lawyerId)

    if (!clientId) {
      return NextResponse.json({ success: false, error: 'Cliente invalido.' }, { status: 400 })
    }
    if ([client2Id, processId, contractId, productId, lawyerId].some((id) => id === undefined)) {
      return NextResponse.json({ success: false, error: 'Identificador invalido.' }, { status: 400 })
    }

    const result = await generateDocument(ctx, {
      templateVersionId: String(body.templateVersionId || ''),
      clientId,
      client2Id,
      processId,
      contractId,
      productId,
      lawyerId,
      overrides: body.overrides,
      manualValues: body.manualValues,
      confirmedFields: Array.isArray(body.confirmedFields)
        ? body.confirmedFields.filter((field: unknown) => typeof field === 'string')
        : undefined,
      mode: body.mode === 'preview' ? 'preview' : 'final',
      // Salvamento automatico no Acervo pelo servidor (opcional; sem isso o
      // comportamento e o de sempre: devolve o DOCX e o historico registra).
      saveToAcervo: body.saveToAcervo === true,
      fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 160) : undefined,
    }, {
      // Completar dado do cadastro na geração exige permissão de editar cliente.
      canEditClients: await serverCan(ctx, 'clients.update'),
    })

    return new NextResponse(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        'Content-Type': DOCX_MIME,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
        'Cache-Control': 'private, no-store',
        'X-Document-Id': result.documentId,
        'X-Missing-Tags': result.missingTags.join(','),
        'X-Acervo-Status': result.acervoStatus ?? 'skipped',
        ...(result.files?.find((file) => file.acervoFileId)
          ? { 'X-Acervo-File-Id': String(result.files.find((file) => file.acervoFileId)?.acervoFileId) }
          : {}),
      },
    })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    const documentResponse = documentErrorResponse(error)
    if (documentResponse) return documentResponse
    console.error('[documents/generate]', error instanceof Error ? error.message : 'erro')
    return NextResponse.json({ success: false, error: 'Falha ao gerar o documento.' }, { status: 500 })
  }
}
