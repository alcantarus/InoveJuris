'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { AppEnv } from './env'
import { getSessionOrganizationId, setSessionToken } from './session-token'
import { canFromFlags } from './permissions'
import type { PermissionsMode } from './permissions-mode'

const AUTH_ENDPOINT = '/api/auth/session'
const USER_KEY = 'inovejuris_user'
const ACTIVITY_KEY = 'session_last_activity'
const SESSION_MARKER = 'inovejuris_browser_session_open'

export interface User {
  id: number
  name: string
  email: string
  role_name?: string
  canAccessClients: boolean
  canAccessProcesses: boolean
  canAccessPrazos: boolean
  canAccessCalendario: boolean
  canAccessPublicacoes: boolean
  canAccessContracts: boolean
  canAccessCashFlow: boolean
  canAccessReceivables: boolean
  canAccessProducts: boolean
  canAccessIndicators: boolean
  canAccessReports: boolean
  canAccessUsers: boolean
  canAccessSettings: boolean
  canAccessAudit: boolean
  canAccessLawyers: boolean
  canAccessDocuments: boolean
  canAccessDocTemplates: boolean
  canAccessDocGeneration: boolean
  canAccessLeads: boolean
  canAccessDashboard: boolean
  canAccessProdEnv: boolean
  canAccessTestEnv: boolean
  is_superadmin: boolean
  expiration_date?: string
  selectedEnv?: AppEnv
  environment?: AppEnv
  sessionId?: string
}

export interface Organization {
  id: string
  name: string
  is_demo: boolean
  role_key: string
  is_default: boolean
}

type AuthResponse = {
  success?: boolean
  valid?: boolean
  user?: any
  challenge?: string
  error?: string
  code?: string
  token?: string
  token_expires_at?: number
  organizations?: any[]
}

interface AuthContextValue {
  user: User | null
  loading: boolean
  validateCredentials: (
    email: string,
    password: string
  ) => Promise<{ success: boolean; user?: any; challenge?: string; error?: string; code?: string }>
  login: (
    userFromAuth: any,
    selectedEnv: AppEnv,
    challenge: string,
    options?: { promptOrganization?: boolean }
  ) => Promise<{ success: boolean; error?: string; organizations?: Organization[] }>
  logout: () => Promise<void>
  refreshUser: () => Promise<void>
  impersonate: (
    targetUserId: number,
    selectedEnv: AppEnv
  ) => Promise<{ success: boolean; error?: string }>
  switchEnvironment: (
    newEnv: AppEnv,
    options?: { reload?: boolean }
  ) => Promise<{ success: boolean; error?: string }>
  organizations: Organization[]
  activeOrganizationId: string | null
  demoPermissions: string[]
  /**
   * Chaves CRUD efetivas na empresa ativa. Na homologação e no modo `crud`
   * de produção é a fonte de verdade; em `flags`/`shadow` `can()` cai nas flags.
   */
  permissions: string[]
  permissionsReady: boolean
  /** Modo efetivo do servidor: flags, shadow ou crud. */
  permissionsMode: PermissionsMode
  /**
   * true quando a empresa ativa e a homologacao. Antes do payload chegar,
   * cai na lista de empresas; depois, no `is_demo` devolvido pelo servidor.
   */
  demoMode: boolean
  /**
   * true quando o CRUD e a fonte de verdade na UI: homologacao ou producao
   * no modo `crud`. Em `shadow` a UI continua nas flags.
   */
  crudMode: boolean
  /**
   * Responde "posso acessar este módulo?".
   * Homologação/`crud` -> CRUD; produção em `flags`/`shadow` -> flags.
   */
  can: (slug?: string | null) => boolean
  switchOrganization: (
    organizationId: string,
    options?: { reload?: boolean }
  ) => Promise<{ success: boolean; error?: string }>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export class AuthRequestError extends Error {
  code?: string
  status?: number
  constructor(message: string, code?: string, status?: number) {
    super(message)
    this.name = 'AuthRequestError'
    this.code = code
    this.status = status
  }
}

async function postAuth(action: string, payload: Record<string, unknown> = {}): Promise<AuthResponse> {
  const response = await fetch(AUTH_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...payload }),
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new AuthRequestError(
      data?.error || 'Falha de comunicação com o servidor de autenticação.',
      typeof data?.code === 'string' ? data.code : undefined,
      response.status
    )
  }

  return data
}

