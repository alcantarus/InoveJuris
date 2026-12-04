import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getSupabaseServer } from '@/lib/supabase-server'
import { UAParser } from 'ua-parser-js'
import { AppEnv } from '@/lib/env'
import { signSessionToken } from '@/lib/jwt'
import { resolveOrganizationId } from '@/lib/organization'
import { requireSessionContext, serverCan, authErrorResponse } from '@/lib/server-auth'
import { rateLimit, getClientIp } from '@/lib/rate-limit'

const isEnv = (value: unknown): value is AppEnv => value === 'production' || value === 'test'

function getIp(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return request.headers.get('x-real-ip') || 'Unknown'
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
 * Autoriza uma acao administrativa pela chave CRUD, sem confiar apenas na
 * flag `canAccessUsers`. Em producao a ponte ADMIN_WRITE_FLAG mantem o
 * comportamento por modulo; em homologacao vale o CRUD da empresa ativa.
 */
async function authorizeAction(slug: string): Promise<NextResponse | null> {
  try {
    const ctx = await requireSessionContext()
    if (!(await serverCan(ctx, slug))) return fail('Acesso negado.', 403)
    return null
  } catch (error) {
    return authErrorResponse(error) ?? fail('Erro interno de autenticaÃ§Ã£o.', 500)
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

  // Sem maxAge/expires: ambas sÃ£o cookies de sessÃ£o e morrem ao fechar o navegador.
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
 * Anexa o token de sessÃ£o Ã  resposta. Sem chave configurada, devolve o payload
 * original â€” a Fase A Ã© opcional em tempo de execuÃ§Ã£o.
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

    // ---- AutenticaÃ§Ã£o: credenciais nunca sÃ£o comparadas no cliente ----
    if (action === 'authenticate') {
      const email = typeof body.email === 'string' ? body.email : ''
      const password = typeof body.password === 'string' ? body.password : ''

      const { data, error } = await supabase.rpc('app_authenticate', {
        p_email: email,
        p_password: password,
        p_ip: ip,
        p_user_agent: userAgent,
      })

      if (error) return fail('NÃ£o foi possÃ­vel validar as credenciais.', 500)
      if (!data?.success) return fail(data?.error || 'E-mail ou senha invÃ¡lidos.', 401, typeof data?.code === 'string' ? data.code : undefined)

      return NextResponse.json({
        success: true,
        user: data.user,
        challenge: data.challenge,
      })
    }

    // ---- Troca do challenge por uma sessÃ£o opaca ----
    if (action === 'login') {
      const environment = body.environment
      if (!isEnv(environment)) return fail('Ambiente invÃ¡lido.')

      const challenge = typeof body.challenge === 'string' ? body.challenge : ''
      if (!challenge) return fail('ValidaÃ§Ã£o de login invÃ¡lida.')

      const { data, error } = await supabase.rpc('app_complete_login', {
        p_challenge: challenge,
        p_environment: environment,
        p_ip: ip,
        p_user_agent: userAgent,
      })

      if (error) return fail('NÃ£o foi possÃ­vel iniciar a sessÃ£o.', 500)
      if (!data?.success) return fail(data?.error || 'NÃ£o foi possÃ­vel iniciar a sessÃ£o.', 403)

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

    // ---- ValidaÃ§Ã£o server-side no carregamento da aplicaÃ§Ã£o ----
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
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)

      const { data, error } = await supabase.rpc('app_my_organizations', {
        p_session_id: context.sessionId,
      })

      if (error) return fail('NÃ£o foi possÃ­vel listar suas empresas.', 500)
      if (!data?.success) return fail(data?.error || 'SessÃ£o invÃ¡lida.', 403)
      return NextResponse.json({ success: true, organizations: data.organizations || [] })
    }

    if (action === 'switch_organization') {
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)

      const organizationId = typeof body.organization_id === 'string' ? body.organization_id : ''
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      if (!UUID_RE.test(organizationId)) return fail('Empresa invÃ¡lida.')

      const { data, error } = await supabase.rpc('app_switch_organization', {
        p_session_id: context.sessionId,
        p_organization_id: organizationId,
      })

      if (error) return fail('NÃ£o foi possÃ­vel trocar de empresa.', 500)
      if (!data?.success) return fail(data?.error || 'VÃ­nculo ativo nÃ£o encontrado.', 403)

      // Reassina o JWT com a nova empresa ativa antes de qualquer consulta.
      const switchUser = await getUserForSession(supabase, context.sessionId)
      const response = NextResponse.json(
        await withSessionToken(
          { success: true, organization_id: data.organization_id },
          context.sessionId,
          context.environment,
          switchUser,
          supabase
        )
      )
      setAuthCookies(response, context.sessionId, context.environment)
      return response
    }

    if (action === 'switch_environment') {
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)
      if (!isEnv(body.environment)) return fail('Ambiente invÃ¡lido.')

      const { data, error } = await supabase.rpc('app_switch_environment', {
        p_session_id: context.sessionId,
        p_environment: body.environment,
      })

      if (error) return fail('NÃ£o foi possÃ­vel trocar de ambiente.', 500)
      if (!data?.success) return fail(data?.error || 'NÃ£o foi possÃ­vel trocar de ambiente.', 403)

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

    // ---- AdministraÃ§Ã£o de usuÃ¡rios (todas com sessÃ£o vÃ¡lida no servidor) ----
    if (action === 'admin_save_user') {
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)

      const payload = body.payload && typeof body.payload === 'object' ? body.payload : {}
      const denied = await authorizeAction(payload.id ? 'users.update' : 'users.create')
      if (denied) return denied

      const { data, error } = await supabase.rpc('app_admin_save_user', {
        p_session_id: context.sessionId,
        p_payload: payload,
      })

      if (error) return fail('Acesso negado ou dados invÃ¡lidos.', 403)
      if (!data?.success) return fail(data?.error || 'NÃ£o foi possÃ­vel salvar o usuÃ¡rio.', 400)
      return NextResponse.json({ success: true, user: data.user })
    }

    if (action === 'admin_delete_user') {
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)

      const denied = await authorizeAction('users.delete')
      if (denied) return denied

      const { data, error } = await supabase.rpc('app_admin_delete_user', {
        p_session_id: context.sessionId,
        p_user_id: body.userId,
      })

      if (error) return fail('Acesso negado.', 403)
      if (!data?.success) return fail(data?.error || 'NÃ£o foi possÃ­vel excluir o usuÃ¡rio.', 400)
      return NextResponse.json({ success: true })
    }

    if (action === 'impersonate') {
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)

      const { data, error } = await supabase.rpc('app_admin_impersonate', {
        p_session_id: context.sessionId,
        p_target_user_id: body.targetUserId,
        p_ip: ip,
        p_user_agent: userAgent,
      })

      if (error) return fail('Acesso negado.', 403)
      if (!data?.success) return fail(data?.error || 'NÃ£o foi possÃ­vel assumir este usuÃ¡rio.', 400)
      return NextResponse.json({ success: true, user: data.user, challenge: data.challenge })
    }

    // ---- Logs e dispositivos confiÃ¡veis ----
    if (action === 'security_data') {
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)

      const { data, error } = await supabase.rpc('app_get_security_data', {
        p_session_id: context.sessionId,
        p_environment: context.environment,
      })

      if (error) return fail('Acesso negado.', 403)
      return NextResponse.json({ success: true, data })
    }

    if (action === 'admin_terminate_session') {
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)

      const { error } = await supabase.rpc('app_admin_terminate_session', {
        p_session_id: context.sessionId,
        p_target_session_id: body.targetSessionId,
      })

      if (error) return fail('Acesso negado.', 403)
      return NextResponse.json({ success: true })
    }

    if (action === 'admin_trust_device') {
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)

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
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)

      const { data, error } = await supabase.rpc('app_get_my_trusted_devices', {
        p_session_id: context.sessionId,
      })

      if (error) return fail('SessÃ£o invÃ¡lida.', 401)
      return NextResponse.json({ success: true, devices: data || [] })
    }

    if (action === 'remove_trusted_device') {
      if (!context.sessionId) return fail('SessÃ£o invÃ¡lida.', 401)

      const { error } = await supabase.rpc('app_remove_my_trusted_device', {
        p_session_id: context.sessionId,
        p_device_id: body.deviceId,
      })

      if (error) return fail('NÃ£o foi possÃ­vel remover o dispositivo.', 400)
      return NextResponse.json({ success: true })
    }

    return fail('AÃ§Ã£o invÃ¡lida.')
  } catch {
    return fail('Erro interno de autenticaÃ§Ã£o.', 500)
  }
}

