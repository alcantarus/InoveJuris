'use client'

import { useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence } from 'motion/react'
import {
  Scale,
  Lock,
  Mail,
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  CheckCircle2,
  Eye,
  EyeOff,
  ShieldCheck,
  Zap,
  BarChart3,
  ArrowRight,
} from 'lucide-react'
import { useAuth, Organization } from '@/lib/auth'
import { AppEnv } from '@/lib/env'
import { APP_VERSION } from '@/lib/version'
import { cn } from '@/lib/utils'
import { BTN_ICON, BTN_PRIMARY, BTN_SECONDARY_SM } from '@/lib/button-styles'

import { Suspense } from 'react'

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#f3f7fb] flex items-center justify-center text-slate-500">Carregando...</div>}>
      <LoginPageContent />
    </Suspense>
  )
}

function LoginPageContent() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [infoMessage, setInfoMessage] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [loginStep, setLoginStep] = useState<'credentials' | 'organization'>('credentials')
  const [validatedUser, setValidatedUser] = useState<any>(null)
  const [challenge, setChallenge] = useState<string>('')
  const [selectedEnv, setSelectedEnv] = useState<AppEnv>('production')
  const [organizations, setOrganizations] = useState<Organization[]>([])
  const [selectedOrgId, setSelectedOrgId] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null)
  const [mfaCode, setMfaCode] = useState('')
  const [mfaLoading, setMfaLoading] = useState(false)

  const router = useRouter()
  const searchParams = useSearchParams()
  const { validateCredentials, login, switchOrganization, switchEnvironment } = useAuth()

  // Retorno pós-login (ex.: /convite/<token>). Só aceita caminho interno,
  // evitando open redirect.
  const nextParam = searchParams.get('next') || ''
  const nextPath = nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/'

  useEffect(() => {
    if (searchParams.get('reason') === 'timeout') {
      setInfoMessage('Sua sessão expirou por inatividade. Por favor, faça login novamente.')
    }
  }, [searchParams])

  function initials(name: string) {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('')
  }

  const finishLogin = async (result: {
    success: boolean
    error?: string
    organizations?: Organization[]
    code?: string
    challenge?: string
  }) => {
    if (!result.success) {
      // MFA ativa: pede o código antes de concluir o login.
      if (result.code === 'mfa_required' && result.challenge) {
        setMfaChallenge(result.challenge)
        setMfaCode('')
        setIsLoading(false)
        return
      }
      setError(result.error || 'Erro ao entrar no sistema.')
      setIsLoading(false)
      return
    }

    if (result.organizations && result.organizations.length > 0) {
      const sorted = result.organizations
        .slice()
        .sort((a, b) => Number(a.is_demo) - Number(b.is_demo))
      setOrganizations(sorted)
      setSelectedOrgId(sorted.find((org) => org.is_default)?.id || sorted[0].id)
      setLoginStep('organization')
      setIsLoading(false)
    }
  }

  const handleOrganizationConfirm = async () => {
    setError('')
    setIsLoading(true)

    const org = organizations.find((item) => item.id === selectedOrgId)
    if (!org) {
      setError('Selecione uma empresa para continuar.')
      setIsLoading(false)
      return
    }

    const targetEnv: AppEnv = org.is_demo ? 'test' : 'production'
    const userEnvs: string[] = Array.isArray(validatedUser?.environments) ? validatedUser.environments : []
    if (targetEnv === 'test' && !userEnvs.includes('test')) {
      setError('Você não tem permissão para acessar a homologação.')
      setIsLoading(false)
      return
    }
    if (targetEnv === 'production' && !userEnvs.includes('production')) {
      setError('Você não tem permissão para acessar a produção.')
      setIsLoading(false)
      return
    }

    if (targetEnv !== selectedEnv) {
      const envResult = await switchEnvironment(targetEnv, { reload: false })
      if (!envResult.success) {
        setError(envResult.error || 'Erro ao selecionar o ambiente.')
        setIsLoading(false)
        return
      }
    }

    const result = await switchOrganization(selectedOrgId, { reload: false })
    if (!result.success) {
      setError(result.error || 'Erro ao selecionar a empresa.')
      setIsLoading(false)
      return
    }
    window.location.assign(nextPath)
  }

  const handleValidate = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setInfoMessage('')
    setIsLoading(true)

    const result = await validateCredentials(email, password)

    if (result.success && result.user && result.challenge) {
      const user = result.user
      const envs: string[] = Array.isArray(user.environments) ? user.environments : []
      const canProd = envs.includes('production')
      const canTest = envs.includes('test')

      setValidatedUser(user)
      setChallenge(result.challenge)
      setPassword('')

      if (!canProd && !canTest) {
        setError('Você não tem permissão para acessar nenhum ambiente.')
        setIsLoading(false)
        return
      }

      const initialEnv: AppEnv = canProd ? 'production' : 'test'
      setSelectedEnv(initialEnv)
      await finishLogin(
        await login(user, initialEnv, result.challenge, { promptOrganization: true })
      )
    } else {
      setError(
        result.code === 'account_expired'
          ? 'Usuário com data de acesso expirada.'
          : (result.error || 'E-mail ou senha inválidos.')
      )
      setIsLoading(false)
    }
  }

  const verifyMfa = async () => {
    if (!mfaChallenge || mfaCode.replace(/[^A-Z0-9]/g, '').length < 6 || mfaLoading) return
    setMfaLoading(true)
    setError('')
    try {
      const response = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify', challenge: mfaChallenge, code: mfaCode }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setError(data.error || 'Código inválido.')
        setMfaCode('')
        return
      }
      const challenge = mfaChallenge
      setMfaChallenge(null)
      setMfaCode('')
      const result = await login(validatedUser, selectedEnv, challenge, { promptOrganization: true })
      await finishLogin(result)
    } finally {
      setMfaLoading(false)
    }
  }

  const brandFeatures = [    { icon: ShieldCheck, title: 'Segurança & RBAC', desc: 'Permissões por perfil e trilha de auditoria.' },
    { icon: Zap, title: 'Operação ágil', desc: 'Processos, prazos e publicações em um só lugar.' },
    { icon: BarChart3, title: 'Visão gerencial', desc: 'Indicadores e financeiro para decidir com confiança.' },
  ]

  return (
    <div className="min-h-screen bg-[#eaf3fb] text-slate-900">
      <div className="flex min-h-screen flex-col lg:flex-row">
        {/* Painel de marca */}
        <section className="relative isolate flex min-h-[210px] flex-col justify-between overflow-hidden bg-[#071d38] px-6 py-7 text-white sm:px-10 lg:min-h-screen lg:w-[48%] lg:px-14 lg:py-12">
          <div className="pointer-events-none absolute -right-36 -top-36 h-[440px] w-[440px] rounded-full bg-cyan-400/30 blur-[100px]" />
          <div className="pointer-events-none absolute -bottom-44 -left-32 h-[520px] w-[520px] rounded-full bg-blue-600/35 blur-[100px]" />

          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-75" style={{ background: 'radial-gradient(ellipse at 10% 55%, rgba(0,210,235,.24), transparent 38%), radial-gradient(ellipse at 95% 90%, rgba(37,99,235,.3), transparent 46%)' }} />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 -left-20 h-[380px] w-[900px] rotate-[-14deg] rounded-[50%] border-t border-cyan-300/40 shadow-[0_-25px_65px_-35px_rgba(34,211,238,.8)]" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-44 -left-16 h-[390px] w-[980px] rotate-[-14deg] rounded-[50%] border-t border-blue-300/25" />
          <div aria-hidden="true" className="pointer-events-none absolute bottom-12 left-[18%] hidden h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_25px_8px_rgba(34,211,238,.7)] lg:block" />

          <div className="relative">
            <div className="flex items-center gap-3">
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-blue-500 to-cyan-400 shadow-[0_10px_24px_-8px_rgba(6,182,212,.6)]">
                <Scale size={21} className="text-white" />
              </div>
              <div>
                <span className="block text-lg font-extrabold tracking-tight">InoveJuris</span>
                <span className="block text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-300">SYNAPSE</span>
              </div>
            </div>

            <p className="mt-8 text-[11px] font-bold uppercase tracking-[0.25em] text-cyan-200 lg:mt-20">
              Plataforma SaaS jurídica
            </p>
            <h1 className="mt-4 text-3xl font-extrabold leading-[1.12] tracking-tight sm:text-4xl xl:text-5xl">
              Excelência jurídica,
              <br />
              <span className="bg-gradient-to-r from-cyan-300 to-blue-300 bg-clip-text text-transparent">
                com clareza.
              </span>
            </h1>
            <p className="mt-3 hidden max-w-md text-sm leading-relaxed text-slate-300 sm:block lg:mt-4">
              Organize processos, clientes e finanças com uma interface elegante,
              confiável e pensada para o dia a dia do escritório.
            </p>

            <ul className="mt-10 hidden space-y-5 lg:block">
              {brandFeatures.map((item) => (
                <li key={item.title} className="flex items-start gap-3">
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/5 text-cyan-300">
                    <item.icon size={15} />
                  </span>
                  <span>
                    <span className="block text-[13px] font-bold text-white">{item.title}</span>
                    <span className="block text-xs text-slate-400">{item.desc}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="relative mt-10 hidden lg:block">
            <p className="max-w-sm text-[13px] italic leading-relaxed text-slate-300">
              &ldquo;A tecnologia certa devolve tempo ao jurídico para o que importa:
              estratégia e cliente.&rdquo;
            </p>
            <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              InoveJuris · SYNAPSE
            </p>
          </div>
        </section>

        {/* Card de acesso */}
        <section className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden bg-gradient-to-br from-[#e9f8fc] via-[#f6f9fd] to-[#eaf1fb] px-4 py-8 sm:px-8 lg:py-12">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative z-10 min-w-0 w-full max-w-[490px] rounded-[28px] border border-white/80 bg-white/80 p-6 shadow-[0_30px_90px_-35px_rgba(9,38,72,.3)] backdrop-blur-xl sm:p-9"
          >
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-emerald-700">
                Ambiente seguro
              </span>
            </div>

            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">
              {loginStep === 'credentials' ? 'Acesse sua conta' : 'Selecione a empresa'}
            </h2>
            <p className="mt-1.5 mb-6 text-sm text-slate-500">
              {loginStep === 'credentials'
                ? 'Entre para continuar no InoveJuris.'
                : `Olá, ${validatedUser?.name}. Em qual empresa deseja trabalhar?`}
            </p>

            {infoMessage && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="mb-5 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-800"
              >
                <AlertTriangle className="shrink-0" size={19} />
                <p className="text-sm font-medium">{infoMessage}</p>
              </motion.div>
            )}

            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="mb-5 flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-700"
              >
                <AlertCircle className="shrink-0" size={19} />
                <p className="text-sm font-medium">{error}</p>
              </motion.div>
            )}

            <AnimatePresence mode="wait">
              {loginStep === 'credentials' ? (
                <motion.form
                  key="step-credentials"
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 16 }}
                  onSubmit={mfaChallenge ? (e) => { e.preventDefault(); void verifyMfa() } : handleValidate}
                  className="space-y-5"
                >
                  {!mfaChallenge && (
                    <>
                  <div>
                    <label htmlFor="login-email" className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">E-mail</label>
                    <div className="relative">
                      <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                      <input
                        id="login-email"
                        type="email"
                        required
                        autoComplete="email"
                        className="w-full rounded-xl border border-slate-200 bg-white py-3.5 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/15"
                        placeholder="Digite seu e-mail"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label htmlFor="login-password" className="block text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">Senha</label>
                      <span className="text-[11px] font-semibold text-blue-600">Esqueci minha senha</span>
                    </div>                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        className="w-full rounded-xl border border-slate-200 bg-white py-3.5 pl-10 pr-12 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/15"
                        placeholder="Digite sua senha"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className={`absolute right-2 top-1/2 -translate-y-1/2 ${BTN_ICON}`}
                        title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                    </>
                  )}

                  {mfaChallenge && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50 p-3">
                      <label htmlFor="login-mfa" className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-blue-700">
                        <ShieldCheck size={13} /> Código do autenticador
                      </label>
                      <input
                        id="login-mfa"
                        autoFocus
                        inputMode="text"
                        autoComplete="one-time-code"
                        maxLength={9}
                        placeholder="000000 ou XXXX-XXXX"
                        className="w-full rounded-xl border border-slate-200 bg-white py-3.5 text-center font-mono text-base tracking-[0.2em] text-slate-900 placeholder-slate-400 outline-none transition-all focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/15"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 9))}
                      />
                      <p className="mt-1 text-[10px] text-blue-700/80">
                        Abra o app autenticador e digite os 6 dígitos gerados para sua conta - ou use um código de recuperação.
                      </p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLoading || mfaLoading}
                    className={`w-full min-h-12 ${BTN_PRIMARY} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/40`}
                  >
                    <span>
                      {isLoading || mfaLoading
                        ? 'Validando...'
                        : mfaChallenge
                          ? 'Verificar código'
                          : 'Entrar no sistema'}
                    </span>
                    {isLoading || mfaLoading ? <ChevronRight size={18} /> : <ArrowRight size={18} />}
                  </button>

                  {mfaChallenge && (
                    <button
                      type="button"
                      onClick={() => {
                        setMfaChallenge(null)
                        setMfaCode('')
                        setError('')
                      }}
                      className="w-full text-center text-xs font-semibold text-slate-500 transition-colors hover:text-slate-700"
                    >
                      Cancelar e voltar
                    </button>
                  )}

                </motion.form>
              ) : (
                <motion.div
                  key="step-organization"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                  className="space-y-3"
                >
                  {(() => {
                    const producao = organizations.filter((org) => !org.is_demo)
                    const homologacao = organizations.filter((org) => org.is_demo)

                    const renderOrg = (org: Organization) => {
                      const ativa = org.id === selectedOrgId
                      return (
                        <button
                          key={org.id}
                          onClick={() => setSelectedOrgId(org.id)}
                          className={cn(
                            'flex min-h-[76px] w-full items-center gap-3 rounded-2xl border p-4 text-left shadow-sm transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/30',
                            ativa
                              ? 'border-cyan-500 bg-cyan-50/70 ring-2 ring-cyan-400/20'
                              : 'border-slate-200 bg-white hover:border-cyan-300 hover:shadow-md'
                          )}
                        >
                          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 text-xs font-extrabold text-white shadow-md shadow-blue-500/25">
                            {initials(org.name)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-extrabold text-slate-900">{org.name}</p>
                            <p className="mt-0.5 text-[11px] text-slate-500">{org.role_key}</p>
                            <span className={cn("mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", org.is_demo ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800")}>{org.is_demo ? "Homologação" : "Produção"}</span>
                          </div>
                          <span className={cn(
                            'h-2.5 w-2.5 shrink-0 rounded-full',
                            org.is_demo ? 'bg-amber-500' : 'bg-emerald-600'
                          )} />
                          {ativa && <CheckCircle2 className="shrink-0 text-blue-600" size={17} />}
                        </button>
                      )
                    }

                    return (
                      <>
                        {producao.length > 0 && (
                          <>
                            <p className="pt-1 text-[10px] font-extrabold uppercase tracking-widest text-emerald-600">
                              Produção
                            </p>
                            <div className="space-y-2">{producao.map(renderOrg)}</div>
                          </>
                        )}
                        {homologacao.length > 0 && (
                          <>
                            <p className="pt-2 text-[10px] font-extrabold uppercase tracking-widest text-amber-600">
                              Homologação
                            </p>
                            <div className="space-y-2">{homologacao.map(renderOrg)}</div>
                          </>
                        )}
                      </>
                    )
                  })()}

                  <div className="flex gap-3 pt-2">
                    <button
                      onClick={() => setLoginStep('credentials')}
                      className={`flex-1 ${BTN_SECONDARY_SM}`}
                    >
                      Voltar
                    </button>
                    <button
                      onClick={handleOrganizationConfirm}
                      disabled={isLoading || !selectedOrgId}
                      className={`flex-[2] ${BTN_PRIMARY}`}
                    >
                      {isLoading ? 'Entrando...' : selectedOrgId ? `Entrar em ${organizations.find((org) => org.id === selectedOrgId)?.name ?? 'empresa'}` : 'Selecione uma empresa'}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <p className="mt-6 text-center text-[11px] leading-relaxed text-slate-400">
              Ao entrar, você concorda com os termos de uso e política de privacidade.
              <br />
              InoveJuris · SYNAPSE
              <span className="ml-1 text-[10px] text-slate-400">v{APP_VERSION}</span>
            </p>
          </motion.div>
        </section>
      </div>
    </div>
  )
}
