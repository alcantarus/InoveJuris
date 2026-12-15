import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getSupabaseServer } from '@/lib/supabase-server'
import { UAParser } from 'ua-parser-js'
import { AppEnv } from '@/lib/env'
import { signSessionToken } from '@/lib/jwt'
import { resolveOrganizationId } from '@/lib/organization'
import { requireSessionContext, requireSuperadminContext, serverCan, authErrorResponse } from '@/lib/server-auth'
import { rateLimit, getClientIp } from '@/lib/rate-limit'
import { getMaintenanceState } from '@/lib/maintenance'

const isEnv = (value: unknown): value is AppEnv => value === 'production' || value === 'test'

function getIp(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return request.headers.get('x-real-ip') || 'Unknown'
}

/**
 * Política mínima de senha para criação/definição de credenciais.
 * Login continua aceitando senhas antigas (o usuário é quem digita a senha),
 * mas nenhuma senha nova fraca pode ser gravada.
 */
function isStrongPassword(value: string): boolean {
  return value.length >= 12 && /[A-Za-z]/.test(value) && /\d/.test(value)
}

function getReadableUserAgent(request: Request, supplied?: unknown) {
  const raw = typeof supplied === 'string' && supplied.trim() ? supplied : request.headers.get('user-agent') || 'Unknown'
  const parser = new UAParser(raw)
  const browser = parser.getBrowser()
  const os = parser.getOS()
  const device = parser.getDevice()

  if (browser.name && os.name) {
    const mobile = device.type === 'mobile' ? ' (Mobile)' : ''
    return `${browser.name} no ${os.name}${mobile}`.slice(0, 500)
  }

  return raw.slice(0, 500)
}

async function getAuthContext() {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get('session_id')?.value || null
  const cookieEnv = cookieStore.get('app_env')?.value
  const environment: AppEnv = isEnv(cookieEnv) ? cookieEnv : 'production'
  return { sessionId, environment }
}

/**
 * Autoriza uma acao administrativa pela chave CRUD (`user_can_for`),
 * sem confiar apenas na flag `canAccessUsers`.
 */
async function authorizeAction(slug: string): Promise<NextResponse | null> {
  try {
    const ctx = await requireSessionContext()
    if (!(await serverCan(ctx, slug))) return fail('Acesso negado.', 403)
    return null
  } catch (error) {
    return authErrorResponse(error) ?? fail('Erro interno de autenticação.', 500)
  }
}

function setAuthCookies(response: NextResponse, sessionId: string, environment: AppEnv) {
  const secure = process.env.NODE_ENV === 'production'
  const options = {
    httpOnly: true,
    secure,
    sameSite: 'lax' as const,
    path: '/',
  }

  // Sem maxAge/expires: ambas são cookies de sessão e morrem ao fechar o navegador.
  response.cookies.set('session_id', sessionId, options)
  response.cookies.set('app_env', environment, options)
}

function clearAuthCookies(response: NextResponse) {
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
  }
  response.cookies.set('session_id', '', { ...options, maxAge: 0 })
  response.cookies.set('app_env', '', { ...options, maxAge: 0 })
}

function fail(error: string, status = 400, code?: string) {
  return NextResponse.json({ success: false, error, ...(code ? { code } : {}) }, { status })
}

async function getUserForSession(supabaseClient: any, sessionId: string) {
  const { data: sessionRow, error: sessionRowError } = await supabaseClient
    .from('user_sessions')
    .select('user_id, organization_id')
    .eq('id', sessionId)
    .is('logout_at', null)
    .maybeSingle()

  if (sessionRowError || sessionRow?.user_id == null) return null

  const { data: userRow, error: userError } = await supabaseClient
    .from('users')
    .select('id, is_superadmin, organization_id')
    .eq('id', sessionRow.user_id)
    .maybeSingle()

  // A organizacao ativa da sessao e gravada por app_switch_organization, que
  // valida o vinculo no banco. Viaja separada de `organization_id` (org padrao
  // do usuario) para nao confundir as duas origens.
  return userError ? null : { ...userRow, session_organization_id: sessionRow.organization_id }
}

/**
 * Anexa o token de sessão Ã  resposta. Sem chave configurada, devolve o payload
 * original — a Fase A é opcional em tempo de execução.
 */
