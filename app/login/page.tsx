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
} from 'lucide-react'
import { useAuth, Organization } from '@/lib/auth'
import { AppEnv } from '@/lib/env'
import { cn } from '@/lib/utils'

import { Suspense } from 'react'

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#080d1a] flex items-center justify-center text-slate-300">Carregando...</div>}>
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

    // Mesmo com um único vínculo mostramos a etapa: ela define também o
    // ambiente (demo -> test, produção -> production) antes de entrar.
    if (result.organizations && result.organizations.length > 0) {
      const sorted = result.organizations
        .slice()
        .sort((a, b) => Number(a.is_demo) - Number(b.is_demo))
      setOrganizations(sorted)
      setSelectedOrgId(
        sorted.find((org) => org.is_default)?.id || sorted[0].id
      )
      setLoginStep('organization')
      setIsLoading(false)
    }
    // Senão, login() já redirecionou para '/'.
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

    // Primeiro o ambiente, depois a empresa: ambos re-assinam o JWT.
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

  function initials(name: string) {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('')
  }

  const benefits = [
    'Vínculo por empresa, com cargo diferente em cada uma',
    'Homologação unificada com permissões definidas por você',
    'Troca de empresa com JWT re-assinado',
    'Auditoria de acessos e alterações',
  ]

  return (
    <div className="relative min-h-screen bg-[#080d1a] text-slate-100 flex flex-col lg:flex-row overflow-hidden">
      <div className="pointer-events-none absolute -left-24 top-1/4 h-96 w-96 rounded-full bg-indigo-600/10 blur-3xl" />
      <div className="pointer-events-none absolute right-1/4 -bottom-24 h-80 w-80 rounded-full bg-violet-600/10 blur-3xl" />
      {/* Painel de marca */}
      <section
        className="relative lg:w-[45%] px-8 py-10 lg:px-16 lg:py-14 flex flex-col justify-between overflow-hidden border-b lg:border-b-0 lg:border-r border-slate-800/80"
        style={{
          background:
            'radial-gradient(760px 480px at 12% 0%, #243672 0%, transparent 60%), linear-gradient(160deg,#111b38,#080d1a)',
        }}
      >
        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 grid place-items-center shadow-lg shadow-indigo-900/40">
              <Scale size={20} className="text-white" />
            </div>
            <span className="font-extrabold tracking-tight text-white text-lg">InoveJuris</span>
          </div>

          <h1 className="mt-14 sm:mt-20 text-4xl sm:text-5xl font-extrabold leading-[1.1] tracking-tight">
            Um usuário.
            <br />
            <span className="bg-gradient-to-r from-indigo-300 to-violet-400 bg-clip-text text-transparent">
              Vários escritórios.
            </span>
          </h1>

          <p className="mt-5 text-slate-300/80 max-w-md text-sm sm:text-base leading-relaxed">
            Vínculos por empresa, cargos diferentes em cada uma e uma homologação
            com permissões definidas por você.
          </p>

          <ul className="mt-9 space-y-3">
            {benefits.map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm text-slate-300">
                <span className="mt-0.5 w-5 h-5 shrink-0 rounded-md bg-emerald-500/15 text-emerald-400 grid place-items-center">
                  <CheckCircle2 size={14} />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-[11px] text-slate-500 mt-12">
          Multi-tenant · item 4 do roadmap
        </p>
      </section>

      {/* Card de acesso */}
      <section
        className="flex-1 flex items-center justify-center px-5 py-10"
        style={{
          background: 'radial-gradient(560px 360px at 80% 10%, #16224a 0%, transparent 65%)',
        }}
      >
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-[480px] rounded-2xl border border-slate-700/70 bg-slate-900/85 backdrop-blur p-7 shadow-2xl"
        >
          <div className="mb-5 px-3 py-2 rounded-lg bg-slate-800/70 border border-slate-700/60">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-indigo-300">
              Etapa {loginStep === 'credentials' ? '1' : '2'} de 2 ·{' '}
              {loginStep === 'credentials' ? 'Identidade' : 'Empresa ativa'}
            </p>
          </div>

          <h2 className="text-2xl font-bold text-white">
            {loginStep === 'credentials' ? 'Acessar o sistema' : 'Selecione a Empresa'}
          </h2>
          <p className="text-sm text-slate-400 mt-1.5 mb-6">
            {loginStep === 'credentials'
              ? 'Uma conta para todos os seus vínculos.'
              : `Olá, ${validatedUser?.name}. Em qual empresa deseja trabalhar?`}
          </p>

          {infoMessage && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              className="mb-5 p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center gap-3 text-amber-300"
            >
              <AlertTriangle className="shrink-0" size={19} />
              <p className="text-sm font-medium">{infoMessage}</p>
            </motion.div>
          )}

          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              className="mb-5 p-3.5 bg-rose-500/10 border border-rose-500/30 rounded-xl flex items-center gap-3 text-rose-300"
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
                  <label className="block text-xs font-semibold text-slate-400 mb-1.5">E-mail</label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" size={17} />
                    <input
                      type="email"
                      required
                      className="w-full pl-11 pr-4 py-3 bg-slate-950/60 border border-slate-700 rounded-xl text-slate-100 placeholder-slate-600 focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 outline-none transition-all"
                      placeholder="seu@email.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1.5">Senha</label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" size={17} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      className="w-full pl-11 pr-12 py-3 bg-slate-950/60 border border-slate-700 rounded-xl text-slate-100 placeholder-slate-600 focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 outline-none transition-all"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-300 transition-colors"
                      title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-600 text-white font-bold hover:brightness-110 focus:ring-4 focus:ring-indigo-500/20 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {isLoading ? 'Validando...' : 'Continuar'}
                  {!isLoading && <ChevronRight size={18} />}
                </button>

                <div className="flex items-center gap-3">
                  <span className="h-px flex-1 bg-slate-700/70" />
                  <span className="text-[11px] text-slate-500">Sessão de 10 minutos</span>
                  <span className="h-px flex-1 bg-slate-700/70" />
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
                    <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-lg">
                      <div className="flex items-center gap-3">
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-extrabold text-white shadow-md shadow-indigo-500/25">
                          {initials(org.name)}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-extrabold">{validatedUser?.name}</p>
                          <p className="text-xs text-slate-500">Usuário</p>
                        </div>
                      </div>
                      <p className="mt-3 text-[9px] font-extrabold uppercase tracking-widest text-slate-400">
                        Ambiente
                      </p>
                      <div className="mt-2 flex gap-2">
                        <span className={cn(
                          'rounded-lg px-3 py-1.5 text-[10px] font-extrabold',
                          !org.is_demo ? 'bg-emerald-600 text-white' : 'border border-slate-200 bg-white text-slate-500'
                        )}>
                          PRODUÇÃO
                        </span>
                        <span className={cn(
                          'rounded-lg px-3 py-1.5 text-[10px] font-extrabold',
                          org.is_demo ? 'bg-amber-500 text-white' : 'border border-slate-200 bg-white text-slate-500'
                        )}>
                          HOMOLOGAÇÃO
                        </span>
                      </div>
                      <p className="mt-3 truncate text-xs text-slate-500">
                        {org.name} · {org.role_key}
                      </p>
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
                        'w-full p-3.5 rounded-xl border text-left transition-all flex items-center gap-3 shadow-sm',
                        ativa
                          ? demo
                            ? 'bg-white border-amber-400 ring-2 ring-amber-400/30'
                            : 'bg-white border-emerald-400 ring-2 ring-emerald-400/30'
                          : 'bg-white/90 border-slate-200 hover:border-slate-300'
                      )}
                    >
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white grid place-items-center font-extrabold text-xs shrink-0 shadow-md shadow-indigo-500/25">
                        {initials(org.name)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-extrabold text-sm text-slate-900 truncate">{org.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {demo ? 'homologação · testes' : 'produção'} · {org.role_key}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'h-2.5 w-2.5 rounded-full shrink-0',
                          demo ? 'bg-amber-500' : 'bg-emerald-600'
                        )}
                      />
                      {ativa && <CheckCircle2 className="text-emerald-600 shrink-0" size={18} />}
                    </button>
                  )
                })}

                <div className="pt-2 flex gap-3">
                  <button
                    onClick={() => setLoginStep('credentials')}
                    className="flex-1 py-3 px-4 rounded-xl border border-slate-700 text-slate-300 font-semibold hover:bg-slate-800/60 transition-all"
                  >
                    Voltar
                  </button>
                  <button
                    onClick={handleOrganizationConfirm}
                    disabled={isLoading || !selectedOrgId}
                    className="flex-[2] py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-600 text-white font-bold hover:brightness-110 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {isLoading ? 'Entrando...' : 'Entrar na empresa'}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </section>
    </div>
  )
}
