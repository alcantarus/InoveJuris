import { NextResponse } from 'next/server'
import { getSupabaseServer } from '@/lib/supabase-server'
import {
  AdminAuthError,
  authErrorResponse,
  requireSessionContext,
  serverCan,
} from '@/lib/server-auth'
import { isOrganizationAdmin } from '@/lib/org-admins'
import { requireSameOrigin } from '@/lib/same-origin'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import {
  sensitiveCeilingMessage,
  sensitiveSlugsAboveCeiling,
  sensitiveSlugsIn,
} from '@/lib/organizacao/sensitive-slugs'
import { decideSetExpiration } from '@/lib/organizacao/set-expiration'
import { safeErrorLabel } from '@/lib/safe-log'
import { logAccessAudit } from '@/lib/access-audit'
import { createServiceRoleClient } from '@/lib/supabase-service'
import {
  CATALOGO_SLUGS,
  MINOR_SLUG,
  acessoConfere,
  diffAcesso,
  divergenciaAcesso,
  fraseDivergenciaAcesso,
  excecoesExplicitas,
  efetivoDoMembro,
  slugsCofreDoCatalogo,
  slugsCofreFaltantes,
  slugsGoogleDoCatalogo,
  slugsGoogleFaltantes,
} from '@/lib/organizacao/acessos-logic'

export const runtime = 'nodejs'

const READ_ACTIONS = new Set([
  'companies',
  'people_companies',
  'profiles',
  'access',
  'preview',
  'history',
])
const WRITE_ACTIONS = new Set([
  'save_company',
  'save_profile',
  'link_member',
  'set_member_profile',
  'set_access',
  'replace_access',
  'apply_access_many',
  'set_expiration',
])

function fail(error: string, status = 400) {
  return NextResponse.json({ success: false, error }, { status })
}

function asUuid(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null
}