function clearLocalSession() {
  setSessionToken(null)
  localStorage.removeItem(USER_KEY)
  localStorage.removeItem(ACTIVITY_KEY)
  sessionStorage.removeItem(SESSION_MARKER)
}

// A empresa ativa e lida do JWT recem-assinado e guardada em estado do React,
// para que a sidebar re-renderize no mesmo ciclo da troca (sem depender de
// getSessionOrganizationId() durante o render).
function readActiveOrganizationId() {
  return getSessionOrganizationId()
}

function storeAuthenticatedUser(user: User) {
  localStorage.setItem(USER_KEY, JSON.stringify(user))
  localStorage.setItem(ACTIVITY_KEY, Date.now().toString())
  sessionStorage.setItem(SESSION_MARKER, '1')
}

function withEnvironment(user: any, environment: AppEnv): User {
  return { ...user, selectedEnv: environment, environment }
}

// Links públicos usam o token da URL (header x-inove-access-token), não a
// sessão do painel. O middleware já os isenta; o bootstrap do AuthProvider
// precisa fazer o mesmo, senão SessionMonitor/LeadsButton (layout raiz)
// redirecionam o indicador para /login.
const PUBLIC_LINK_ROUTE = /^\/(?:onboarding|portal\/indicador)\/[^/]+\/?$/

function isPublicLinkRoute(pathname: string) {
  return PUBLIC_LINK_ROUTE.test(pathname)
}

