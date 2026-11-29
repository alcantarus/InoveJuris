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
  Beaker,
} from 'lucide-react'
import { useAuth, Organization } from '@/lib/auth'
import { AppEnv } from '@/lib/env'
import { cn } from '@/lib/utils'

import { Suspense } from 'react'

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500">Carregando...</div>}>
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

  const router = useRouter()
  const searchParams = useSearchParams()
  const { validateCredentials, login, switchOrganization, switchEnvironment } = useAuth()

  useEffect(() => {
    if (searchParams.get('reason') === 'timeout') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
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
  }) => {
    if (!result.success) {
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
    if (targetEnv === 'test' && validatedUser?.canAccessTestEnv !== true) {
      setError('Você não tem permissão para acessar a homologação.')
      setIsLoading(false)
      return
    }
    if (targetEnv === 'production' && validatedUser?.canAccessProdEnv === false) {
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
    window.location.assign('/')
  }

  const handleValidate = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setInfoMessage('')
    setIsLoading(true)

    const result = await validateCredentials(email, password)

    if (result.success && result.user && result.challenge) {
      const user = result.user
      const canProd = user.canAccessProdEnv !== false
      const canTest = user.canAccessTestEnv === true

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
      setError(result.error || 'E-mail ou senha inválidos.')
      setIsLoading(false)
    }
  }

  const benefits = [
    { text: 'Vínculo por empresa, com cargo diferente em cada uma', tone: 'emerald' },
    { text: 'Homologação unificada com permissões definidas por você', tone: 'amber' },
    { text: 'Troca de empresa com JWT re-assinado', tone: 'indigo' },
    { text: 'Auditoria de acessos e alterações', tone: 'emerald' },
  ]

  const toneMap: Record<string, string> = {
    emerald: 'bg-emerald-100 text-emerald-700',
    amber: 'bg-amber-100 text-amber-700',
    indigo: 'bg-indigo-100 text-indigo-700',
  }

  return (
    <div
      className="relative min-h-screen overflow-hidden text-slate-900"
      style={{
        background:
          'radial-gradient(760px 520px at 8% 0%, rgba(16,185,129,.16) 0%, transparent 55%), radial-gradient(700px 500px at 95% 15%, rgba(245,158,11,.14) 0%, transparent 55%), radial-gradient(620px 520px at 55% 105%, rgba(79,70,229,.14) 0%, transparent 55%), #f6f8fd',
      }}
    >
      <div className="pointer-events-none absolute -left-24 top-1/3 h-80 w-80 rounded-full bg-emerald-400/10 blur-3xl" />
      <div className="pointer-events-none absolute right-1/4 -bottom-24 h-96 w-96 rounded-full bg-indigo-400/10 blur-3xl" />

      <div className="relative flex min-h-screen flex-col lg:flex-row">
        {/* Painel de marca */}
        <section className="flex flex-col justify-between border-b border-slate-200/80 bg-white/60 px-8 py-10 backdrop-blur-sm lg:w-[45%] lg:border-b-0 lg:border-r lg:px-16 lg:py-14">
          <div>
            <div className="flex items-center gap-3">
              <div className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/25">
                <Scale size={21} className="text-white" />
              </div>
              <div>
                <span className="block text-lg font-extrabold tracking-tight text-slate-900">InoveJuris</span>
                <span className="block text-[10px] font-bold uppercase tracking-widest text-emerald-600">Gestão jurídica inteligente</span>
              </div>
            </div>

            <h1 className="mt-14 text-4xl font-extrabold leading-[1.1] tracking-tight text-slate-900 sm:mt-20 sm:text-5xl">
              Um usuário.
              <br />
              <span className="bg-gradient-to-r from-emerald-500 via-indigo-500 to-amber-500 bg-clip-text text-transparent">
                Vários escritórios.
              </span>
            </h1>

            <p className="mt-5 max-w-md text-sm leading-relaxed text-slate-600 sm:text-base">
              Vínculos por empresa, cargos diferentes em cada uma e uma homologação
              com permissões definidas por você.
            </p>

            <ul className="mt-9 space-y-3">
              {benefits.map((item) => (
                <li key={item.text} className="flex items-start gap-3 text-sm text-slate-700">
                  <span className={cn('mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md', toneMap[item.tone])}>
                    <CheckCircle2 size={14} />
                  </span>
                  <span>{item.text}</span>
                </li>
              ))}
            </ul>

            <div className="mt-10 flex max-w-md gap-3">
              <div className="flex-1 rounded-xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-3 shadow-sm">
                <div className="flex items-center gap-2 text-emerald-700">
                  <ShieldCheck size={16} />
                  <span className="text-[10px] font-extrabold uppercase tracking-wider">Produção</span>
                </div>
                <p className="mt-1 text-sm font-bold text-slate-800">Dados reais</p>
              </div>
              <div className="flex-1 rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-3 shadow-sm">
                <div className="flex items-center gap-2 text-amber-700">
                  <Beaker size={16} />
                  <span className="text-[10px] font-extrabold uppercase tracking-wider">Homologação</span>
                </div>
                <p className="mt-1 text-sm font-bold text-slate-800">Testes seguros</p>
              </div>
            </div>
          </div>

          <p className="mt-12 text-[11px] text-slate-400">Multi-tenant · item 4 do roadmap</p>
        </section>

        {/* Card de acesso */}
        <section className="flex flex-1 items-center justify-center px-5 py-10">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-[480px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-400/20"
          >
            <div className="h-1 w-full bg-gradient-to-r from-emerald-500 via-indigo-500 to-amber-500" />
            <div className="p-7">
              <div className="mb-5 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-indigo-600">
                  Etapa {loginStep === 'credentials' ? '1' : '2'} de 2 ·{' '}
                  {loginStep === 'credentials' ? 'Identidade' : 'Empresa ativa'}
                </p>
              </div>

              <h2 className="text-2xl font-bold text-slate-900">
                {loginStep === 'credentials' ? 'Acessar o sistema' : 'Selecione a Empresa'}
              </h2>
              <p className="mt-1.5 mb-6 text-sm text-slate-500">
                {loginStep === 'credentials'
                  ? 'Uma conta para todos os seus vínculos.'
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
                    onSubmit={handleValidate}
                    className="space-y-5"
                  >
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-600">E-mail</label>
                      <div className="relative">
                        <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
                        <input
                          type="email"
                          required
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-11 pr-4 text-slate-900 placeholder-slate-400 outline-none transition-all focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/15"
                          placeholder="seu@email.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-600">Senha</label>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-11 pr-12 text-slate-900 placeholder-slate-400 outline-none transition-all focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/15"
                          placeholder="••••••••"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                          title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        >
                          {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3 px-4 font-bold text-white shadow-lg shadow-indigo-500/20 transition-all hover:brightness-110 focus:ring-4 focus:ring-indigo-500/15 disabled:opacity-60"
                    >
                      {isLoading ? 'Validando...' : 'Continuar'}
                      {!isLoading && <ChevronRight size={18} />}
                    </button>

                    <div className="flex items-center gap-3">
                      <span className="h-px flex-1 bg-slate-200" />
                      <span className="text-[11px] text-slate-400">Sessão de 10 minutos</span>
                      <span className="h-px flex-1 bg-slate-200" />
                    </div>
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
                      const org = organizations.find((item) => item.id === selectedOrgId)
                      if (!org) return null
                      return (
                        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                          <div className="flex items-center gap-3">
                            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-extrabold text-white shadow-md shadow-indigo-500/25">
                              {initials(org.name)}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-extrabold text-slate-900">{validatedUser?.name}</p>
                              <p className="text-xs text-slate-500">Usuário</p>
                            </div>
                          </div>
                          <p className="mt-3 text-[9px] font-extrabold uppercase tracking-widest text-slate-400">Ambiente</p>
                          <div className="mt-2 flex gap-2">
                            <span className={cn(
                              'rounded-lg px-3 py-1.5 text-[10px] font-extrabold',
                              !org.is_demo ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/20' : 'border border-slate-200 bg-slate-50 text-slate-500'
                            )}>
                              PRODUÇÃO
                            </span>
                            <span className={cn(
                              'rounded-lg px-3 py-1.5 text-[10px] font-extrabold',
                              org.is_demo ? 'bg-amber-500 text-white shadow-sm shadow-amber-500/20' : 'border border-slate-200 bg-slate-50 text-slate-500'
                            )}>
                              HOMOLOGAÇÃO
                            </span>
                          </div>
                          <p className="mt-3 truncate text-xs text-slate-500">{org.name} · {org.role_key}</p>
                        </div>
                      )
                    })()}

                    {organizations.map((org) => {
                      const ativa = org.id === selectedOrgId
                      const demo = org.is_demo
                      return (
                        <button
                          key={org.id}
                          onClick={() => setSelectedOrgId(org.id)}
                          className={cn(
                            'flex w-full items-center gap-3 rounded-xl border p-3.5 text-left shadow-sm transition-all',
                            ativa
                              ? demo
                                ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-400/20'
                                : 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-400/20'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          )}
                        >
                          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-extrabold text-white shadow-md shadow-indigo-500/25">
                            {initials(org.name)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-extrabold text-slate-900">{org.name}</p>
                            <p className="text-[11px] text-slate-500">
                              {demo ? 'homologação · testes' : 'produção'} · {org.role_key}
                            </p>
                          </div>
                          <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', demo ? 'bg-amber-500' : 'bg-emerald-600')} />
                          {ativa && <CheckCircle2 className="shrink-0 text-emerald-600" size={18} />}
                        </button>
                      )
                    })}

                    <div className="flex gap-3 pt-2">
                      <button
                        onClick={() => setLoginStep('credentials')}
                        className="flex-1 rounded-xl border border-slate-200 py-3 px-4 font-semibold text-slate-600 transition-all hover:bg-slate-50"
                      >
                        Voltar
                      </button>
                      <button
                        onClick={handleOrganizationConfirm}
                        disabled={isLoading || !selectedOrgId}
                        className="flex-[2] rounded-xl bg-gradient-to-r from-emerald-600 to-indigo-600 py-3 px-4 font-bold text-white shadow-lg shadow-indigo-500/20 transition-all hover:brightness-110 disabled:opacity-60"
                      >
                        {isLoading ? 'Entrando...' : 'Entrar na empresa'}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </section>
      </div>
    </div>
  )
}
