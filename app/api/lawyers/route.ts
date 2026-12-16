import { NextResponse } from 'next/server'
import { authErrorResponse, requireSessionContext, serverCan, type SessionContext } from '@/lib/server-auth'
import { createServiceRoleClient } from '@/lib/supabase-service'
import { readLimitedJson } from '@/lib/read-limited-json'
import { buildLawyerPayload, lawyerInScope, parseLawyerSaveInput, type LawyerSaveInput } from '@/lib/lawyers'
import { isSameOriginRequest } from '@/lib/same-origin'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { safeErrorLabel } from '@/lib/safe-log'

// Cadastro de advogados no servidor (16/12/2026).
//
// O nome do advogado mora no registro escopado (lawyers.name, com
// organization+environment). NUNCA gravar users.name aqui: o usuário de
// login é global, sem environment, e editar em homologação mudava o nome
// em produção (vazamento relatado em 16/12/2026). A gravação é com
// service_role, depois de conferir:
//   1. sessão válida (requireSessionContext);
//   2. permissão lawyers.read/create/update conforme a operação;
//   3. escopo organization+environment da sessão — nunca do corpo;
//   4. somente os campos do advogado (parseLawyerSaveInput ignora o resto);
//   5. retorno conferido linha a linha: 0 linhas é erro legível, não sucesso.

class LawyerError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

function handleError(error: unknown) {
  const auth = authErrorResponse(error)
  if (auth) return auth
  if (error instanceof LawyerError) return json({ success: false, error: error.message }, error.status)
  console.error('[api/lawyers]', safeErrorLabel(error))
  return json({ success: false, error: 'Erro interno ao salvar o advogado.' }, 500)
}

async function requireLawyerPermission(slug: string): Promise<SessionContext & { organizationId: string }> {
  const ctx = await requireSessionContext()
  if (!ctx.organizationId) {
    throw new LawyerError('Sua sessão não está vinculada a uma organização. Recarregue a página e tente de novo.', 403)
  }
  if (!(await serverCan(ctx, slug))) {
    throw new LawyerError('Você não tem permissão para esta ação em Advogados.', 403)
  }
  return ctx as SessionContext & { organizationId: string }
}

/** M3/M4: mutação só same-origin e com teto por IP. */
function guardLawyerMutation(request: Request) {
  if (!isSameOriginRequest(request)) throw new LawyerError('Origem inválida.', 403)
  const rl = rateLimit(`lawyers:${getClientIp(request)}`, 120, 10 * 60 * 1000)
  if (!rl.ok) throw new LawyerError('Muitas alterações em pouco tempo. Aguarde alguns minutos.', 429)
}

async function readBody(request: Request): Promise<unknown> {
  const parsed = await readLimitedJson(request, 32_000)
  if (!parsed.ok) {
    throw new LawyerError(parsed.reason === 'too_large' ? 'Solicitação excede o limite.' : 'JSON inválido.', parsed.reason === 'too_large' ? 413 : 400)
  }
  return parsed.value
}

/** Usuário vinculado pertence à organização da sessão? */
async function userInOrganization(db: any, userId: number, organizationId: string): Promise<boolean> {
  const { data: membership, error: membershipError } = await db
    .from('user_organizations')
    .select('user_id')
    .eq('user_id', userId)
    .eq('organization_id', organizationId)
    .eq('is_active', true)
    .maybeSingle()
  if (membershipError) throw membershipError
  if (membership) return true

  const { data: user, error: userError } = await db
    .from('users')
    .select('id, organization_id')
    .eq('id', userId)
    .maybeSingle()
  if (userError) throw userError
  return !!user && user.organization_id === organizationId
}

async function assertOabAvailable(
  db: any,
  ctx: SessionContext & { organizationId: string },
  input: LawyerSaveInput
) {
  let query = db
    .from('lawyers')
    .select('id, organization_id')
    .eq('environment', ctx.environment)
    .eq('oab_number', input.oabNumber)
    .eq('uf_oab', input.ufOab)
  if (input.id) query = query.neq('id', input.id)
  const { data, error } = await query
  if (error) throw error
  const conflict = (data || []).some(
    (row: any) => !row.organization_id || row.organization_id === ctx.organizationId
  )
  if (conflict) {
    throw new LawyerError('Esta combinação de número de OAB e UF já está cadastrada neste ambiente.', 409)
  }
}

