import { NextResponse } from 'next/server'
import {
  authErrorResponse,
  requireSessionContext,
  requireSuperadminContext,
  serverCan,
} from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { normalizeSearchText } from '@/lib/utils'
import {
  CATALOGO_CODIGO_RE,
  UUID_RE,
  isAuthorizedSuperadmin,
  mapearErroRpc,
  normalizarCodigo,
  normalizarTexto,
} from '@/lib/multiarea'
import { requireSameOrigin } from '@/lib/same-origin'
import { getClientIp, rateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'

const PROJECAO =
  'id, code, name, description, state, display_order, deactivated_at, deactivation_reason, created_at, updated_at'
const ACOES = new Set(['list', 'create', 'update', 'deactivate'])

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

/**
 * Catalogo central de areas de atuacao.
 *
 * Leitura: settings.read ou users.read (dado de referencia global; a policy do
 * banco tambem permite SELECT a authenticated).
 * Escrita: superadmin AUTORIZADO (is_superadmin + id estavel 1/2); a RPC 004
 * repete a checagem no banco. Codigo interno e imutavel (nao ha parametro).
 */
export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    if (!ACOES.has(action)) return fail('Ação inválida.')
    if (action !== 'list') {
      const rl = rateLimit(`multiarea-catalogo:${getClientIp(request)}`, 60, 10 * 60 * 1000)
      if (!rl.ok) return fail('Muitas alterações em pouco tempo. Aguarde alguns minutos.', 429)
    }

    if (action === 'list') {
      const ctx = await requireSessionContext()
      const podeLer = (await serverCan(ctx, 'settings.read')) || (await serverCan(ctx, 'users.read'))
      if (!podeLer) return fail('Acesso negado.', 403)

      const limit = Math.min(Math.max(Math.trunc(Number(body.limit)) || 100, 1), 200)
      const offset = Math.max(Math.trunc(Number(body.offset)) || 0, 0)
      const busca = normalizarTexto(body.search)

      const client = createServiceRoleClient()
      const { data, error } = await client
        .from('legal_area_catalog')
        .select(PROJECAO)
        .order('display_order', { ascending: true })
        .order('name', { ascending: true })
        .limit(500)
      if (error) return fail('Não foi possível listar as áreas de atuação.', 500)

      const termo = normalizeSearchText(busca)
      const filtrados = (data || []).filter(
        (item: any) =>
          !termo ||
          normalizeSearchText(String(item.name || '')).includes(termo) ||
          String(item.code || '').includes(busca.toLowerCase())
      )
      return NextResponse.json({
        success: true,
        items: filtrados.slice(offset, offset + limit),
        total: filtrados.length,
        limit,
        offset,
      })
    }

    // Escritas: sessao + superadmin; depois a lista estavel de contas.
    const ctx = await requireSuperadminContext()
    if (!isAuthorizedSuperadmin(ctx.user)) {
      return fail('Somente os superadministradores autorizados podem alterar o catálogo.', 403)
    }
    const client = createServiceRoleClient()

    if (action === 'create') {
      const code = normalizarCodigo(body.code)
      const name = normalizarTexto(body.name)
      const description = normalizarTexto(body.description) || null
      const order = Number(body.display_order ?? 0)
      if (!CATALOGO_CODIGO_RE.test(code)) {
        return fail('Código inválido: use minúsculas, números e _ (3 a 63 caracteres).')
      }
      if (name.length < 2 || name.length > 80) return fail('Nome deve ter entre 2 e 80 caracteres.')
      if (description && description.length > 500) return fail('Descrição deve ter no máximo 500 caracteres.')
      if (!Number.isInteger(order) || order < 0 || order > 9999) {
        return fail('Ordem deve estar entre 0 e 9999.')
      }
      const { data, error } = await client.rpc('app_multiarea_catalog_create', {
        p_session_id: ctx.sessionId,
        p_environment: ctx.environment,
        p_code: code,
        p_name: name,
        p_description: description,
        p_display_order: order,
      })
      if (error) {
        const m = mapearErroRpc(error)
        return fail(m.message, m.status)
      }
      if (!data?.success) return fail('Não foi possível criar a área de atuação.')
      return NextResponse.json({ success: true, item: data }, { status: 201 })
    }

    const catalogId = typeof body.catalog_id === 'string' ? body.catalog_id.trim() : ''
    if (!UUID_RE.test(catalogId)) return fail('Item inválido.')

    if (action === 'update') {
      const name = normalizarTexto(body.name)
      const description = normalizarTexto(body.description) || null
      const order = Number(body.display_order ?? 0)
      if (name.length < 2 || name.length > 80) return fail('Nome deve ter entre 2 e 80 caracteres.')
      if (description && description.length > 500) return fail('Descrição deve ter no máximo 500 caracteres.')
      if (!Number.isInteger(order) || order < 0 || order > 9999) {
        return fail('Ordem deve estar entre 0 e 9999.')
      }
      const { data, error } = await client.rpc('app_multiarea_catalog_update', {
        p_session_id: ctx.sessionId,
        p_environment: ctx.environment,
        p_catalog_id: catalogId,
        p_name: name,
        p_description: description,
        p_display_order: order,
      })
      if (error) {
        const m = mapearErroRpc(error)
        return fail(m.message, m.status)
      }
      if (!data?.success) return fail('Não foi possível atualizar a área de atuação.')
      return NextResponse.json({ success: true, item: data })
    }

    // deactivate
    const reason = normalizarTexto(body.reason)
    if (reason.length < 5 || reason.length > 300) {
      return fail('Motivo da desativação deve ter entre 5 e 300 caracteres.')
    }
    const { data, error } = await client.rpc('app_multiarea_catalog_deactivate', {
      p_session_id: ctx.sessionId,
      p_environment: ctx.environment,
      p_catalog_id: catalogId,
      p_reason: reason,
    })
    if (error) {
      const m = mapearErroRpc(error)
      return fail(m.message, m.status)
    }
    if (!data?.success) return fail('Não foi possível desativar a área de atuação.')
    return NextResponse.json({ success: true, item: data })
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[multiarea/catalogo]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao processar a solicitação.', 500)
  }
}
