'use client'

import { useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence } from 'motion/react'
import {
  BriefcaseBusiness,
  Lock,
  Mail,
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  CheckCircle2,
  Eye,
  EyeOff,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react'
import { useAuth, Organization } from '@/lib/auth'
import { safeNextPath } from '@/lib/safe-next'
import { AppEnv } from '@/lib/env'
import { cn } from '@/lib/utils'
import { BTN_ICON, BTN_SECONDARY_SM } from '@/lib/button-styles'

import { Suspense } from 'react'

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[#f3f7fb] flex items-center justify-center text-slate-500">Carregando...</div>}>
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
  const nextPath = safeNextPath(searchParams.get('next'))

  useEffect(() => {
    if (searchParams.get('reason') === 'timeout') {
      setInfoMessage('Sua sessão expirou por inatividade. Por favor, faça login novamente.')
    }
  }, [searchParams])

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

function SynapseMark() {
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" fill="none" aria-hidden="true" className="shrink-0 drop-shadow-[0_0_12px_rgba(34,211,238,.55)]">
      <defs>
        <linearGradient id="synapse-mark-gradient" x1="6" y1="6" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop stopColor="#22d3ee" />
          <stop offset="1" stopColor="#3b82f6" />
        </linearGradient>
      </defs>
      <path d="M10 31.5 18.5 18 28.5 24.5 36 10" stroke="url(#synapse-mark-gradient)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="10" cy="31.5" r="4.2" fill="#22d3ee" />
      <circle cx="18.5" cy="18" r="4.6" fill="#67e8f9" />
      <circle cx="28.5" cy="24.5" r="3.7" fill="#38bdf8" />
      <circle cx="36" cy="10" r="4.2" fill="#3b82f6" />
    </svg>
  )
}

/**
 * Aurora + malha luminosa: puramente decorativa. Fica atrás do conteúdo,
 * com aria-hidden e pointer-events-none para não entrar na navegação nem
 * interceptar cliques.
 */
function AuroraMesh() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox="0 0 620 820"
      preserveAspectRatio="xMidYMax slice"
    >
      <defs>
        <radialGradient id="aurora-cyan" cx="50%" cy="50%" r="50%">
          <stop stopColor="#22d3ee" stopOpacity="0.5" />
          <stop offset="1" stopColor="#22d3ee" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="aurora-blue" cx="50%" cy="50%" r="50%">
          <stop stopColor="#2563eb" stopOpacity="0.45" />
          <stop offset="1" stopColor="#2563eb" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="mesh-stroke" x1="0" y1="820" x2="620" y2="480" gradientUnits="userSpaceOnUse">
          <stop stopColor="#67e8f9" stopOpacity="0.85" />
          <stop offset="1" stopColor="#60a5fa" stopOpacity="0.35" />
        </linearGradient>
        <filter id="mesh-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <ellipse cx="80" cy="430" rx="250" ry="370" fill="url(#aurora-cyan)" />
      <ellipse cx="360" cy="690" rx="260" ry="240" fill="url(#aurora-blue)" />
      <g fill="none" stroke="url(#mesh-stroke)" strokeWidth="1.15">
        <path d="M-40 640 C 80 540, 160 660, 280 545 S 500 455, 660 560" />
        <path d="M-40 690 C 90 610, 175 720, 300 610 S 520 520, 660 615" />
        <path d="M-30 745 C 110 660, 210 770, 340 665 S 540 590, 660 675" />
        <path d="M10 820 C 120 700, 230 600, 360 690 S 540 760, 660 700" />
        <path d="M60 820 C 150 740, 250 820, 390 735" />
        <path d="M120 560 C 190 470, 260 520, 330 440" strokeOpacity="0.5" />
      </g>
      <g fill="#a5f3fc" filter="url(#mesh-glow)" opacity="0.9">
        <circle cx="42" cy="626" r="3" /><circle cx="155" cy="625" r="3.4" />
        <circle cx="280" cy="545" r="3.2" /><circle cx="405" cy="492" r="2.8" />
        <circle cx="95" cy="694" r="2.6" /><circle cx="300" cy="610" r="3.5" />
      </g>
      <g fill="#e0faff">
        <circle cx="42" cy="626" r="1.7" /><circle cx="155" cy="625" r="2" />
        <circle cx="280" cy="545" r="1.8" /><circle cx="405" cy="492" r="1.6" />
        <circle cx="95" cy="694" r="1.5" /><circle cx="300" cy="610" r="2" />
      </g>
    </svg>
  )
}

  return (
    <main className="min-h-dvh w-full overflow-x-hidden bg-[#04172e] text-slate-900">
      <div className="relative flex min-h-dvh flex-col overflow-x-hidden lg:flex-row">
        {/* Cenário azul-marinho com aurora: atrás de todo o conteúdo. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(ellipse_at_12%_20%,rgba(8,47,73,.9),transparent_45%),linear-gradient(135deg,#04172e_0%,#062849_55%,#031528_100%)]" />

        {/* Painel de marca / mensagem institucional */}
        <section className="relative z-10 flex min-h-[248px] w-full shrink-0 flex-col justify-center px-6 py-9 text-white sm:px-10 lg:min-h-dvh lg:w-[50%] lg:px-14 lg:py-16 xl:px-20">
          <AuroraMesh />
          <div className="relative z-10 mx-auto w-full max-w-md">
            <div className="flex items-center gap-3">
              <SynapseMark />
              <div className="leading-none">
                <span className="block text-[26px] font-extrabold tracking-tight sm:text-[30px]">InoveJuris<sup className="ml-0.5 align-super text-[9px]">®</sup></span>
                <span className="mt-1.5 block text-[11px] font-semibold uppercase tracking-[0.42em] text-cyan-200">SYNAPSE</span>
              </div>
            </div>

            <div className="mt-10 max-w-xs sm:mt-14 lg:mt-20">
              <p className="text-[10px] font-bold uppercase leading-[1.9] tracking-[0.22em] text-cyan-100/90 sm:text-[11px]">
                A plataforma jurídica inteligente para a sua operação
              </p>
              <div className="mt-3 h-[3px] w-16 rounded-full bg-cyan-400 shadow-[0_0_16px_rgba(34,211,238,.9)]" />
            </div>
          </div>
        </section>

        {/* Painel claro amplo com borda esquerda curva (sem cartão isolado). */}
        <section className="relative z-10 flex w-full flex-1 items-center justify-center rounded-t-[54px] bg-gradient-to-br from-[#f8fcff] via-[#eff6ff] to-[#e4f0fb] px-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-10 shadow-[0_-18px_60px_-30px_rgba(2,20,40,.65)] sm:px-10 sm:py-12 lg:-ml-[2rem] lg:min-h-dvh lg:w-[54%] lg:rounded-l-[136px] lg:rounded-tr-none lg:px-14 lg:py-16 xl:px-20">
          <div className="w-full max-w-[520px]">
            <div aria-hidden="true" className="mb-7 h-1 w-14 rounded-full bg-cyan-500 shadow-[0_0_12px_rgba(6,182,212,.45)]" />

            <h2 className="text-[28px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-[34px]">
              {loginStep === 'credentials' ? 'Acesse sua conta' : 'Selecione a empresa'}
            </h2>
            <p className="mt-2.5 max-w-md text-sm leading-relaxed text-slate-500">
              {loginStep === 'credentials'
                ? 'Entre no InoveJuris Synapse e gerencie sua operação jurídica com inteligência, segurança e eficiência.'
                : 'Escolha o ambiente em que deseja acessar o InoveJuris Synapse.'}
            </p>

            {infoMessage && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                role="status"
                className="mt-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-800"
              >
                <AlertTriangle className="mt-0.5 shrink-0" size={19} />
                <p className="text-sm font-medium">{infoMessage}</p>
              </motion.div>
            )}

            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                role="alert"
                className="mt-6 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-700"
              >
                <AlertCircle className="mt-0.5 shrink-0" size={19} />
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
                  className="mt-8 space-y-5"
                  noValidate={false}
                >
                  {!mfaChallenge && (
                    <>
                      <div>
                        <label htmlFor="login-email" className="mb-2 block text-xs font-bold text-slate-700">E-mail</label>
                        <div className="relative">
                          <Mail aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                          <input
                            id="login-email"
                            name="email"
                            type="email"
                            required
                            autoComplete="email"
                            aria-invalid={Boolean(error)}
                            className="h-[54px] w-full rounded-xl border border-slate-200 bg-white/95 pl-12 pr-4 text-[15px] text-slate-900 placeholder-slate-400 outline-none transition-all focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/20"
                            placeholder="E-mail"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="login-password" className="mb-2 block text-xs font-bold text-slate-700">Senha</label>
                        <div className="relative">
                          <Lock aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                          <input
                            id="login-password"
                            name="password"
                            type={showPassword ? 'text' : 'password'}
                            required
                            autoComplete="current-password"
                            aria-invalid={Boolean(error)}
                            className="h-[54px] w-full rounded-xl border border-slate-200 bg-white/95 pl-12 pr-14 text-[15px] text-slate-900 placeholder-slate-400 outline-none transition-all focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/20"
                            placeholder="Senha"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                            className={`absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center ${BTN_ICON} focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/40`}
                          >
                            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {mfaChallenge && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-4">
                      <label htmlFor="login-mfa" className="mb-2 flex items-center gap-2 text-xs font-bold text-blue-800">
                        <ShieldCheck size={15} aria-hidden="true" /> Código do autenticador
                      </label>
                      <input
                        id="login-mfa"
                        autoFocus
                        inputMode="text"
                        autoComplete="one-time-code"
                        maxLength={9}
                        placeholder="000000 ou XXXX-XXXX"
                        className="h-[54px] w-full rounded-xl border border-slate-200 bg-white text-center font-mono text-base tracking-[0.2em] text-slate-900 placeholder-slate-400 outline-none transition-all focus:border-cyan-500 focus:ring-4 focus:ring-cyan-500/20"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 9))}
                      />
                      <p className="mt-2 text-[11px] leading-relaxed text-blue-700/80">
                        Digite os 6 dígitos do autenticador ou um código de recuperação.
                      </p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLoading || mfaLoading}
                    aria-busy={isLoading || mfaLoading}
                    className="inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-[#0b2a4a] px-5 text-[15px] font-bold text-white shadow-[0_14px_30px_-14px_rgba(4,23,46,.75)] transition-all hover:bg-[#123c66] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/50"
                  >
                    <span>
                      {isLoading || mfaLoading
                        ? 'Validando...'
                        : mfaChallenge
                          ? 'Verificar código'
                          : 'Entrar no sistema'}
                    </span>
                    {isLoading || mfaLoading ? <ChevronRight size={19} className="animate-pulse" /> : <ArrowRight size={19} />}
                  </button>

                  {mfaChallenge && (
                    <button
                      type="button"
                      onClick={() => {
                        setMfaChallenge(null)
                        setMfaCode('')
                        setError('')
                      }}
                      className="min-h-[44px] w-full text-center text-xs font-semibold text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/40"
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
                  className="mt-8 space-y-3"
                >
                  {(() => {
                    const producao = organizations.filter((org) => !org.is_demo)
                    const homologacao = organizations.filter((org) => org.is_demo)

                    const renderOrg = (org: Organization) => {
                      const ativa = org.id === selectedOrgId
                      return (
                        <button
                          key={org.id}
                          type="button"
                          onClick={() => setSelectedOrgId(org.id)}
                          aria-pressed={ativa}
                          aria-label={`${org.name} — ${org.is_demo ? 'Homologação' : 'Produção'}`}
                          className={cn(
                            'flex min-h-[84px] w-full items-center gap-4 rounded-2xl border p-4 text-left shadow-sm transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/40',
                            ativa
                              ? 'border-cyan-500 bg-white ring-2 ring-cyan-300/50'
                              : 'border-slate-200 bg-white/90 hover:border-cyan-300 hover:shadow-md'
                          )}
                        >
                          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-blue-700" aria-hidden="true">
                            <BriefcaseBusiness size={21} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-extrabold text-slate-900">{org.name}</span>
                            <span className={cn(
                              'mt-1.5 inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide',
                              org.is_demo ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                            )}>
                              {org.is_demo ? 'Homologação' : 'Produção'}
                            </span>
                          </span>
                          {ativa && <CheckCircle2 aria-hidden="true" className="shrink-0 text-cyan-600" size={20} />}
                          <ChevronRight aria-hidden="true" className="shrink-0 text-slate-400" size={19} />
                        </button>
                      )
                    }

                    return (
                      <>
                        {producao.length > 0 && (
                          <div className="space-y-2">
                            <p className="pt-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-emerald-700">Produção</p>
                            {producao.map(renderOrg)}
                          </div>
                        )}
                        {homologacao.length > 0 && (
                          <div className="space-y-2">
                            <p className="pt-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-amber-700">Homologação</p>
                            {homologacao.map(renderOrg)}
                          </div>
                        )}
                      </>
                    )
                  })()}

                  <div className="flex flex-col gap-3 pt-4 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => setLoginStep('credentials')}
                      className={cn(BTN_SECONDARY_SM, 'min-h-[48px] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/40 sm:flex-1')}
                    >
                      Voltar
                    </button>
                    <button
                      type="button"
                      onClick={handleOrganizationConfirm}
                      disabled={isLoading || !selectedOrgId}
                      aria-busy={isLoading}
                      className="inline-flex min-h-[48px] flex-[2] items-center justify-center gap-2 rounded-xl bg-[#0b2a4a] px-5 text-sm font-bold text-white shadow-[0_12px_26px_-14px_rgba(4,23,46,.7)] transition-all hover:bg-[#123c66] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/50"
                    >
                      <span className="min-w-0 truncate">{isLoading ? 'Entrando...' : selectedOrgId ? `Entrar em ${organizations.find((org) => org.id === selectedOrgId)?.name ?? 'empresa'}` : 'Selecione uma empresa'}</span>
                      <ArrowRight size={17} aria-hidden="true" className="shrink-0" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>
      </div>
    </main>
  )
}