export async function GET() {
  try {
    const ctx = await requireLawyerPermission('lawyers.read')
    const db = createServiceRoleClient()

    // M13: órfão (organization_id nulo) só aparece para superadmin;
    // para os demais, só advogados da organização da sessão.
    const isSuperadmin = ctx.user?.is_superadmin === true
    let lawyersQuery = db
      .from('lawyers')
      .select('*')
      .eq('environment', ctx.environment)
    lawyersQuery = isSuperadmin
      ? lawyersQuery.or(`organization_id.eq.${ctx.organizationId},organization_id.is.null`)
      : lawyersQuery.eq('organization_id', ctx.organizationId)
    const { data: lawyers, error: lawyersError } = await lawyersQuery
      .order('created_at', { ascending: false })
    if (lawyersError) throw lawyersError

    // Nome/e-mail dos vinculados e lista para vincular: só usuários da
    // organização da sessão (vínculo ativo ou organização padrão), nunca a
    // tabela users inteira como a tela fazia antes.
    const { data: memberships, error: membershipsError } = await db
      .from('user_organizations')
      .select('user_id')
      .eq('organization_id', ctx.organizationId)
      .eq('is_active', true)
    if (membershipsError) throw membershipsError

    const memberIds = new Set<number>((memberships || []).map((m: any) => Number(m.user_id)))
    const linkedIds = new Set<number>(
      (lawyers || []).map((l: any) => Number(l.user_id)).filter((id: number) => Number.isInteger(id) && id > 0)
    )
    const wantedIds = Array.from(new Set([...memberIds, ...linkedIds]))

    let users: any[] = []
    if (wantedIds.length) {
      const { data, error } = await db
        .from('users')
        .select('id, name, email, organization_id')
        .in('id', wantedIds)
        .order('name')
      if (error) throw error
      users = data || []
    }
    const { data: orgUsers, error: orgUsersError } = await db
      .from('users')
      .select('id, name, email, organization_id')
      .eq('organization_id', ctx.organizationId)
      .order('name')
    if (orgUsersError) throw orgUsersError
    for (const user of orgUsers || []) {
      if (!users.some((u) => Number(u.id) === Number(user.id))) users.push(user)
    }

    const byId = new Map(users.map((u) => [Number(u.id), u]))
    // M13: nome/e-mail do usuário vinculado só saem se ele pertence a esta
    // organização (vínculo ativo ou organização padrão). Vinculado de fora
    // (ex.: órfão legado) não vaza identidade para esta sessão.
    const inOrg = (u: any) => memberIds.has(Number(u.id)) || u.organization_id === ctx.organizationId
    const lawyersOut = (lawyers || []).map((lawyer: any) => {
      const linked = lawyer.user_id ? byId.get(Number(lawyer.user_id)) : null
      const linkedVisible = linked && inOrg(linked) ? linked : null
      return {
        ...lawyer,
        // Nome exibido: o do registro escopado. users.name só como reserva
        // para registro antigo sem nome próprio (antes do backfill) e só
        // quando o vinculado é desta organização.
        name: lawyer.name || (linkedVisible ? linkedVisible.name : lawyer.name),
        users: linkedVisible
          ? { name: linkedVisible.name, email: linkedVisible.email }
          : null,
      }
    })
    const selectableUsers = users
      .filter((u) => memberIds.has(Number(u.id)) || u.organization_id === ctx.organizationId)
      .map((u) => ({ id: u.id, name: u.name, email: u.email }))

    return json({ success: true, lawyers: lawyersOut, users: selectableUsers })
  } catch (error) {
    return handleError(error)
  }
}

