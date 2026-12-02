import { NextResponse } from 'next/server'
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import {
  createSmtpTransport,
  loadSmtpConfig,
  type ServerSmtpConfig,
} from '@/lib/smtp-config'

export const dynamic = 'force-dynamic'

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * O navegador pode mandar host/porta/usuario/senha para testar uma config
 * ainda nao salva. Quando a senha vem vazia, usamos a que ja esta no servidor.
 * A senha nunca e devolvida na resposta.
 */
export async function POST(request: Request) {
  try {
    const admin = await requireAdminContext('settings')

    if (!(await serverCan(admin, 'settings.update'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    const parsed: unknown = await request.json().catch(() => null)
    const body =
      parsed !== null && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : {}

    const supabase = createServiceRoleClient()
    const stored = await loadSmtpConfig(supabase, admin.environment, admin.organizationId)

    const port = Number(body.port)
    const config: ServerSmtpConfig = {
      host: text(body.host) || stored?.host || '',
      port: Number.isFinite(port) && port > 0 ? Math.trunc(port) : stored?.port || 587,
      user: text(body.user) || stored?.user || '',
      secure: body.secure === true || stored?.secure === true,
      from_email: text(body.from_email) || stored?.from_email || '',
      password: text(body.password) || stored?.password || '',
    }

    if (!config.host || !config.user || !config.password) {
      return NextResponse.json(
        {
          error:
            'Configuracoes incompletas. Preencha host, usuario e senha (ou salve a senha antes de testar).',
        },
        { status: 400 }
      )
    }

    const transporter = createSmtpTransport(config)
    await transporter.verify()

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized

    if (error instanceof ServiceRoleConfigError) {
      console.error('[settings/smtp/test]', error.message)
      return NextResponse.json(
        { error: 'Servidor sem configuracao de service role.' },
        { status: 503 }
      )
    }

    const message = error instanceof Error ? error.message : 'Falha ao conectar ao servidor SMTP'
    console.error('SMTP Connection Error:', message)

    return NextResponse.json({ error: message }, { status: 500 })
  }
}
