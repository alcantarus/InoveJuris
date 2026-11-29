'use client'

import { useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence } from 'motion/react'
import { Scale, Lock, Mail, AlertCircle, AlertTriangle, ChevronRight, CheckCircle2, Beaker, Building2, Eye, EyeOff } from 'lucide-react'
import { useAuth, Organization } from '@/lib/auth'
import { AppEnv } from '@/lib/env'
import { cn } from '@/lib/utils'

import { Suspense } from 'react'

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50 flex items-center justify-center">Carregando...</div>}>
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
  const [showPassword, setShowPassword] = useState(false)
  const [validatedUser, setValidatedUser] = useState<any>(null)
  const [challenge, setChallenge] = useState<string>('')
  const [selectedEnv, setSelectedEnv] = useState<AppEnv>('production')
  const [organizations, setOrganizations] = useState<Organization[]>([])
  const [selectedOrgId, setSelectedOrgId] = useState('')
  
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

    // Mesmo com um unico vinculo mostramos a etapa: ela define tambem o
    // ambiente (demo -> test, producao -> production) antes de entrar.
    if (result.organizations && result.organizations.length > 0) {
      setOrganizations(result.organizations)
      setSelectedOrgId(
        result.organizations.find((org) => org.is_default)?.id || result.organizations[0].id
      )
      setLoginStep('organization')
      setIsLoading(false)
    }
    // Senao, login() ja redirecionou para '/'.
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

      // O ambiente é escolhido automaticamente pela empresa na etapa seguinte.
      // Aqui só precisamos de uma sessao valida para consultar os vinculos.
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
      setError(result.error || 'Erro ao fazer login.')
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md w-full"
      >
        <div className="bg-white rounded-3xl shadow-xl overflow-hidden">
          <div className="p-8 sm:p-10">
            <div className="flex justify-center mb-6">
              <div className={cn(
                "w-16 h-16 rounded-2xl flex items-center justify-center shadow-lg transition-all duration-500",
                loginStep === 'credentials'
                  ? "bg-indigo-600 shadow-indigo-600/20"
                  : "bg-emerald-600 shadow-emerald-600/20"
              )}>
                <Scale className="text-white" size={32} />
              </div>
            </div>
            
            <div className="flex justify-center gap-1.5 mb-4">
              {['credentials', 'organization'].map((step, index) => (
                <span
                  key={step}
                  className={cn(
                    "h-1.5 rounded-full transition-all duration-300",
                    (loginStep === 'credentials' ? 0 : 1) === index
                      ? "w-8 bg-indigo-600"
                      : "w-4 bg-slate-200"
                  )}
                />
              ))}
            </div>

            <h2 className="text-2xl font-bold text-center text-slate-900 mb-2">
              {loginStep === 'credentials' ? 'Bem-vindo ao InoveJuris' : 'Selecione a Empresa'}
            </h2>
            
            <p className="text-center text-slate-500 mb-8">
              {loginStep === 'credentials'
                ? 'Faça login para acessar o sistema'
                : `Olá, ${validatedUser?.name}. Em qual empresa deseja trabalhar?`}
            </p>

            {infoMessage && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-amber-700"
              >
                <AlertTriangle className="shrink-0" size={20} />
                <p className="text-sm font-medium">{infoMessage}</p>
              </motion.div>
            )}

            {error && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="mb-6 p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-3 text-rose-700"
              >
                <AlertCircle className="shrink-0" size={20} />
                <p className="text-sm font-medium">{error}</p>
              </motion.div>
            )}

            <AnimatePresence mode="wait">
              {loginStep === 'credentials' ? (
                <motion.form 
                  key="step-credentials"
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  onSubmit={handleValidate} 
                  className="space-y-5"
                >
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      E-mail
                    </label>
                    <div className="relative" suppressHydrationWarning>
                      <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                      <input
                        type="email"
                        required
                        className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all"
                        placeholder="seu@email.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Senha
                    </label>
                    <div className="relative">
                      <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        className="w-full pl-11 pr-12 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 transition-colors"
                        title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      >
                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3 px-4 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 focus:ring-4 focus:ring-indigo-500/20 transition-all disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    {isLoading ? 'Validando...' : (
                      <>
                        Continuar
                        <ChevronRight size={18} />
                      </>
                    )}
                  </button>
                </motion.form>
              ) : (
                <motion.div
                  key="step-organization"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-4"
                >
                  <div className="grid grid-cols-1 gap-3">
                    {organizations.map((org) => {
                      const ativa = org.id === selectedOrgId
                      return (
                        <button
                          key={org.id}
                          onClick={() => setSelectedOrgId(org.id)}
                          className={cn(
                            "p-4 rounded-2xl border-2 text-left transition-all flex items-center gap-4",
                            ativa
                              ? "border-indigo-500 bg-indigo-50 ring-2 ring-indigo-500/20"
                              : "border-slate-100 bg-slate-50 hover:border-slate-200"
                          )}
                        >
                          <div className={cn(
                            "w-10 h-10 rounded-xl flex items-center justify-center",
                            ativa ? "bg-indigo-600 text-white" : "bg-slate-200 text-slate-500"
                          )}>
                            {org.is_demo ? <Beaker size={20} /> : <Building2 size={20} />}
                          </div>
                          <div className="flex-1">
                            <p className={cn("font-bold text-sm", ativa ? "text-indigo-700" : "text-slate-700")}>
                              {org.name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {org.is_demo
                                ? 'Homologação · permissões definidas por você'
                                : 'Produção'}
                            </p>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-slate-200 text-slate-600">
                            {org.role_key}
                          </span>
                          {ativa && <CheckCircle2 className="text-indigo-600" size={20} />}
                        </button>
                      )
                    })}
                  </div>

                  <div className="pt-2 flex gap-3">
                    <button
                      onClick={() => setLoginStep('credentials')}
                      className="flex-1 py-3 px-4 border border-slate-200 text-slate-600 rounded-xl font-semibold hover:bg-slate-50 transition-all"
                    >
                      Voltar
                    </button>
                    <button
                      onClick={handleOrganizationConfirm}
                      disabled={isLoading || !selectedOrgId}
                      className="flex-[2] py-3 px-4 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 disabled:opacity-70 transition-all flex items-center justify-center gap-2"
                    >
                      {isLoading ? 'Entrando...' : 'Entrar na empresa'}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          
          <div className="bg-slate-50 p-6 text-center border-t border-slate-100">
            <p className="text-sm text-slate-500">
              Acesso restrito a usuários autorizados.
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