function asId(value: unknown): number | null {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

function asKeys(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  // Cadastro de menor (D4 pendente): nunca concedido por este módulo.
  return value.filter(
    (k): k is string =>
      typeof k === 'string' && k.length > 0 && k.length <= 120 && k !== MINOR_SLUG
  )
}

/** Ambiente da organização alvo (demo = homologação), sempre explícito. */
async function organizationEnvironment(
  organizationId: string
): Promise<'production' | 'test' | null> {
  try {
    const service = createServiceRoleClient()
    const { data, error } = await service
      .from('organizations')
      .select('id, is_demo')
      .eq('id', organizationId)
      .maybeSingle()
    if (error || !data) return null
    return data.is_demo ? 'test' : 'production'
  } catch {
    return null
  }
}

async function callRpc(name: string, args: Record<string, unknown>, ctx: { environment: 'production' | 'test'; organizationId: string | null }) {
  const supabase = await getSupabaseServer(ctx)
  const { data, error } = await supabase.rpc(name, args)
  if (error) {
    console.error(`[organization/unified] ${name} rpc error`, safeErrorLabel(error))
    return { data: null, failure: fail(error.message || `Não foi possível concluir (${name}).`, 500) }
  }
  if (!data?.success) return { data, failure: fail(data?.error || 'Acesso negado.', 403) }
  return { data, failure: null }
}

export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request)
    if (originError) return originError
    const context = await requireSessionContext()
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    const sessionId = context.sessionId
    const audit = (
      actionName: string,
      organizationId: string | null,
      environment: string | null,
      meta: Record<string, unknown>,
      ok = true
    ) =>
      logAccessAudit({
        action: actionName,
        resource: 'organization_access',
        resourceId: organizationId,
        actorId: context.userId,
        environment: environment || context.environment,
        organizationId,
        ok,
        meta,
      })

    /**
     * A8: teto de concessão — ninguém concede slug sensível (vault.*,
     * members.manage, backup.*, users.*, settings.update, audit.delete)
     * que não tem; superadmin é a exceção. Conferido na rota, antes da
     * RPC, para a contenção não morar só numa função sem definição aqui.
     */
    const ceilingFailure = async (requested: string[]) => {
      const sensitive = sensitiveSlugsIn(requested)
      if (sensitive.length === 0) return null
      const actorSlugs: string[] = []
      if (context.user?.is_superadmin !== true) {
        for (const slug of sensitive) {
          if (await serverCan(context, slug)) actorSlugs.push(slug)
        }
      }
      const blocked = sensitiveSlugsAboveCeiling({
        requested: sensitive,
        actorSlugs,
        isSuperadmin: context.user?.is_superadmin === true,
      })
      return blocked.length ? fail(sensitiveCeilingMessage(blocked), 403) : null
    }

    /** Slugs de um perfil do banco, para o teto valer também via perfil. */
    const profileSlugs = async (roleId: number): Promise<string[] | null> => {
      try {
        const service = createServiceRoleClient()
        const { data, error } = await service
          .from('role_permissions')
          .select('permissions(slug)')
          .eq('role_id', roleId)
        if (error) return null
        return (data ?? [])
          .map((row: any) => row?.permissions?.slug)
          .filter((slug: unknown): slug is string => typeof slug === 'string')
      } catch {
        return null
      }
    }

    if (!READ_ACTIONS.has(action) && !WRITE_ACTIONS.has(action)) {
      return fail('Ação inválida.')
    }

    if (WRITE_ACTIONS.has(action)) {
      const rl = rateLimit(
        `organization-unified:${context.userId}:${getClientIp(request)}`,
        60,
        10 * 60 * 1000
      )
      if (!rl.ok) return fail('Muitas alterações em pouco tempo. Aguarde alguns minutos.', 429)
    }

    // Escritórios: criar/editar é restrito às contas explícitas de
    // `lib/org-admins.ts` (o banco repete a checagem). `members.manage`
    // continua valendo para as demais ações de escrita.
    if (action === 'save_company') {
      if (!isOrganizationAdmin({ id: context.userId, is_superadmin: context.user?.is_superadmin })) {
        return fail('Acesso negado.', 403)
      }
    } else if (action !== 'set_expiration') {
      // set_expiration NÃO usa a permissão da organização ativa da sessão:
      // a checagem é vínculo do ator + members.manage na organização ALVO
      // (A1), feita no bloco da ação. As demais ações seguem como estavam.
      const requiredSlug = WRITE_ACTIONS.has(action) ? 'members.manage' : 'users.read'
      if (!(await serverCan(context, requiredSlug))) {
        return fail('Acesso negado.', 403)
      }
    }

    if (action === 'companies') {
      const r = await callRpc('app_unified_companies', { p_session_id: sessionId }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, organizations: r.data?.organizations || [] })
    }

    if (action === 'save_company') {
      const id = body.id == null || body.id === '' ? null : asUuid(body.id)
      if (body.id != null && body.id !== '' && !id) return fail('Escritório inválido.')
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      if (!name) return fail('Nome do escritório é obrigatório.')
      const r = await callRpc('app_unified_save_company', {
        p_session_id: sessionId,
        p_id: id,
        p_name: name,
        p_is_demo: Boolean(body.is_demo),
        p_documento: typeof body.documento === 'string' ? body.documento.trim() : null,
        p_cidade: typeof body.cidade === 'string' ? body.cidade.trim() : null,
        p_uf: typeof body.uf === 'string' ? body.uf.trim() : null,
      }, context)
      if (r.failure) return r.failure
      const companyId = r.data?.id ?? r.data?.company?.id ?? null
      return NextResponse.json({ success: true, id: companyId, company: r.data?.company })
    }

    if (action === 'people_companies') {
      const r = await callRpc('app_unified_people_companies', { p_session_id: sessionId }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, links: r.data?.links || [] })
    }

    if (action === 'profiles') {
      const r = await callRpc('app_unified_profiles', { p_session_id: sessionId }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, profiles: r.data?.profiles || [] })
    }

    if (action === 'save_profile') {
      const id = body.id == null || body.id === '' ? null : asId(body.id)
      if (body.id != null && body.id !== '' && !id) return fail('Perfil inválido.')
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      if (!name) return fail('Nome do perfil é obrigatório.')
      const environment = body.environment === 'test' ? 'test' : 'production'
      const ceiling = await ceilingFailure(asKeys(body.keys))
      if (ceiling) return ceiling
      const r = await callRpc('app_unified_save_profile', {
        p_session_id: sessionId,
        p_id: id,
        p_name: name,
        p_description: typeof body.description === 'string' ? body.description.trim() : '',
        p_environment: environment,
        p_keys: asKeys(body.keys),
      }, context)
      if (r.failure) return r.failure
      await audit('profile.save', null, environment, { profile_id: r.data?.id ?? null, name })
      const companyId = r.data?.id ?? r.data?.company?.id ?? null
      return NextResponse.json({ success: true, id: companyId, company: r.data?.company })
    }

    if (action === 'link_member') {
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      if (!organizationId || !userId) return fail('Pessoa ou escritório inválido.')
      const r = await callRpc('app_unified_link_member', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_organization_id: organizationId,
      }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, user_id: r.data?.user_id, organization_id: r.data?.organization_id })
    }

    if (action === 'access') {
      const organizationId = asUuid(body.organization_id)
      if (!organizationId) return fail('Escritório inválido.')
      const r = await callRpc('app_unified_access', {
        p_session_id: sessionId,
        p_organization_id: organizationId,
      }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, members: r.data?.members || [] })
    }

    if (action === 'set_member_profile') {
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      const roleId = asId(body.role_id)
      if (!organizationId || !userId || !roleId) return fail('Pessoa, escritório ou perfil inválido.')
      if (context.user?.is_superadmin !== true) {
        const slugs = await profileSlugs(roleId)
        if (slugs === null) {
          return fail('Não foi possível conferir os acessos do perfil. Nada foi aplicado.', 500)
        }
        const ceiling = await ceilingFailure(slugs)
        if (ceiling) return ceiling
      }
      const r = await callRpc('app_unified_set_member_profile', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_organization_id: organizationId,
        p_role_id: roleId,
      }, context)
      if (r.failure) return r.failure
      await audit(
        'access.set_profile',
        organizationId,
        await organizationEnvironment(organizationId),
        { user_id: userId, role_id: roleId }
      )
      return NextResponse.json({
        success: true,
        role_id: r.data?.role_id,
        role_key: r.data?.role_key,
        profile: r.data?.profile,
      })
    }

    if (action === 'set_access') {
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      if (!organizationId || !userId) return fail('Membro ou escritório inválido.')
      const ceiling = await ceilingFailure(asKeys(body.allow))
      if (ceiling) return ceiling
      const r = await callRpc('app_unified_set_access', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_organization_id: organizationId,
        p_allow: asKeys(body.allow),
        p_deny: asKeys(body.deny),
      }, context)
      if (r.failure) return r.failure
      await audit('access.set', organizationId, await organizationEnvironment(organizationId), {
        user_id: userId,
        allow: asKeys(body.allow),
        deny: asKeys(body.deny),
      })
      return NextResponse.json({ success: true, saved: r.data?.saved ?? 0 })
    }

    if (action === 'replace_access') {
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      if (!organizationId || !userId) return fail('Membro ou escritório inválido.')
      const ceiling = await ceilingFailure(asKeys(body.allow))
      if (ceiling) return ceiling
      const r = await callRpc('app_unified_replace_access', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_organization_id: organizationId,
        p_allow: asKeys(body.allow),
      }, context)
      if (r.failure) return r.failure
      await audit('access.replace', organizationId, await organizationEnvironment(organizationId), {
        user_id: userId,
        allow: asKeys(body.allow),
      })
      return NextResponse.json({ success: true, saved: r.data?.saved ?? 0, allow: r.data?.allow ?? [] })
    }

    if (action === 'apply_access_many') {
      // Aplica o mesmo alvo a uma ou várias pessoas, tudo-ou-nada POR PESSOA:
      // grava perfil (se houver) + exceções explícitas, relê o acesso efetivo
      // e confere slug a slug. Se algo falhar no meio, restaura o estado
      // anterior daquela pessoa e o relatório diz o que aconteceu com cada uma.
      const organizationId = asUuid(body.organization_id)
      const environment =
        body.environment === 'test' || body.environment === 'production'
          ? body.environment
          : null
      if (!organizationId || !environment) {
        return fail('Organização ou ambiente inválido. Confira onde você está mexendo.')
      }
      const realEnvironment = await organizationEnvironment(organizationId)
      if (!realEnvironment) return fail('Organização não encontrada.', 404)
      if (realEnvironment !== environment) {
        return fail(
          realEnvironment === 'test'
            ? 'Esta organização é de homologação; a tela estava em produção. Recarregue e confira.'
            : 'Esta organização é de produção; a tela estava em homologação. Recarregue e confira.'
        )
      }
      const alvo = asKeys(body.target_keys)
      const ceilingAlvo = await ceilingFailure(alvo)
      if (ceilingAlvo) return ceilingAlvo
      const roleId = body.role_id == null ? null : asId(body.role_id)
      const userIds = Array.isArray(body.user_ids)
        ? Array.from(new Set(body.user_ids.map((v: unknown) => asId(v)).filter((x: number | null): x is number => x != null)))
        : []
      if (roleId && context.user?.is_superadmin !== true) {
        const slugs = await profileSlugs(roleId)
        if (slugs === null) {
          return fail('Não foi possível conferir os acessos do perfil. Nada foi aplicado.', 500)
        }
        const ceilingPerfil = await ceilingFailure(slugs)
        if (ceilingPerfil) return ceilingPerfil
      }
      if (userIds.length === 0) return fail('Escolha ao menos uma pessoa.')
      if (userIds.length > 50) return fail('Aplique a no máximo 50 pessoas por vez.')
      // Cadeados do cofre (vault.<area>.*) são slugs dinâmicos do catálogo
      // GLOBAL de permissões: permissions.slug é único global
      // (permissions_slug_key) e environment/organization_id da linha são
      // só registro de origem. Filtrar o catálogo por organização/ambiente
      // escondia slugs criados em production ao liberar em homologação.
      // O isolamento continua na concessão: app_unified_set_access grava
      // por pessoa × organização, no ambiente da organização alvo conferido
      // acima — outra organização não ganha nada. Antes do SQL do cofre,
      // conceder cofre falha com causa legível em vez de fingir sucesso.
      const service = createServiceRoleClient()
      const { data: slugsCofreRows, error: slugsCofreError } = await service
        .from('permissions')
        .select('slug')
        .like('slug', 'vault.%')
      if (slugsCofreError) {
        return fail('Não foi possível conferir os cadeados do cofre. Nada foi aplicado.', 500)
      }
      // Conta Google do escritório: mesmo desenho dinâmico do cofre.
      // Fora do CATALOGO_SLUGS para nenhum nível de área conceder/revogar
      // junto; gerenciado aqui só se já existir no catálogo global.
      const { data: slugsGoogleRows, error: slugsGoogleError } = await service
        .from('permissions')
        .select('slug')
        .like('slug', 'integrations.google.%')
      if (slugsGoogleError) {
        return fail('Não foi possível conferir o cadeado da conta Google. Nada foi aplicado.', 500)
      }
      const slugsGoogleExistentes = slugsGoogleDoCatalogo(slugsGoogleRows)
      const googlePedidoSemSql = slugsGoogleFaltantes(alvo, slugsGoogleExistentes)
      if (googlePedidoSemSql.length) {
        return fail(
          'Conta Google aguardando SQL: os acessos ' +
          googlePedidoSemSql.join(', ') +
          ' ainda não existem no catálogo de permissões. Aplique ' +
          'docs/SQL-INTEGRACOES-GOOGLE-TENANT-FORWARD-20261217.sql no Supabase e tente de novo. ' +
          'Nada foi aplicado.'
        )
      }
      const slugsCofreExistentes = slugsCofreDoCatalogo(slugsCofreRows)
      const cofrePedidoSemSql = slugsCofreFaltantes(alvo, slugsCofreExistentes)
      if (cofrePedidoSemSql.length) {
        return fail(
          'Cofre por área aguardando SQL: os cadeados ' +
          cofrePedidoSemSql.join(', ') +
          ' ainda não existem no catálogo de permissões. Aplique ' +
          'docs/SQL-COFRE-POR-AREA-FORWARD-20261216.sql no Supabase e tente de novo. ' +
          'Nada foi aplicado.'
        )
      }
      const slugsDinamicos = [...slugsCofreExistentes, ...slugsGoogleExistentes]
      const { allow, deny } = excecoesExplicitas(alvo, slugsDinamicos)
      const catalogo = new Set([...CATALOGO_SLUGS, ...slugsDinamicos])

      const lerMembros = async () => {
        const r = await callRpc(
          'app_unified_access',
          { p_session_id: sessionId, p_organization_id: organizationId },
          context
        )
        if (r.failure) return null
        return (r.data?.members || []) as Array<{
          user_id: number
          role_id: number | null
          keys: string[]
          overrides: Array<{ key: string; allow: boolean }>
        }>
      }

      const antes = await lerMembros()
      if (!antes) return fail('Não foi possível ler o acesso atual para conferir.', 500)

      const resultados: Array<Record<string, unknown>> = []
      for (const userId of userIds) {
        const snapshot = antes.find((m) => Number(m.user_id) === userId)
        if (!snapshot) {
          resultados.push({ user_id: userId, ok: false, erro: 'Pessoa não é membro desta organização.' })
          continue
        }
        const atualGerenciado = efetivoDoMembro(snapshot).filter((k) => catalogo.has(k))
        const diff = diffAcesso(atualGerenciado, allow)
        let perfilTrocado = false
        try {
          if (roleId && roleId !== snapshot.role_id) {
            const r = await callRpc(
              'app_unified_set_member_profile',
              {
                p_session_id: sessionId,
                p_user_id: userId,
                p_organization_id: organizationId,
                p_role_id: roleId,
              },
              context
            )
            if (r.failure) throw new Error('Não foi possível trocar o perfil da pessoa.')
            perfilTrocado = true
          }
          const r = await callRpc(
            'app_unified_set_access',
            {
              p_session_id: sessionId,
              p_user_id: userId,
              p_organization_id: organizationId,
              p_allow: allow,
              p_deny: deny,
            },
            context
          )
          if (r.failure) throw new Error('Não foi possível gravar os acessos da pessoa.')

          // Conferência: relê e compara o efetivo gerenciado com o alvo,
          // slug a slug. Divergência nomeia os slugs (faltando/sobrando)
          // para diagnóstico — ex.: cadeado do cofre pedido em homologação
          // que a gravação não refletiu na leitura efetiva.
          const depois = await lerMembros()
          const gravado = depois?.find((m) => Number(m.user_id) === userId)
          const efetivo = efetivoDoMembro(gravado).filter((k) => catalogo.has(k))
          const divergencia = divergenciaAcesso(allow, efetivo)
          if (!acessoConfere(divergencia)) {
            const erro = new Error(
              'O acesso gravado não bateu com o conferido na tela (' +
                fraseDivergenciaAcesso(divergencia) +
                ').'
            ) as Error & { divergencia?: typeof divergencia }
            erro.divergencia = divergencia
            throw erro
          }
          await audit('access.apply', organizationId, environment, {
            user_id: userId,
            role_id: roleId,
            ganha: diff.ganha,
            perde: diff.perde,
            preset: typeof body.preset === 'string' ? body.preset : null,
          })
          resultados.push({
            user_id: userId,
            ok: true,
            ganha: diff.ganha.length,
            perde: diff.perde.length,
          })
        } catch (err) {
          // Restaura a pessoa: perfil anterior + exceções que reproduzem o
          // acesso efetivo anterior, e confere a restauração.
          let restaurado = false
          try {
            if (perfilTrocado && snapshot.role_id) {
              await callRpc(
                'app_unified_set_member_profile',
                {
                  p_session_id: sessionId,
                  p_user_id: userId,
                  p_organization_id: organizationId,
                  p_role_id: snapshot.role_id,
                },
                context
              )
            }
            const volta = excecoesExplicitas(atualGerenciado, slugsDinamicos)
            const r = await callRpc(
              'app_unified_set_access',
              {
                p_session_id: sessionId,
                p_user_id: userId,
                p_organization_id: organizationId,
                p_allow: volta.allow,
                p_deny: volta.deny,
              },
              context
            )
            if (!r.failure) {
              const conferido = await lerMembros()
              const membro = conferido?.find((m) => Number(m.user_id) === userId)
              const efetivo = efetivoDoMembro(membro).filter((k) => catalogo.has(k))
              restaurado = acessoConfere(divergenciaAcesso(atualGerenciado, efetivo))
            }
          } catch {
            restaurado = false
          }
          await audit(
            'access.apply_failed',
            organizationId,
            environment,
            {
              user_id: userId,
              restaurado,
              divergencia:
                (err as { divergencia?: unknown })?.divergencia ?? null,
            },
            false
          )
          resultados.push({
            user_id: userId,
            ok: false,
            restaurado,
            erro: err instanceof Error ? err.message : 'Falha ao aplicar.',
            ganha: diff.ganha.length,
            perde: diff.perde.length,
          })
        }
      }
      return NextResponse.json({ success: true, resultados })
    }

    if (action === 'set_expiration') {
      // Renovar / desativar o login de uma pessoa, com organização e ambiente
      // explícitos e retorno conferido (0 linhas = erro legível).
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      const environment =
        body.environment === 'test' || body.environment === 'production'
          ? body.environment
          : null
      if (!organizationId || !userId || !environment) {
        return fail('Pessoa, organização ou ambiente inválido.')
      }
      const realEnvironment = await organizationEnvironment(organizationId)
      if (!realEnvironment) return fail('Organização não encontrada.', 404)
      if (realEnvironment !== environment) {
        return fail('O ambiente não bate com a organização escolhida. Recarregue e confira.')
      }
      const expiration =
        body.expiration_date === null
          ? null
          : typeof body.expiration_date === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(body.expiration_date)
            ? body.expiration_date
            : undefined
      if (expiration === undefined) return fail('Data inválida.')

      const service = createServiceRoleClient()
      // A1: vínculo do ATOR e do alvo na organização alvo + members.manage
      // naquela organização; alvo superadmin só para ator superadmin.
      // Qualquer erro de consulta nega (fail-closed), nunca libera.
      const actorIsSuperadmin = context.user?.is_superadmin === true
      const [vinculos, alvo, permissao] = await Promise.all([
        service
          .from('user_organizations')
          .select('user_id')
          .eq('organization_id', organizationId)
          .eq('is_active', true)
          .in('user_id', [context.userId, userId]),
        service.from('users').select('id, is_superadmin').eq('id', userId).maybeSingle(),
        actorIsSuperadmin
          ? Promise.resolve({ data: true, error: null })
          : service.rpc('user_can_for', {
              p_user_id: context.userId,
              p_organization_id: organizationId,
              p_slug: 'members.manage',
            }),
      ])
      if (vinculos.error || alvo.error || permissao.error) {
        return fail('Não foi possível conferir o acesso. Tente de novo.', 503)
      }
      if (!alvo.data) return fail('Pessoa não encontrada.', 404)
      const membros = new Set((vinculos.data || []).map((v: any) => Number(v.user_id)))
      const decision = decideSetExpiration({
        actorIsSuperadmin,
        actorIsActiveMember: membros.has(context.userId),
        actorCanManageMembersInTargetOrg: permissao.data === true,
        targetIsActiveMember: membros.has(userId),
        targetIsSuperadmin: alvo.data.is_superadmin === true,
      })
      if (!decision.ok) return fail(decision.error, decision.status)
      const { data: atualizado, error } = await service
        .from('users')
        .update({ expiration_date: expiration })
        .eq('id', userId)
        .select('id, expiration_date')
      if (error) return fail('Não foi possível alterar a validade do acesso.', 500)
      if (!atualizado || atualizado.length === 0) {
        return fail('Nenhuma pessoa foi alterada. Recarregue a lista e tente de novo.', 404)
      }
      await audit('access.set_expiration', organizationId, environment, {
        user_id: userId,
        expiration_date: expiration,
      })
      return NextResponse.json({ success: true, expiration_date: expiration })
    }

    if (action === 'history') {
      // Histórico de mudanças de acesso desta organização neste ambiente.
      const organizationId = asUuid(body.organization_id)
      const environment =
        body.environment === 'test' || body.environment === 'production'
          ? body.environment
          : null
      if (!organizationId || !environment) return fail('Organização ou ambiente inválido.')
      const realEnvironment = await organizationEnvironment(organizationId)
      if (!realEnvironment) return fail('Organização não encontrada.', 404)
      if (realEnvironment !== environment) {
        return fail('O ambiente não bate com a organização escolhida. Recarregue e confira.')
      }
      const service = createServiceRoleClient()
      // A8: histórico só de organização da qual o ator é membro ativo
      // (superadmin à parte). Antes, users.read em qualquer organização
      // lia a auditoria de acesso de outra trocando o organization_id.
      if (context.user?.is_superadmin !== true) {
        const { data: vinculo, error: vinculoError } = await service
          .from('user_organizations')
          .select('id')
          .eq('user_id', context.userId)
          .eq('organization_id', organizationId)
          .eq('is_active', true)
          .maybeSingle()
        if (vinculoError || !vinculo) {
          return fail('Você não é membro desta organização.', 403)
        }
      }
      const { data, error } = await service
        .from('audit_logs')
        .select('action, new_data, performed_by, environment, created_at')
        .eq('table_name', 'organization_access')
        .eq('environment', environment)
        .eq('new_data->>organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(50)
      if (error) {
        return NextResponse.json({ success: true, historico: [], indisponivel: true })
      }
      return NextResponse.json({ success: true, historico: data || [] })
    }

    if (action === 'preview') {
      const organizationId = asUuid(body.organization_id)
      const userId = asId(body.user_id)
      if (!organizationId || !userId) return fail('Membro ou escritório inválido.')
      const r = await callRpc('app_unified_preview', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_organization_id: organizationId,
      }, context)
      if (r.failure) return r.failure
      return NextResponse.json({ success: true, keys: r.data?.keys || [] })
    }

    return fail('Ação inválida.')
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    if (error instanceof AdminAuthError) return fail(error.message, error.status)
    console.error('[organization/unified]', safeErrorLabel(error))
    return fail('Falha ao processar a solicitação.', 500)
  }
}
