import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { analyzeTemplate } from '@/lib/documents/analyze'
import { DocumentTemplateError } from '@/lib/documents/types'
import { MAX_TEMPLATE_BYTES } from '@/lib/documents/zip'

export const runtime = 'nodejs'

/** Analisa um .docx enviado: valida, normaliza e extrai as tags. */
export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin')
    if (origin && origin !== new URL(request.url).origin) {
      return NextResponse.json({ success: false, error: 'Origem invalida.' }, { status: 403 })
    }

    const ctx = await requireSessionContext()
    if (!(await serverCan(ctx, 'doc_templates.create'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 })
    }

    const form = await request.formData().catch(() => null)
    const file = form?.get('file')

    if (!file || typeof file === 'string') {
      return NextResponse.json(
        { success: false, error: 'Envie o arquivo .docx no campo file.' },
        { status: 400 }
      )
    }
    if (file.size > MAX_TEMPLATE_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Arquivo maior que o limite de 10 MB.' },
        { status: 413 }
      )
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const analysis = analyzeTemplate(buffer)
    const hasErrors = analysis.issues.some((issue) => issue.level === 'error')

    return NextResponse.json(
      {
        success: !hasErrors,
        tags: analysis.tags,
        issues: analysis.issues,
        stats: analysis.stats,
      },
      { status: hasErrors ? 422 : 200 }
    )
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof DocumentTemplateError) {
      return NextResponse.json(
        { success: false, error: error.message, issues: error.issues },
        { status: 400 }
      )
    }
    console.error('[documents/templates/analyze]', error instanceof Error ? error.message : 'erro')
    return NextResponse.json({ success: false, error: 'Falha ao analisar o modelo.' }, { status: 500 })
  }
}