async function withSessionToken(
  payload: Record<string, any>,
  sessionId: string | null,
  environment: AppEnv,
  user: any,
  supabaseClient?: any
) {
  if (!sessionId || !user) return payload

  try {
    // O tenant do JWT segue o ambiente ativo, nao o vinculo fixo do usuario.
    // Em test, todos os sessoes usam a organizacao demo; em production,
    // usamos a organizacao do usuario validado.
    const organizationId = supabaseClient
      ? await resolveOrganizationId(supabaseClient, environment, user)
      : null

    const signed = await signSessionToken({
      userId: user.id,
      sessionId,
      environment,
      isSuperadmin: user.is_superadmin === true,
      organizationId,
    })
    if (!signed) return payload
    return { ...payload, token: signed.token, token_expires_at: signed.expiresAt }
  } catch (error) {
    console.error('[auth] Falha ao assinar token de sessao:', error)
    return payload
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}))
    const action = typeof body.action === 'string' ? body.action : ''
    const context = await getAuthContext()
    const supabase = await getSupabaseServer({ environment: context.environment })
    const ip = getIp(request)
    const userAgent = getReadableUserAgent(request, body.userAgent)

    // Rate limit best-effort (por instância) para reduzir brute force / abuso.
    if (action === 'authenticate' || action === 'login') {
      const rl = rateLimit(`auth:${action}:${getClientIp(request)}`, 20, 10 * 60 * 1000)
      if (!rl.ok) return fail('Muitas tentativas. Aguarde alguns minutos e tente novamente.', 429, 'RATE_LIMITED')
    }

    // ---- Autenticação: credenciais nunca são comparadas no cliente ----
    if (action === 'authenticate') {
      const email = typeof body.email === 'string' ? body.email : ''
      const password = typeof body.password === 'string' ? body.password : ''

      const { data, error } = await supabase.rpc('app_authenticate', {
        p_email: email,
        p_password: password,
        p_ip: ip,
        p_user_agent: userAgent,
      })

      if (error) return fail('Não foi possível validar as credenciais.', 500)
      if (!data?.success) return fail(data?.error || 'E-mail ou senha inválidos.', 401, typeof data?.code === 'string' ? data.code : undefined)

      // Modo de manutenção: bloqueia novos logins de usuários comuns.
      const maintenance = await getMaintenanceState(context.environment)
      if (maintenance.enabled && data.user?.is_superadmin !== true) {
        return fail(maintenance.message, 503, 'MAINTENANCE')
      }

      return NextResponse.json({
        success: true,
        user: data.user,
        challenge: data.challenge,
      })
    }

    // ---- Troca do challenge por uma sessão opaca ----
    if (action === 'login') {
      const environment = body.environment
      if (!isEnv(environment)) return fail('Ambiente inválido.')

      const challenge = typeof body.challenge === 'string' ? body.challenge : ''
      if (!challenge) return fail('Validação de login inválida.')

      const { data, error } = await supabase.rpc('app_complete_login', {
        p_challenge: challenge,
        p_environment: environment,
        p_ip: ip,
        p_user_agent: userAgent,
      })

      if (error) return fail('Não foi possível iniciar a sessão.', 500)
      if (!data?.success) {
        // MFA ativa: devolve o código e o challenge para a segunda etapa.
        return NextResponse.json(
          {
            success: false,
            error: data?.error || 'Não foi possível iniciar a sessão.',
            code: data?.code,
            challenge: data?.challenge,
          },
          { status: 403 }
        )
      }

      const response = NextResponse.json(
        await withSessionToken(
          { success: true, user: data.user },
          String(data.sessionId),
          environment,
          data.user,
          supabase
        )
      )
      setAuthCookies(response, String(data.sessionId), environment)
      return response
    }

    // ---- Validação server-side no carregamento da aplicação ----
        if (action === 'validate') {
      if (!context.sessionId) return NextResponse.json({ valid: false })

      let { data, error } = await supabase.rpc('app_validate_session', {
        p_session_id: context.sessionId,
        p_environment: context.environment,
      })
      let effectiveEnv = context.environment

      // Race na troca de ambiente: o cookie pode chegar com o env antigo
      // enquanto o DB j? foi atualizado (ou vice-versa). Revalida sem prender
      // ao env do cookie e sincroniza o cookie/JWT com o ambiente real.
      if (error || !data?.valid) {
        const retry = await supabase.rpc('app_validate_session', {
          p_session_id: context.sessionId,
          p_environment: null,
        })
        if (retry.error || !retry.data?.valid) return NextResponse.json({ valid: false })
        data = retry.data
        const env = retry.data?.user?.environment
        if (env === 'production' || env === 'test') effectiveEnv = env
      }

      // O payload da RPC nao traz a organizacao ativa da sessao. Buscamos o
      // usuario da sessao para assinar o JWT com a empresa corrente, mantendo
      // o payload original apenas para o cliente.
      const validateUser = await getUserForSession(supabase, context.sessionId)
      const response = NextResponse.json(
        await withSessionToken(
          { valid: true, user: data.user },
          context.sessionId,
          effectiveEnv,
          validateUser,
          supabase
        )
      )
      // Se houve diverg?ncia de env (race), corrige o cookie para o env real.
      if (effectiveEnv !== context.environment) {
        setAuthCookies(response, context.sessionId, effectiveEnv)
      }
      return response
    }