export async function POST(request: Request) {
  try {
    guardLawyerMutation(request)
    const ctx = await requireLawyerPermission('lawyers.create')
    const parsed = parseLawyerSaveInput(await readBody(request), { requireId: false })
    if (!parsed.ok) throw new LawyerError(parsed.error, 400)
    const input = parsed.input
    const db = createServiceRoleClient()

    if (!input.isManual && input.userId) {
      if (!(await userInOrganization(db, input.userId, ctx.organizationId))) {
        throw new LawyerError('O usuário selecionado não pertence a esta organização.', 403)
      }
      const { data: existing, error } = await db
        .from('lawyers')
        .select('id')
        .eq('environment', ctx.environment)
        .eq('user_id', input.userId)
        .eq('organization_id', ctx.organizationId)
        .limit(1)
      if (error) throw error
      if (existing?.length) throw new LawyerError('Este usuário já está cadastrado como advogado.', 409)
    }
    await assertOabAvailable(db, ctx, input)

    const payload = {
      ...buildLawyerPayload(
        {
          user_id: input.userId ? String(input.userId) : undefined,
          name: input.name,
          is_manual: input.isManual,
          oab_number: input.oabNumber,
          uf_oab: input.ufOab,
          specialty: input.specialty,
          color_code: input.colorCode,
          is_partner: input.isPartner,
        },
        { organizationId: ctx.organizationId }
      ),
      environment: ctx.environment,
    }
    const { data: inserted, error } = await db.from('lawyers').insert([payload]).select('id')
    if (error) {
      if (/oab_number.*(?:key|unique)|lawyers_oab.*key/i.test(error.message || '')) {
        throw new LawyerError('Esta combinação de número de OAB e UF já está cadastrada neste ambiente.', 409)
      }
      throw error
    }
    if (!inserted?.length) {
      throw new LawyerError('O advogado não foi cadastrado: nenhum registro foi criado. Tente de novo.', 409)
    }
    return json({ success: true, id: inserted[0].id }, 201)
  } catch (error) {
    return handleError(error)
  }
}

export async function PUT(request: Request) {
  try {
    guardLawyerMutation(request)
    const ctx = await requireLawyerPermission('lawyers.update')
    const parsed = parseLawyerSaveInput(await readBody(request), { requireId: true })
    if (!parsed.ok) throw new LawyerError(parsed.error, 400)
    const input = parsed.input
    const db = createServiceRoleClient()

    const { data: existing, error: existingError } = await db
      .from('lawyers')
      .select('id, user_id, environment, organization_id')
      .eq('id', input.id)
      .maybeSingle()
    if (existingError) throw existingError
    if (!existing || !lawyerInScope(existing, { ...ctx, isSuperadmin: ctx.user?.is_superadmin === true })) {
      throw new LawyerError(
        'Nada foi atualizado: o registro não foi encontrado neste ambiente/organização. Recarregue a lista e tente de novo.',
        404
      )
    }

    // Vincular a outro usuário exige que ele seja desta organização; manter
    // o vínculo que já existe no escopo não exige vínculo novo.
    if (!input.isManual && input.userId && Number(existing.user_id) !== input.userId) {
      if (!(await userInOrganization(db, input.userId, ctx.organizationId))) {
        throw new LawyerError('O usuário selecionado não pertence a esta organização.', 403)
      }
    }
    await assertOabAvailable(db, ctx, input)

    const payload = buildLawyerPayload(
      {
        user_id: input.userId ? String(input.userId) : undefined,
        name: input.name,
        is_manual: input.isManual,
        oab_number: input.oabNumber,
        uf_oab: input.ufOab,
        specialty: input.specialty,
        color_code: input.colorCode,
        is_partner: input.isPartner,
      },
      // M13: edição nunca adota órfão — organization_id não entra no
      // payload; órfão editado por superadmin continua órfão até backfill.
      {}
    )
    let query = db
      .from('lawyers')
      .update(payload)
      .eq('id', input.id)
      .eq('environment', ctx.environment)
    query = existing.organization_id
      ? query.eq('organization_id', ctx.organizationId)
      : query.is('organization_id', null)
    const { data: updated, error } = await query.select('id, name, user_id, environment, organization_id')
    if (error) {
      if (/oab_number.*(?:key|unique)|lawyers_oab.*key/i.test(error.message || '')) {
        throw new LawyerError('Esta combinação de número de OAB e UF já está cadastrada neste ambiente.', 409)
      }
      throw error
    }
    if (!updated?.length) {
      throw new LawyerError(
        'Nada foi atualizado: o registro não foi encontrado neste ambiente/organização. Recarregue a lista e tente de novo.',
        409
      )
    }
    return json({ success: true, id: updated[0].id })
  } catch (error) {
    return handleError(error)
  }
}
