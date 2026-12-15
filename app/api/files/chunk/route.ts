import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'

export const runtime = 'nodejs'

const MODULE_PERMISSION: Record<string, string> = {
  clientes: 'clients',
  documentos: 'documents',
  marketing: 'documents',
}

// 3 MB: múltiplo de 256 KB (exigência do Drive) e abaixo do limite de corpo.
const MAX_CHUNK = 3 * 1024 * 1024

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/**
 * Repassa um bloco do arquivo para a sessão resumível do Drive.
 *
 * Por que pelo servidor: o navegador não consegue ler a resposta do Google
 * (CORS), e o limite de corpo da Vercel impede mandar o arquivo inteiro.
 * A URL da sessão é validada por host/caminho para não virar SSRF.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireSessionContext()
    const form = await request.formData().catch(() => null)
    if (!form) return fail('Envio inválido.')

    const modulo = String(form.get('module') || '')
    const prefixo = MODULE_PERMISSION[modulo]
    if (!prefixo) return fail('Módulo inválido.')
    if (!(await serverCan(ctx, `${prefixo}.create`))) return fail('Acesso negado.', 403)

    const bloco = form.get('chunk')
    if (!(bloco instanceof File)) return fail('Bloco inválido.')
    if (bloco.size === 0 || bloco.size > MAX_CHUNK) return fail('Bloco fora do limite.')

    const inicio = Number(form.get('start'))
    const total = Number(form.get('total'))
    if (!Number.isInteger(inicio) || inicio < 0 || !Number.isInteger(total) || total <= 0) {
      return fail('Posição do bloco inválida.')
    }
    const fim = inicio + bloco.size - 1
    if (fim >= total) return fail('Bloco maior que o arquivo.')

    // Só aceita sessões legítimas do upload do Drive (evita SSRF).
    let alvo: URL
    try {
      alvo = new URL(String(form.get('upload_url') || ''))
    } catch {
      return fail('Sessão de envio inválida.')
    }
    if (
      alvo.protocol !== 'https:' ||
      alvo.hostname !== 'www.googleapis.com' ||
      !alvo.pathname.startsWith('/upload/drive/v3/files')
    ) {
      return fail('Sessão de envio inválida.')
    }

    const bytes = new Uint8Array(await bloco.arrayBuffer())
    const res = await fetch(alvo.toString(), {
      method: 'PUT',
      headers: {
        'Content-Length': String(bytes.length),
        'Content-Range': `bytes ${inicio}-${fim}/${total}`,
      },
      body: bytes,
    })

    // 308 = bloco aceito, faltam outros. 200/201 = arquivo concluído.
    if (res.status === 308) {
      return NextResponse.json({ success: true, done: false })
    }
    if (res.ok) {
      const meta: any = await res.json().catch(() => null)
      return NextResponse.json({ success: true, done: true, drive_file_id: meta?.id ?? null })
    }
    return fail('O Google recusou o bloco enviado.', 502)
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[files/chunk]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao enviar o bloco.', 500)
  }
}