/**
 * Estado de autenticação único da aplicação.
 *
 * Antes, cada useAuth() montava seu próprio bootstrap e chamava
 * `postAuth('validate')` — apenas no Dashboard eram 11 validações idênticas
 * no carregamento. Agora o layout raiz monta este provider uma vez e todos
 * os componentes consomem o mesmo resultado.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [organizations, setOrganizations] = useState<Organization[]>([])
  const [activeOrganizationId, setActiveOrganizationId] = useState<string | null>(null)
  const [demoPermissions, setDemoPermissions] = useState<string[]>([])
  const [permissions, setPermissions] = useState<string[]>([])
  const [permissionsReady, setPermissionsReady] = useState(false)
  const [permissionsDemo, setPermissionsDemo] = useState(false)
  const [permissionsMode, setPermissionsMode] = useState<PermissionsMode>('flags')

  // A listagem de empresas é complementar: falhar aqui não invalida a sessão.
  const loadOrganizations = useCallback(async (): Promise<Organization[]> => {
    try {
      const data = await postAuth('my_organizations')
      if (data.success && Array.isArray(data.organizations)) {
        const list = data.organizations as Organization[]
        setOrganizations(list)
        return list
      }
    } catch {
      // Silencioso: o seletor simplesmente fica vazio.
    }
    return []
  }, [])

  // Permissoes da homologacao: complementar, nao invalida a sessao se falhar.
  const loadDemoPermissions = useCallback(async () => {
    try {
      const response = await fetch('/api/organization/demo-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'my' }),
      })
      const data = await response.json().catch(() => ({}))
      if (data.success && Array.isArray(data.permissions)) {
        setDemoPermissions(data.permissions as string[])
      }
    } catch {
      setDemoPermissions([])
    }
  }, [])

  // Chaves CRUD efetivas da empresa ativa + modo de rollout do servidor.
  // Em caso de falha, permissionsReady continua false e o menu usa o legado.
  const loadPermissions = useCallback(async () => {
    try {
      const response = await fetch('/api/organization/permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'my' }),
      })
      const data = await response.json().catch(() => ({}))
      if (data.success && Array.isArray(data.permissions)) {
        const mode = data.permissions_mode
        setPermissionsMode(
          mode === 'crud' || mode === 'shadow' || mode === 'flags' ? mode : 'flags'
        )
        setPermissions(data.permissions as string[])
        setPermissionsDemo(data.is_demo === true)
        setPermissionsReady(true)
      }
    } catch {
      // silencioso: cai no legado (flags + 12 chaves)
    }
  }, [])

  const refreshUser = useCallback(async () => {
    try {
      const data = await postAuth('validate')
      if (!data.valid || !data.user) {
        clearLocalSession()
        setUser(null)
        return
      }
      const nextUser = withEnvironment(data.user, data.user.environment || 'production')
      setSessionToken(data.token)
      setActiveOrganizationId(readActiveOrganizationId())
      localStorage.setItem(USER_KEY, JSON.stringify(nextUser))
      setUser(nextUser)
      void loadOrganizations()
      void loadDemoPermissions()
      void loadPermissions()
    } catch {
      // A validação de bootstrap já trata falhas de rede.
    }
  }, [loadOrganizations, loadDemoPermissions, loadPermissions])

  useEffect(() => {
    let cancelled = false

    const bootstrap = async () => {
      // A tela de login não precisa restaurar sessão; se houver cookies válidos,
      // a validação ocorre no primeiro acesso autenticado.
      const pathname = window.location.pathname
      if (pathname === '/login') {
        clearLocalSession()
        if (!cancelled) setLoading(false)
        return
      }

      // Onboarding e portal do indicador são públicos. Não limpar a sessão
      // local aqui: o administrador pode abrir o link em outra aba e voltar
      // ao painel sem precisar logar de novo.
      if (isPublicLinkRoute(pathname)) {
        if (!cancelled) setLoading(false)
        return
      }

      try {
        const data = await postAuth('validate')

        if (!data.valid || !data.user) {
          clearLocalSession()
          window.location.replace('/login')
          return
        }

        // A validade da sessao e decidida pelo servidor (_auth_session_payload).
        // Nao forcamos logout no cliente com base em sessionStorage: em iOS/
        // Android o navegador limpa esse storage ao suspender o app, o que
        // encerrava sessoes ainda validas no banco.
        sessionStorage.setItem(SESSION_MARKER, '1')
        localStorage.setItem(ACTIVITY_KEY, Date.now().toString())
        setSessionToken(data.token)
        setActiveOrganizationId(readActiveOrganizationId())
        if (!cancelled) {
          setUser(withEnvironment(data.user, data.user.environment || 'production'))
          void loadOrganizations()
          void loadDemoPermissions()
          void loadPermissions()
        }
      } catch {
        clearLocalSession()
        window.location.replace('/login')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    bootstrap()
    return () => { cancelled = true }
  }, [loadOrganizations, loadDemoPermissions, loadPermissions])

  const validateCredentials = useCallback(async (
    email: string,
    password: string
  ): Promise<{ success: boolean; user?: any; challenge?: string; error?: string; code?: string }> => {
    try {
      const data = await postAuth('authenticate', { email, password })
      if (!data.success || !data.user || !data.challenge) {
        return { success: false, error: data.error || 'E-mail ou senha inválidos.', code: data.code }
      }
      return { success: true, user: data.user, challenge: data.challenge }
    } catch (err: any) {
      return { success: false, error: err?.message || 'Não foi possível validar as credenciais.', code: err?.code }
    }
  }, [])

  const login = useCallback(async (
    userFromAuth: any,
    selectedEnv: AppEnv,
    challenge: string,
    options?: { promptOrganization?: boolean }
  ): Promise<{ success: boolean; error?: string; organizations?: Organization[] }> => {
    try {
      if (selectedEnv === 'production' && userFromAuth.canAccessProdEnv === false) {
        return { success: false, error: 'Você não tem permissão para acessar o Ambiente de Produção.' }
      }
      if (selectedEnv === 'test' && !userFromAuth.canAccessTestEnv) {
        return { success: false, error: 'Você não tem permissão para acessar o Ambiente de Teste.' }
      }

      const data = await postAuth('login', { challenge, environment: selectedEnv })

      if (!data.success || !data.user) {
        return { success: false, error: data.error || 'Erro ao registrar sessão de acesso.' }
      }

      const nextUser = withEnvironment(data.user, selectedEnv)
      setSessionToken(data.token)
      setActiveOrganizationId(readActiveOrganizationId())
      storeAuthenticatedUser(nextUser)
      setUser(nextUser)

      // Com multi-empresa, a lista so esta disponivel depois de criada a
      // sessao. Se houver mais de um vinculo, a tela de login decide qual
      // empresa ativar antes de entrar no painel.
      const orgs = await loadOrganizations()
      await loadDemoPermissions()
      await loadPermissions()
      if (options?.promptOrganization && orgs.length > 1) {
        return { success: true, organizations: orgs }
      }

      // Retorno pós-login (ex.: /convite/<token>), só para caminho interno.
      const nextParam = new URLSearchParams(window.location.search).get('next') || ''
      const nextPath = nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/'
      window.location.assign(nextPath)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erro ao conectar ao servidor de sessão.' }
    }
  }, [loadOrganizations, loadDemoPermissions, loadPermissions])

  const logout = useCallback(async () => {
    try {
      await postAuth('logout')
    } catch {
      // Mesmo se o servidor falhar, remove o estado local e os cookies
      // de sessão são apagados pela rota quando possível.
    } finally {
      clearLocalSession()
      setUser(null)
      setActiveOrganizationId(null)
      window.location.assign('/login')
    }
  }, [])

  const impersonate = useCallback(async (
    targetUserId: number,
    selectedEnv: AppEnv
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const data = await postAuth('impersonate', { targetUserId })

      if (!data.success || !data.user || !data.challenge) {
        return { success: false, error: data.error || 'Não foi possível assumir este usuário.' }
      }

      return await login(data.user, selectedEnv, data.challenge)
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erro ao acessar como usuário.' }
    }
  }, [login])

  const switchEnvironment = useCallback(async (
    newEnv: AppEnv,
    options?: { reload?: boolean }
  ): Promise<{ success: boolean; error?: string }> => {
    if (!user) return { success: false, error: 'Usuário não autenticado.' }

    if (newEnv === 'production' && user.canAccessProdEnv === false) {
      return { success: false, error: 'Você não tem permissão para acessar o Ambiente de Produção.' }
    }
    if (newEnv === 'test' && !user.canAccessTestEnv) {
      return { success: false, error: 'Você não tem permissão para acessar o Ambiente de Teste.' }
    }

    try {
      const data = await postAuth('switch_environment', { environment: newEnv })
      if (!data.success) {
        return { success: false, error: data.error || 'Erro ao trocar de ambiente.' }
      }

      if (data.token) {
        setSessionToken(data.token)
        setActiveOrganizationId(readActiveOrganizationId())
      }

      const updatedUser = withEnvironment(user, newEnv)
      localStorage.setItem(USER_KEY, JSON.stringify(updatedUser))
      localStorage.setItem(ACTIVITY_KEY, Date.now().toString())
      sessionStorage.setItem(SESSION_MARKER, '1')
      setUser(updatedUser)
      await loadPermissions()
      if (options?.reload !== false) window.location.reload()
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erro ao trocar de ambiente.' }
    }
  }, [user, loadPermissions])

  const switchOrganization = useCallback(async (
    organizationId: string,
    options?: { reload?: boolean }
  ) => {
    try {
      const data = await postAuth('switch_organization', { organization_id: organizationId })
      if (!data.success) {
        return { success: false, error: data.error || 'Erro ao trocar de empresa.' }
      }

      if (data.token) {
        setSessionToken(data.token)
        setActiveOrganizationId(readActiveOrganizationId())
        await loadDemoPermissions()
        await loadPermissions()
      }
      localStorage.setItem(ACTIVITY_KEY, Date.now().toString())
      sessionStorage.setItem(SESSION_MARKER, '1')
      // No login o caller redireciona para '/'; dentro do painel, recarrega.
      if (options?.reload !== false) window.location.reload()
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erro ao trocar de empresa.' }
    }
  }, [loadDemoPermissions, loadPermissions])

  // Empresa ativa e a demo? Define qual fonte de verdade usar no menu.
  // Antes do payload de permissoes, usa a lista de empresas; depois, o
  // `is_demo` que o servidor devolveu (nao depende da ordem das requisicoes).
  const demoMode = permissionsReady
    ? permissionsDemo
    : organizations.some((org) => org.id === activeOrganizationId && org.is_demo)

  // Homologacao sempre usa CRUD; producao so usa CRUD no modo `crud`.
  const crudMode = demoMode || permissionsMode === 'crud'

  const can = useCallback(
    (slug?: string | null) => {
      if (!slug) return true
      if (user?.is_superadmin === true) return true
      // CRUD e a verdade quando a lista ja carregou.
      if (crudMode && permissionsReady) return permissions.includes(slug)
      // Antes de carregar (ou em flags/shadow): flags antigas.
      return canFromFlags(user as unknown as Record<string, unknown>, slug)
    },
    [user, crudMode, permissions, permissionsReady]
  )

  const value = useMemo<AuthContextValue>(() => ({
    user,
    loading,
    validateCredentials,
    login,
    logout,
    refreshUser,
    impersonate,
    switchEnvironment,
    organizations,
    activeOrganizationId,
    demoPermissions,
    permissions,
    permissionsReady,
    permissionsMode,
    demoMode,
    crudMode,
    can,
    switchOrganization,
  }), [user, loading, validateCredentials, login, logout, refreshUser, impersonate, switchEnvironment, organizations, activeOrganizationId, demoPermissions, permissions, permissionsReady, permissionsMode, demoMode, crudMode, can, switchOrganization])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth precisa ser usado dentro de AuthProvider.')
  }
  return context
}
