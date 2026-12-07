'use client'

import React, { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { setAccessToken } from '@/lib/session-token'
import { getAppEnv } from '@/lib/env'
import { Loader2, CheckCircle2, AlertTriangle, User, Mail, Phone, MapPin, FileText, Scale } from 'lucide-react'
import { validateCPF, validateCNPJ, formatCPF, formatCNPJ, formatCEP, formatPhone, cn } from '@/lib/utils'
import { motion } from 'motion/react'

const SYNAPSE_CARD = 'rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]'
const SYNAPSE_INPUT = 'w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'
const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_SECTION_ICON = 'grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'

function BrandLockup() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
        <Scale size={20} />
      </div>
      <div className="leading-tight">
        <span className="block text-base font-extrabold tracking-tight text-slate-900">InoveJuris</span>
        <span className="block text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-600">SYNAPSE</span>
      </div>
    </div>
  )
}

export default function OnboardingPage() {
  const params = useParams()
  const router = useRouter()
  const token = params.token as string

  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [clientData, setClientData] = useState<any>(null)

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    type: 'Pessoa Física',
    document: '',
    address: '',
    addressNumber: '',
    addressComplement: '',
    neighborhood: '',
    city: '',
    uf: '',
    cep: '',
    civilStatus: 'Solteiro(a)',
    profession: '',
    birthDate: '',
    lgpd_consent: false
  })

  const [formErrors, setFormErrors] = useState<{ document?: string; cep?: string; lgpd?: string }>({})

  useEffect(() => {
    setAccessToken(token)

    const fetchTokenAndClient = async () => {
      if (!token) return

      try {
        // Find token
        const { data: tokenData, error: tokenError } = await supabase
          .from('client_onboarding_tokens')
          .select('id, client_id, used, expires_at, environment')
          .eq('token', token)
          .single()

        if (tokenError || !tokenData) {
          setError('Link inválido ou não encontrado.')
          setIsLoading(false)
          return
        }

        // Ajusta o ambiente apenas nesta página (sem cookie e sem reload): o
        // cookie app_env é compartilhado com o painel autenticado e
        // sobrescrevê-lo dessincronizava a sessão do usuário.
        const currentEnv = getAppEnv();
        if (tokenData.environment && tokenData.environment !== currentEnv) {
          console.log(`[Onboarding] Switching environment from ${currentEnv} to ${tokenData.environment}`);
          document.documentElement.dataset.env = tokenData.environment;
        }

        if (tokenData.used) {
          setError('Este link já foi utilizado.')
          setIsLoading(false)
          return
        }

        const now = new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', 'T') + '.000Z';
        if (tokenData.expires_at < now) {
          setError('Este link expirou. Solicite um novo link ao seu advogado.')
          setIsLoading(false)
          return
        }

        // Fetch client data
        const { data: client, error: clientError } = await supabase
          .from('clients')
          .select('*')
          .eq('id', tokenData.client_id)
          .single()

        if (clientError || !client) {
          setError('Cliente não encontrado.')
          setIsLoading(false)
          return
        }

        setClientData(client)
        setFormData({
          name: client.name || '',
          email: client.email || '',
          phone: client.phone || '',
          type: client.type || 'Pessoa Física',
          document: client.document || '',
          address: client.address || '',
          addressNumber: client.addressNumber || '',
          addressComplement: client.addressComplement || '',
          neighborhood: client.neighborhood || '',
          city: client.city || '',
          uf: client.uf || '',
          cep: client.cep || '',
          civilStatus: client.civilStatus || 'Solteiro(a)',
          profession: client.profession || '',
          birthDate: client.birthDate || '',
          lgpd_consent: client.lgpd_consent || false
        })

      } catch (err) {
        console.error('Error fetching onboarding data:', err)
        setError('Ocorreu um erro ao carregar os dados.')
      } finally {
        setIsLoading(false)
      }
    }

    fetchTokenAndClient()
    return () => setAccessToken(null)
  }, [token])

  const handleDocumentChange = (value: string) => {
    const formatted = formData.type === 'Pessoa Física' ? formatCPF(value) : formatCNPJ(value)
    setFormData({ ...formData, document: formatted })
    setFormErrors({ ...formErrors, document: undefined })
  }

  const handleCEPChange = async (value: string) => {
    const formatted = formatCEP(value)
    setFormData(prev => ({ ...prev, cep: formatted }))
    
    const cleanCEP = formatted.replace(/\D/g, '')
    if (cleanCEP.length === 8) {
      setFormErrors(prev => ({ ...prev, cep: undefined }))
      try {
        const response = await fetch(`https://viacep.com.br/ws/${cleanCEP}/json/`)
        const data = await response.json()
        
        if (data.erro) {
          setFormErrors(prev => ({ ...prev, cep: 'CEP não encontrado.' }))
        } else {
          setFormData(prev => ({
            ...prev,
            address: data.logradouro || prev.address,
            neighborhood: data.bairro || prev.neighborhood,
            city: data.localidade || prev.city,
            uf: data.uf || prev.uf
          }))
        }
      } catch (error) {
        setFormErrors(prev => ({ ...prev, cep: 'Erro ao buscar CEP.' }))
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!formData.lgpd_consent) {
      setFormErrors({ ...formErrors, lgpd: 'Você precisa aceitar os termos de uso e política de privacidade.' })
      return
    }

    const isCPF = formData.type === 'Pessoa Física'
    const isDocumentValid = isCPF ? validateCPF(formData.document) : validateCNPJ(formData.document)
    
    if (!isDocumentValid) {
      setFormErrors({ ...formErrors, document: `Documento (${isCPF ? 'CPF' : 'CNPJ'}) inválido.` })
      return
    }

    setIsSubmitting(true)

    try {
      // Update client
      const { lgpd_consent, ...clientUpdateData } = formData;
      const updateData = {
        ...clientUpdateData,
        birthDate: formData.birthDate || null,
        lgpd_consent_date: new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', 'T') + '.000Z',
        lgpd_source: 'Digital Onboarding'
      }
      
      const { error: updateError } = await supabase
        .from('clients')
        .update(updateData)
        .eq('id', clientData.id)

      if (updateError) throw updateError

      // Marca o token como usado via RPC: o link público tem apenas leitura
      // na tabela de tokens, então não pode alterar client_id/expires_at.
      const { data: marked, error: tokenError } = await supabase
        .rpc('app_mark_onboarding_used', { p_token: token })

      if (tokenError) throw tokenError
      if (!marked) throw new Error('Este link não está mais disponível.')

      setSuccess(true)
    } catch (err: any) {
      console.error('Error submitting onboarding:', err);
      console.error('Error details:', JSON.stringify(err, null, 2));
      alert('Ocorreu um erro ao salvar seus dados: ' + (err.message || 'Erro desconhecido.'));
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-10">
        <div className={`flex w-full max-w-sm flex-col items-center gap-4 px-8 py-10 ${SYNAPSE_CARD}`}>
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)]">
            <Loader2 className="animate-spin" size={24} />
          </div>
          <p className="text-sm font-medium text-slate-500">Carregando formulário...</p>
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">InoveJuris · SYNAPSE</span>
        </div>
      </main>
    )
  }

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-10">
        <div className={`w-full max-w-md p-6 text-center sm:p-8 ${SYNAPSE_CARD}`}>
          <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)]">
            <AlertTriangle size={26} />
          </div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Acesso inválido</h1>
          <p className="mt-2 text-sm text-slate-500">{error}</p>
          <p className="mt-6 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">InoveJuris · SYNAPSE</p>
        </div>
      </main>
    )
  }

  if (success) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-10">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className={`w-full max-w-md p-6 text-center sm:p-8 ${SYNAPSE_CARD}`}
        >
          <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-500 text-white shadow-[0_10px_24px_-8px_rgba(16,185,129,.45)]">
            <CheckCircle2 size={26} />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Cadastro concluído!</h1>
          <p className="mt-2 text-sm text-slate-500">
            Seus dados foram atualizados com sucesso. Agradecemos a colaboração.
          </p>
          <p className="mt-6 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">InoveJuris · SYNAPSE</p>
        </motion.div>
      </main>
    )
  }

  const steps = ['Dados pessoais', 'Contato', 'Endereço', 'LGPD']

  return (
    <main className="min-h-screen px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-3xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3 sm:mb-8">
          <BrandLockup />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Link seguro
          </span>
        </header>

        <div className="mb-6 text-center">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Atualização cadastral</h1>
          <p className="mt-1.5 text-sm text-slate-500 sm:text-base">Preencha ou confirme seus dados abaixo.</p>
        </div>

        <div className="mb-5 flex flex-wrap items-center justify-center gap-2">
          {steps.map((step, index) => (
            <span
              key={step}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e8f2] bg-white px-3 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500 shadow-sm"
            >
              <span className="grid h-4 w-4 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-[9px] font-bold text-white">
                {index + 1}
              </span>
              {step}
            </span>
          ))}
        </div>

        <div className={`overflow-hidden ${SYNAPSE_CARD}`}>
          <form onSubmit={handleSubmit} className="space-y-8 p-5 sm:p-8">
            
            {/* Dados Pessoais */}
            <section>
              <div className="mb-4 flex items-center gap-2.5 border-b border-[#eef2f9] pb-3">
                <span className={SYNAPSE_SECTION_ICON}>
                  <User size={16} />
                </span>
                <h2 className="text-sm font-bold uppercase tracking-[0.08em] text-slate-700">Dados pessoais</h2>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <label className={SYNAPSE_LABEL}>Nome completo</label>
                  <input 
                    required
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.name}
                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Tipo de pessoa</label>
                  <select 
                    className={SYNAPSE_INPUT}
                    value={formData.type}
                    onChange={e => setFormData({ ...formData, type: e.target.value, document: '' })}
                  >
                    <option>Pessoa Física</option>
                    <option>Pessoa Jurídica</option>
                  </select>
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>
                    {formData.type === 'Pessoa Física' ? 'CPF' : 'CNPJ'}
                  </label>
                  <input 
                    required
                    type="text" 
                    className={cn(
                      SYNAPSE_INPUT,
                      formErrors.document
                        ? "border-rose-400 focus:border-rose-400 focus:ring-rose-500/10"
                        : ""
                    )}
                    value={formData.document}
                    onChange={e => handleDocumentChange(e.target.value)}
                    placeholder={formData.type === 'Pessoa Física' ? '000.000.000-00' : '00.000.000/0000-00'}
                  />
                  {formErrors.document && <p className="mt-1 text-xs font-medium text-rose-500">{formErrors.document}</p>}
                </div>
                {formData.type === 'Pessoa Física' && (
                  <>
                    <div>
                      <label className={SYNAPSE_LABEL}>Data de nascimento</label>
                      <input 
                        type="date" 
                        className={SYNAPSE_INPUT}
                        value={formData.birthDate}
                        onChange={e => setFormData({ ...formData, birthDate: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={SYNAPSE_LABEL}>Estado civil</label>
                      <select 
                        className={SYNAPSE_INPUT}
                        value={formData.civilStatus}
                        onChange={e => setFormData({ ...formData, civilStatus: e.target.value })}
                      >
                        <option>Solteiro(a)</option>
                        <option>Casado(a)</option>
                        <option>Divorciado(a)</option>
                        <option>Viúvo(a)</option>
                        <option>União Estável</option>
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className={SYNAPSE_LABEL}>Profissão</label>
                      <input 
                        type="text" 
                        className={SYNAPSE_INPUT}
                        value={formData.profession}
                        onChange={e => setFormData({ ...formData, profession: e.target.value })}
                      />
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* Contato */}
            <section>
              <div className="mb-4 flex items-center gap-2.5 border-b border-[#eef2f9] pb-3">
                <span className={SYNAPSE_SECTION_ICON}>
                  <Phone size={16} />
                </span>
                <h2 className="text-sm font-bold uppercase tracking-[0.08em] text-slate-700">Contato</h2>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className={SYNAPSE_LABEL}>E-mail</label>
                  <input 
                    type="email" 
                    required
                    className={SYNAPSE_INPUT}
                    value={formData.email}
                    onChange={e => setFormData({ ...formData, email: e.target.value })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Telefone / WhatsApp</label>
                  <input 
                    type="text" 
                    required
                    className={SYNAPSE_INPUT}
                    value={formData.phone}
                    onChange={e => setFormData({ ...formData, phone: formatPhone(e.target.value) })}
                    placeholder="(00) 00000-0000"
                  />
                </div>
              </div>
            </section>

            {/* Endereço */}
            <section>
              <div className="mb-4 flex items-center gap-2.5 border-b border-[#eef2f9] pb-3">
                <span className={SYNAPSE_SECTION_ICON}>
                  <MapPin size={16} />
                </span>
                <h2 className="text-sm font-bold uppercase tracking-[0.08em] text-slate-700">Endereço</h2>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className={SYNAPSE_LABEL}>CEP</label>
                  <input 
                    type="text" 
                    className={cn(
                      SYNAPSE_INPUT,
                      formErrors.cep
                        ? "border-rose-400 focus:border-rose-400 focus:ring-rose-500/10"
                        : ""
                    )}
                    value={formData.cep}
                    onChange={e => handleCEPChange(e.target.value)}
                    placeholder="00000-000"
                  />
                  {formErrors.cep && <p className="mt-1 text-xs font-medium text-rose-500">{formErrors.cep}</p>}
                </div>
                <div className="md:col-span-2">
                  <label className={SYNAPSE_LABEL}>Logradouro</label>
                  <input 
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.address}
                    onChange={e => setFormData({ ...formData, address: e.target.value })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Número</label>
                  <input 
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.addressNumber}
                    onChange={e => setFormData({ ...formData, addressNumber: e.target.value })}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className={SYNAPSE_LABEL}>Complemento</label>
                  <input 
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.addressComplement}
                    onChange={e => setFormData({ ...formData, addressComplement: e.target.value })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Bairro</label>
                  <input 
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.neighborhood}
                    onChange={e => setFormData({ ...formData, neighborhood: e.target.value })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>Cidade</label>
                  <input 
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.city}
                    onChange={e => setFormData({ ...formData, city: e.target.value })}
                  />
                </div>
                <div>
                  <label className={SYNAPSE_LABEL}>UF</label>
                  <input 
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.uf}
                    onChange={e => setFormData({ ...formData, uf: e.target.value })}
                    maxLength={2}
                  />
                </div>
              </div>
            </section>

            {/* Termos e Consentimento */}
            <section className="rounded-2xl border border-blue-100 bg-[#f6faff] p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-5 items-center">
                  <input
                    id="lgpd_consent"
                    type="checkbox"
                    className="h-5 w-5 cursor-pointer rounded border-[#cbd8ea] accent-blue-600 focus:ring-blue-500"
                    checked={formData.lgpd_consent}
                    onChange={e => {
                      setFormData({ ...formData, lgpd_consent: e.target.checked })
                      if (e.target.checked) setFormErrors({ ...formErrors, lgpd: undefined })
                    }}
                  />
                </div>
                <div className="text-sm">
                  <label htmlFor="lgpd_consent" className="cursor-pointer font-bold text-slate-800">
                    Consentimento de Tratamento de Dados (LGPD)
                  </label>
                  <p className="mt-1 text-slate-500">
                    Autorizo o escritório a coletar, armazenar e tratar meus dados pessoais informados neste formulário, 
                    com a finalidade exclusiva de prestação de serviços jurídicos, elaboração de contratos e procurações, 
                    conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018).
                  </p>
                  {formErrors.lgpd && <p className="mt-2 font-medium text-rose-500">{formErrors.lgpd}</p>}
                </div>
              </div>
            </section>

            <div className="border-t border-[#eef2f9] pt-6">
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-6 py-3 text-sm font-bold text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="animate-spin" size={20} />
                    Salvando dados...
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={20} />
                    Confirmar e Salvar Dados
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        <p className="mt-6 text-center text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
          InoveJuris · SYNAPSE
        </p>
      </div>
    </main>
  )
}