if (action === 'close_session') {
      if (context.sessionId) {
        await supabase.rpc('app_logout', { p_session_id: context.sessionId })
      }
      const response = NextResponse.json({ success: true })
      clearAuthCookies(response)
      return response
    }

        if (action === 'heartbeat') {
      if (!context.sessionId) {
        const response = NextResponse.json({ valid: false }, { status: 401 })
        clearAuthCookies(response)
        return response
      }

      let { data, error } = await supabase.rpc('app_heartbeat', {
        p_session_id: context.sessionId,
        p_environment: context.environment,
      })
      let effectiveEnv = context.environment

      // Race na troca de ambiente: cookie e DB podem divergir momentaneamente.
      // Revalida sem prender ao env do cookie para n?o derrubar sess?o v?lida.
      if (error || !data?.valid) {
        const retry = await supabase.rpc('app_heartbeat', {
          p_session_id: context.sessionId,
          p_environment: null,
        })
        if (retry.error || !retry.data?.valid) {
          const response = NextResponse.json({ valid: false }, { status: 401 })
          clearAuthCookies(response)
          return response
        }
        data = retry.data
        const env = retry.data?.user?.environment
        if (env === 'production' || env === 'test') effectiveEnv = env
      }

      // app_heartbeat devolve apenas { valid: true }. Buscamos o usuario da
      // sessao ja validada para renovar o JWT, inclusive o claim
      // organization_id, sem chamar app_validate_session (que regravaria
      // last_seen_at e falsificaria o contador de inatividade).
      const heartbeatUser = await getUserForSession(supabase, context.sessionId)

      const response = NextResponse.json(
        await withSessionToken(
          { valid: true },
          context.sessionId,
          effectiveEnv,
          heartbeatUser,
          supabase
        )
      )
      if (effectiveEnv !== context.environment) {
        setAuthCookies(response, context.sessionId, effectiveEnv)
      }
      return response
    }

