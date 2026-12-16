import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { persistCompletedClientData } from '@/lib/documents/complete-client-data'
import { prepareDocument } from '@/lib/documents/service'
import { DocumentTemplateError } from '@/lib/documents/types'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { getClientIp, rateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'

function intOrNull(value: unknown): number | null | undefined {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : undefined
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'string' && item.trim()) out[key] = item
  }
  return out
}

/**
 * "Confirmar e gravar no cadastro" grava no clique — não espera gerar.
 * Reusa exatamente a mesma regra da geração (lista branca de colunas, só
 * campo vazio ou correção do valor anterior confirmado, escopo
 * environment+organization, clients.update, retorno conferido, auditoria).
 */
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
    const limit = rateLimit(
      `documents:complete-client-data:${ctx.userId}:${getClientIp(request)}`,
      60,
      60_000
    )
    if (!limit.ok) {
      return NextResponse.json(
        { success: false, error: 'Muitas confirmacoes em pouco tempo. Aguarde um minuto.' },
        { status: 429 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const templateId = typeof body.templateId === 'string' ? body.templateId : ''
    const clientId = intOrNull(body.clientId)
    const secondClientId = intOrNull(body.secondClientId)
    const values = stringRecord(body.values)
    const replaceFrom = stringRecord(body.replaceFrom)
    if (!templateId || !clientId || secondClientId === undefined) {
      return NextResponse.json(
        { success: false, error: 'Modelo ou cliente invalido.' },
        { status: 400 }
      )
    }
    if (Object.keys(values).length === 0) {
      return NextResponse.json(
        { success: false, error: 'Nenhum valor para gravar.' },
        { status: 400 }
      )
    }

    // Prepara no mesmo escopo da geração: bindings do modelo publicado,
    // cliente/2º cliente/responsáveis resolvidos no servidor.
    const prepared = await prepareDocument(ctx, {
      templateId,
      clientId,
      secondClientId,
      manualValues: values,
      confirmedFields: Object.keys(values),
    })
    if (!prepared.client) {
      return NextResponse.json(
        { success: false, error: 'Cliente nao encontrado neste ambiente/organizacao.' },
        { status: 404 }
      )
    }

    const saved = await persistCompletedClientData({
      admin: createServiceRoleClient(),
      environment: prepared.environment,
      organizationId: prepared.organizationId,
      actorId: ctx.userId,
      canEditClients: await serverCan(ctx, 'clients.update'),
      bindings: prepared.bindings,
      manualValues: values,
      confirmedFields: Object.keys(values),
      replaceFrom,
      strictExisting: true,
      client: prepared.client,
      client2: prepared.client2,
      guardianClientIds: (prepared.representation?.vinculos ?? []).map(
        (vinculo) => vinculo.clientId
      ),
      templateId,
    })

    if (saved.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Nada foi gravado: o campo nao e gravavel no cadastro ou o cliente nao foi resolvido. Confira a ficha.',
        },
        { status: 422 }
      )
    }
    return NextResponse.json({ success: true, saved })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof DocumentTemplateError) {
      return NextResponse.json(
        { success: false, error: error.message, issues: error.issues },
        { status: 422 }
      )
    }
    console.error(
      '[documents/complete-client-data]',
      error instanceof Error ? error.message : 'erro'
    )
    return NextResponse.json(
      { success: false, error: 'Falha ao gravar no cadastro. Nada foi confirmado.' },
      { status: 500 }
    )
  }
}
