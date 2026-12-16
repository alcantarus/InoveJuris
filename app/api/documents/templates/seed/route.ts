import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { DOCX_MIME } from '@/lib/documents/render'
import { buildSeedDocx } from '@/lib/documents/seed'
import { DocumentTemplateError } from '@/lib/documents/types'

export const runtime = 'nodejs'

/** Gera e devolve um modelo-semente .docx a partir de um preset do catalogo. */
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

    const body = await request.json().catch(() => ({}))
    const preset = typeof body.preset === 'string' ? body.preset.trim() : ''
    const fields = Array.isArray(body.fields)
      ? body.fields.filter((field: unknown): field is string => typeof field === 'string')
      : []

    const { buffer, title } = buildSeedDocx({ preset, fields })
    const fileName = `${title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '_')}.docx`

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': DOCX_MIME,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof DocumentTemplateError) {
      return NextResponse.json(
        { success: false, error: error.message, issues: error.issues },
        { status: 400 }
      )
    }
    console.error('[documents/templates/seed]', error instanceof Error ? error.message : 'erro')
    return NextResponse.json({ success: false, error: 'Falha ao gerar o modelo-semente.' }, { status: 500 })
  }
}