if (action === 'logout') {
      if (context.sessionId) {
        await supabase.rpc('app_logout', { p_session_id: context.sessionId })
      }
      const response = NextResponse.json({ success: true })
      clearAuthCookies(response)
      return response
    }

    if (action === 'my_organizations') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const { data, error } = await supabase.rpc('app_my_organizations', {
        p_session_id: context.sessionId,
      })

      if (error) return fail('Não foi possível listar suas empresas.', 500)
      if (!data?.success) return fail(data?.error || 'Sessão inválida.', 403)
      return NextResponse.json({ success: true, organizations: data.organizations || [] })
    }

    if (action === 'switch_organization') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const organizationId = typeof body.organization_id === 'string' ? body.organization_id : ''
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      if (!UUID_RE.test(organizationId)) return fail('Empresa inválida.')

      const { data, error } = await supabase.rpc('app_switch_organization', {
        p_session_id: context.sessionId,
        p_organization_id: organizationId,
      })

      if (error) return fail('Não foi possível trocar de empresa.', 500)
      if (!data?.success) return fail(data?.error || 'Vínculo ativo não encontrado.', 403)

      // O ambiente acompanha a organização: demonstração => test. Sem isso o
      // JWT continua com o ambiente do login e o RLS recusa (42501) os dados
      // da organização para a qual o usuário acabou de trocar.
      const { data: orgAlvo } = await supabase
        .from('organizations')
        .select('is_demo')
        .eq('id', organizationId)
        .maybeSingle()
      const ambienteDaOrganizacao: 'production' | 'test' = orgAlvo?.is_demo ? 'test' : 'production'
      if (ambienteDaOrganizacao !== context.environment) {
        await supabase
          .from('user_sessions')
          .update({ environment: ambienteDaOrganizacao })
          .eq('id', context.sessionId)
      }

      // Reassina o JWT com a nova empresa ativa antes de qualquer consulta.
      const switchUser = await getUserForSession(supabase, context.sessionId)
      const response = NextResponse.json(
        await withSessionToken(
          { success: true, organization_id: data.organization_id },
          context.sessionId,
          ambienteDaOrganizacao,
          switchUser,
          supabase
        )
      )
      setAuthCookies(response, context.sessionId, context.environment)
      return response
    }

    if (action === 'switch_environment') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)
      if (!isEnv(body.environment)) return fail('Ambiente inválido.')

      const { data, error } = await supabase.rpc('app_switch_environment', {
        p_session_id: context.sessionId,
        p_environment: body.environment,
      })

      if (error) return fail('Não foi possível trocar de ambiente.', 500)
      if (!data?.success) return fail(data?.error || 'Não foi possível trocar de ambiente.', 403)

      // O cookie ja muda de ambiente; o JWT tambem precisa ser reassinado antes
      // do reload, para nenhuma consulta usar o tenant antigo.
      const switchUser = await getUserForSession(supabase, context.sessionId)
      const response = NextResponse.json(
        await withSessionToken(
          { success: true },
          context.sessionId,
          body.environment,
          switchUser,
          supabase
        )
      )
      setAuthCookies(response, context.sessionId, body.environment)
      return response
    }

    // ---- Administração de usuários (todas com sessão válida no servidor) ----
    if (action === 'admin_save_user') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const payload = body.payload && typeof body.payload === 'object' ? body.payload : {}
      const denied = await authorizeAction(payload.id ? 'users.update' : 'users.create')
      if (denied) return denied

      const newPassword = typeof payload.password === 'string' ? payload.password : ''
      if (newPassword && !isStrongPassword(newPassword)) {
        return fail('A senha deve ter ao menos 12 caracteres, incluindo letras e números.', 400)
      }

      if (payload.max_concurrent_sessions !== undefined) {
        const limite = Number(payload.max_concurrent_sessions)
        if (!Number.isInteger(limite) || limite < 1 || limite > 100) {
          return fail('Limite de sessões inválido (1 a 100).', 400)
        }
        payload.max_concurrent_sessions = limite
      }
      if (payload.is_shared_account !== undefined) {
        payload.is_shared_account = Boolean(payload.is_shared_account)
      }

      const { data, error } = await supabase.rpc('app_admin_save_user', {
        p_session_id: context.sessionId,
        p_payload: payload,
      })

      if (error) return fail('Acesso negado ou dados inválidos.', 403)
      if (!data?.success) return fail(data?.error || 'Não foi possível salvar o usuário.', 400)
      return NextResponse.json({ success: true, user: data.user })
    }

    if (action === 'admin_delete_user') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const denied = await authorizeAction('users.delete')
      if (denied) return denied

      const { data, error } = await supabase.rpc('app_admin_delete_user', {
        p_session_id: context.sessionId,
        p_user_id: body.userId,
      })

      if (error) return fail('Acesso negado.', 403)
      if (!data?.success) return fail(data?.error || 'Não foi possível excluir o usuário.', 400)
      return NextResponse.json({ success: true })
    }

    if (action === 'impersonate') {
      // Assumir outra conta é operação de suporte da plataforma: somente
      // superadministrador. O RPC também valida (defesa em profundidade).
      await requireSuperadminContext()

      const targetUserId = Number(body.targetUserId)
      if (!Number.isFinite(targetUserId) || targetUserId <= 0) {
        return fail('Usuário inválido.')
      }

      const { data, error } = await supabase.rpc('app_admin_impersonate', {
        p_session_id: context.sessionId,
        p_target_user_id: targetUserId,
        p_ip: ip,
        p_user_agent: userAgent,
      })

      if (error) return fail('Acesso negado.', 403)
      if (!data?.success) return fail(data?.error || 'Não foi possível assumir este usuário.', 400)
      return NextResponse.json({ success: true, user: data.user, challenge: data.challenge })
    }

    // ---- Logs e dispositivos confiáveis ----
    if (action === 'security_data') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const { data, error } = await supabase.rpc('app_get_security_data', {
        p_session_id: context.sessionId,
        p_environment: context.environment,
      })

      if (error) return fail('Acesso negado.', 403)
      return NextResponse.json({ success: true, data })
    }

    // ---- Central de Acessos v2 (multiambiente, trilha encadeada) ----
    if (action === 'access_center') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const toIso = (value: unknown) => {
        if (typeof value !== 'string' || !value) return null
        const parsed = new Date(value)
        return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
      }
      const limit = Number(body.limit)
      const offset = Number(body.offset)

      const { data, error } = await supabase.rpc('app_get_access_center', {
        p_session_id: context.sessionId,
        p_environment: isEnv(body.environment) ? body.environment : null,
        p_from: toIso(body.from),
        p_to: toIso(body.to),
        p_event_type: typeof body.eventType === 'string' && body.eventType ? body.eventType.slice(0, 80) : null,
        p_search: typeof body.search === 'string' && body.search.trim() ? body.search.trim().slice(0, 120) : null,
        p_limit: Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 200) : 100,
        p_offset: Number.isFinite(offset) ? Math.max(Math.trunc(offset), 0) : 0,
      })

      if (error) return fail('Não foi possível carregar a Central de Acessos.', 500)
      return NextResponse.json({ success: true, data })
    }

    if (action === 'verify_access_chain') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const limit = Number(body.limit)
      const { data, error } = await supabase.rpc('app_verify_access_chain', {
        p_session_id: context.sessionId,
        p_limit: Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 20000) : 5000,
      })

      if (error) return fail('Não foi possível verificar a integridade da trilha.', 500)
      return NextResponse.json({ success: true, data })
    }

    if (action === 'prune_access_events') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const days = Number(body.days)
      const { data, error } = await supabase.rpc('app_prune_access_events', {
        p_session_id: context.sessionId,
        p_days: Number.isFinite(days) ? Math.trunc(days) : 365,
      })

      if (error) return fail('Acesso negado ou retenção inválida.', 403)
      return NextResponse.json({ success: true, data })
    }

    if (action === 'admin_revoke_device') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)
      if (typeof body.deviceId !== 'string' || !body.deviceId) return fail('Dispositivo inválido.')

      const { error } = await supabase.rpc('app_admin_revoke_device', {
        p_session_id: context.sessionId,
        p_device_id: body.deviceId,
      })

      if (error) return fail('Acesso negado.', 403)
      return NextResponse.json({ success: true })
    }

    if (action === 'admin_terminate_session') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const { error } = await supabase.rpc('app_admin_terminate_session', {
        p_session_id: context.sessionId,
        p_target_session_id: body.targetSessionId,
      })

      if (error) return fail('Acesso negado.', 403)
      return NextResponse.json({ success: true })
    }

    if (action === 'admin_trust_device') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const { error } = await supabase.rpc('app_admin_trust_device', {
        p_session_id: context.sessionId,
        p_target_user_id: body.targetUserId,
        p_user_agent: body.userAgent || userAgent,
        p_ip: ip,
        p_environment: context.environment,
      })

      if (error) return fail('Acesso negado.', 403)
      return NextResponse.json({ success: true })
    }

    if (action === 'trusted_devices') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const { data, error } = await supabase.rpc('app_get_my_trusted_devices', {
        p_session_id: context.sessionId,
      })

      if (error) return fail('Sessão inválida.', 401)
      return NextResponse.json({ success: true, devices: data || [] })
    }

    if (action === 'remove_trusted_device') {
      if (!context.sessionId) return fail('Sessão inválida.', 401)

      const { error } = await supabase.rpc('app_remove_my_trusted_device', {
        p_session_id: context.sessionId,
        p_device_id: body.deviceId,
      })

      if (error) return fail('Não foi possível remover o dispositivo.', 400)
      return NextResponse.json({ success: true })
    }

    return fail('Ação inválida.')
  } catch (error) {
    const authResponse = authErrorResponse(error)
    if (authResponse) return authResponse
    return fail('Erro interno de autenticação.', 500)
  }
}

