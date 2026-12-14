import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { UUID_RE, isAuthorizedSuperadmin, mapearErroRpc } from '@/lib/multiarea'

export const runtime = 'nodejs'

const ACOES = new Set([
  'sections', 'save_values', 'definitions',
  'definition_save', 'definition_activate', 'definition_retire',
  'definition_dependencies', 'definition_delete',
])

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

function inteiroPositivo(valor: unknown): number | null {
  const n = Number(valor)
  return Number.isInteger(n) && n > 0 ? n : null
}

function mapearErroValores(error: string | undefined): number {
  const msg = String(error || '')
  if (/autorizad|Acesso|Sessão|permiss/i.test(msg)) return 403
  if (/indispon|não encontrad/i.test(msg)) return 404
  return 400
}

/**
 * Clientes por area.
 *
 * - Leitura de secoes: clients.read + RPC app_client_area_sections (autoriza area,
 *   visibilidade do cliente e escopo da sessao no banco).
 * - Valores: clients.update + app_replace_client_area_fields (area + permissao).
 * - Definicoes: admin da organizacao, superadmin autorizado ou usuario com
 *   clients.fields.manage (a RPC decide o resto no banco).
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireSessionContext()
    if (!ctx.organizationId) return fail('Sessão sem organização ativa.', 403)
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    if (!ACOES.has(action)) return fail('Ação inválida.')

    const client = createServiceRoleClient()

    if (action === 'sections') {
      if (!(await serverCan(ctx, 'clients.read'))) return fail('Acesso negado.', 403)
      const clientId = inteiroPositivo(body.client_id)
      if (!clientId) return fail('Cliente inválido.')
      const { data, error } = await client.rpc('app_client_area_sections', {
        p_session_id: ctx.sessionId,
        p_environment: ctx.environment,
        p_client_id: clientId,
      })
      if (error) {
        const m = mapearErroRpc(error)
        return fail(m.message, m.status)
      }
      return NextResponse.json(data)
    }

    if (action === 'save_values') {
      if (!(await serverCan(ctx, 'clients.update'))) return fail('Acesso negado.', 403)
      const clientId = inteiroPositivo(body.client_id)
      const lawAreaId = inteiroPositivo(body.law_area_id)
      if (!clientId || !lawAreaId) return fail('Cliente ou área inválido.')
      const campos = Array.isArray(body.fields) ? body.fields : null
      if (!campos || campos.length === 0 || campos.length > 100) return fail('Campos inválidos.')
      const payload: Array<{ field_definition_id: string; values: unknown[] }> = []
      for (const item of campos) {
        const id = item && typeof item.field_definition_id === 'string' ? item.field_definition_id.trim() : ''
        if (!UUID_RE.test(id) || !Array.isArray(item.values) || item.values.length > 100) {
          return fail('Campos inválidos.')
        }
        payload.push({ field_definition_id: id, values: item.values })
      }
      const { data, error } = await client.rpc('app_replace_client_area_fields', {
        p_session_id: ctx.sessionId,
        p_client_id: clientId,
        p_law_area_id: lawAreaId,
        p_field_payload: payload,
      })
      if (error) {
        const m = mapearErroRpc(error)
        return fail(m.message, m.status)
      }
      if (!data?.success) return fail(data?.error || 'Não foi possível salvar os campos.', mapearErroValores(data?.error))
      return NextResponse.json({ success: true, saved_value_count: data.saved_value_count })
    }

    // Acoes de definicao.
    const podeTentar = isAuthorizedSuperadmin(ctx.user)
      || (await serverCan(ctx, 'members.manage'))
      || (await serverCan(ctx, 'clients.fields.manage'))
    if (!podeTentar) return fail('Acesso negado.', 403)

    if (action === 'definitions') {
      const lawAreaId = inteiroPositivo(body.law_area_id)
      const clientId = inteiroPositivo(body.client_id)
      if (!lawAreaId || !clientId) return fail('Cliente ou área inválido.')
      const { data: sections, error: sectionsError } = await client.rpc('app_client_area_sections', {
        p_session_id: ctx.sessionId,
        p_environment: ctx.environment,
        p_client_id: clientId,
      })
      if (sectionsError) {
        const m = mapearErroRpc(sectionsError)
        return fail(m.message, m.status)
      }
      const areaAutorizada = Array.isArray(sections?.sections)
        && sections.sections.some((section: { law_area_id?: number; can_manage_fields?: boolean }) =>
          section.law_area_id === lawAreaId && section.can_manage_fields === true)
      if (!areaAutorizada) return fail('Acesso negado.', 403)
      const { data, error } = await client
        .from('client_area_field_definitions')
        .select('id, field_key, label, value_type, cardinality, is_required, group_key, options, validation, searchable, search_mode, sensitivity, can_read, can_update, state, version, retired_at, retirement_reason, created_at, updated_at')
        .eq('organization_id', ctx.organizationId)
        .eq('environment', ctx.environment)
        .eq('law_area_id', lawAreaId)
        .order('label', { ascending: true })
        .limit(200)
      if (error) return fail('Não foi possível listar as definições.', 500)
      return NextResponse.json({ success: true, items: data || [] })
    }

    const definitionId = typeof body.definition_id === 'string' ? body.definition_id.trim() : ''
    if (action !== 'definition_save' && !UUID_RE.test(definitionId)) return fail('Definição inválida.')

    if (action === 'definition_save') {
      const lawAreaId = inteiroPositivo(body.law_area_id)
      if (!lawAreaId) return fail('Área inválida.')
      const fieldKey = typeof body.field_key === 'string' ? body.field_key.trim().toLowerCase() : ''
      const label = typeof body.label === 'string' ? body.label.trim() : ''
      if (!/^[a-z][a-z0-9_]{1,62}$/.test(fieldKey)) return fail('Chave do campo inválida.')
      if (!label || label.length > 120) return fail('Rótulo inválido.')
      if (body.definition_id != null && !UUID_RE.test(String(body.definition_id))) return fail('Definição inválida.')
      const { data, error } = await client.rpc('app_client_area_definition_save', {
        p_session_id: ctx.sessionId,
        p_environment: ctx.environment,
        p_definition_id: body.definition_id || null,
        p_law_area_id: lawAreaId,
        p_field_key: fieldKey,
        p_label: label,
        p_value_type: typeof body.value_type === 'string' ? body.value_type : 'text',
        p_cardinality: typeof body.cardinality === 'string' ? body.cardinality : 'single',
        p_is_required: body.is_required === true,
        p_options: Array.isArray(body.options) ? body.options : [],
        p_validation: body.validation && typeof body.validation === 'object' ? body.validation : {},
        p_searchable: body.searchable === true,
        p_search_mode: typeof body.search_mode === 'string' ? body.search_mode : null,
        p_sensitivity: typeof body.sensitivity === 'string' ? body.sensitivity : 'ordinary',
        p_can_read: body.can_read !== false,
        p_can_update: body.can_update !== false,
      })
      if (error) {
        const m = mapearErroRpc(error)
        return fail(m.message, m.status)
      }
      return NextResponse.json(data, { status: 201 })
    }

    if (action === 'definition_activate') {
      const { data, error } = await client.rpc('app_client_area_definition_activate', {
        p_session_id: ctx.sessionId, p_environment: ctx.environment, p_definition_id: definitionId,
      })
      if (error) { const m = mapearErroRpc(error); return fail(m.message, m.status) }
      return NextResponse.json(data)
    }

    if (action === 'definition_retire') {
      const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
      if (reason.length < 5 || reason.length > 300) return fail('Motivo da retirada deve ter entre 5 e 300 caracteres.')
      const { data, error } = await client.rpc('app_client_area_definition_retire', {
        p_session_id: ctx.sessionId, p_environment: ctx.environment,
        p_definition_id: definitionId, p_reason: reason,
      })
      if (error) { const m = mapearErroRpc(error); return fail(m.message, m.status) }
      return NextResponse.json(data)
    }

    if (action === 'definition_dependencies') {
      const { data, error } = await client.rpc('app_client_area_definition_dependencies', {
        p_session_id: ctx.sessionId, p_environment: ctx.environment, p_definition_id: definitionId,
      })
      if (error) { const m = mapearErroRpc(error); return fail(m.message, m.status) }
      return NextResponse.json(data)
    }

    // definition_delete
    const { data, error } = await client.rpc('app_client_area_definition_delete', {
      p_session_id: ctx.sessionId, p_environment: ctx.environment, p_definition_id: definitionId,
    })
    if (error) { const m = mapearErroRpc(error); return fail(m.message, m.status) }
    return NextResponse.json(data)
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    console.error('[clientes/areas]', error instanceof Error ? error.message : 'erro')
    return fail('Falha ao processar a solicitação.', 500)
  }
}
