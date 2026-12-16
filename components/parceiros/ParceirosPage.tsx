'use client'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { AlertTriangle, Loader2, Plus, Search, Users } from 'lucide-react'
import DashboardLayout from '@/app/dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { BtnAcao } from '@/components/BtnAcao'
import { useAuth } from '@/lib/auth'
import { fetchParceiros, createParceiro, createPersonFromIndicator, type ParceirosData } from '@/lib/parceiros/api-client'
import {
  ALL_ROLES, ROLE_LABELS, filterParceiros, tabCounts, computeKpis, ageAlert,
  findByDocument, findDuplicates, validateGuardianQuick, validateCPF, validateCNPJ, maskMinorName, formatBRL,
  type Parceiro, type ParceiroRole, type ParceiroTab,
} from './parceiros-logic'

const INPUT = 'w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'
const LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const ROLE_BADGE: Record<ParceiroRole, string> = {
  cliente: 'border-blue-200 bg-blue-50 text-blue-700',
  responsavel: 'border-violet-200 bg-violet-50 text-violet-700',
  indicador: 'border-amber-200 bg-amber-50 text-amber-700',
  fornecedor: 'border-emerald-200 bg-emerald-50 text-emerald-700',
}
export const RoleBadges = ({ roles }: { roles: ParceiroRole[] }) => (
  <span className="flex flex-wrap gap-1">{roles.map((r) => (
    <span key={r} className={`syn-pill border ${ROLE_BADGE[r]}`}>{ROLE_LABELS[r]}</span>))}</span>
)

export default function ParceirosPage() {
  const { user, can, permissionsReady } = useAuth()
  const params = useSearchParams()
  const initialTab = (['cliente', 'responsavel', 'indicador', 'fornecedor'].includes(params.get('papel') || '')
    ? params.get('papel') : 'todos') as ParceiroTab
  const [tab, setTab] = useState<ParceiroTab>(initialTab)
  const [search, setSearch] = useState('')
  const [data, setData] = useState<ParceirosData | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [showNew, setShowNew] = useState(false)
  const canSeeMinor = permissionsReady && can('clients.minor.read')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setData(await fetchParceiros()) }
    catch (e: any) { setError(e?.message || 'Não foi possível carregar os parceiros.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  const parceiros = data?.parceiros || []
  const counts = useMemo(() => tabCounts(parceiros), [parceiros])
  const kpis = useMemo(() => computeKpis(parceiros, { comissaoAPagar: data?.comissaoAPagar, contasFornecedores: data?.contasFornecedores }), [parceiros, data])
  const visible = useMemo(() => filterParceiros(parceiros, tab, search), [parceiros, tab, search])
  const tabs: Array<{ id: ParceiroTab; label: string }> = [
    { id: 'todos', label: 'Todos' }, { id: 'cliente', label: 'Clientes' },
    { id: 'indicador', label: 'Indicadores' }, { id: 'fornecedor', label: 'Fornecedores' },
    { id: 'responsavel', label: 'Responsáveis' },
  ]

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <ModuleHeader icon={Users} title="Parceiros" description="Uma pessoa, um cadastro — cliente, indicador, fornecedor e responsável com selos de papel." />
          <BtnAcao slug="clients.create" type="button" onClick={() => setShowNew(true)}
            className="inline-flex items-center justify-center gap-2 self-start rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] hover:from-blue-700 hover:to-cyan-600">
            <Plus size={18} /> Novo parceiro
          </BtnAcao>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Indicadores por papel">
          {[
            ['Clientes ativos', String(kpis.clientesAtivos)],
            ['Comissão a pagar', formatBRL(kpis.comissaoAPagar)],
            ['Contas de fornecedores', formatBRL(kpis.contasFornecedores)],
            ['Menores com responsável', String(kpis.menoresComResponsavel)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06)]">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</p>
              <p className="mt-1 text-xl font-extrabold text-slate-900">{value}</p>
            </div>
          ))}
        </div>

        {findDuplicates(parceiros).map((g) => (
          <div key={g[0].document} role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            Possível duplicidade de documento: {g.map((x) => x.name).join(' × ')}. Mesclagem é assistida:
            confira as fichas, escolha o cadastro que fica e peça a mesclagem — nada é unido automaticamente.
          </div>
        ))}
        {(data?.warnings || []).map((w) => (
          <div key={w} role="status" className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <AlertTriangle size={18} className="shrink-0 text-amber-500" /> {w}
          </div>
        ))}

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div role="tablist" aria-label="Filtrar por papel" className="syn-scroll flex overflow-x-auto rounded-2xl border border-[#e3e8f2] bg-white p-1.5">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                className={`shrink-0 rounded-xl px-3.5 py-2.5 text-xs font-bold ${tab === t.id ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white' : 'text-slate-500 hover:bg-[#f6faff] hover:text-blue-700'}`}>
                {t.label} <span className="opacity-80">({counts[t.id]})</span>
              </button>
            ))}
          </div>
          <label className="relative block w-full lg:max-w-sm">
            <span className="sr-only">Buscar por nome, CPF, CNPJ ou telefone</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar nome, CPF/CNPJ ou telefone"
              className={`${INPUT} pl-9`} type="search" />
          </label>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#e3e8f2] bg-white p-12 text-sm text-slate-500" role="status">
            <Loader2 className="animate-spin" size={18} /> Carregando parceiros…
          </div>
        ) : error ? (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
            {error} <button onClick={load} className="ml-2 font-bold underline">Tentar de novo</button>
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-[#e3e8f2] bg-white p-12 text-center text-sm text-slate-500">
            {tab === 'fornecedor' && !data?.suppliersAvailable
              ? 'Nenhum fornecedor ainda — a estrutura de fornecedores ainda não foi ativada no banco.'
              : 'Nenhum parceiro encontrado com esse filtro.'}
          </div>
        ) : (
          <ul className="divide-y divide-[#e8eef5] overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white">
            {visible.map((p) => <ParceiroRow key={p.key} p={p} canSeeMinor={canSeeMinor} userId={user?.id ?? null} onChanged={load} />)}
          </ul>
        )}
      </div>
      {showNew && (
        <NovoParceiroModal parceiros={parceiros} userId={user?.id ?? null}
          onClose={() => setShowNew(false)} onCreated={() => { setShowNew(false); void load() }} />
      )}
    </DashboardLayout>
  )
}

function ParceiroRow({ p, canSeeMinor, userId, onChanged }: {
  p: Parceiro; canSeeMinor: boolean; userId: number | null; onChanged: () => void
}) {
  const [creating, setCreating] = useState(false)
  const [rowError, setRowError] = useState('')
  const createPerson = async () => {
    setCreating(true); setRowError('')
    const result = await createPersonFromIndicator(p, userId)
    setCreating(false)
    if (result.error) setRowError(result.error)
    else onChanged()
  }
  const masked = p.isMinor && !canSeeMinor
  const alert = !masked ? ageAlert(p.birthDate) : null
  const content = (
    <>
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold text-slate-900">{masked ? maskMinorName(p.name) : p.name}</p>
        <p className="truncate text-sm text-slate-500">
          {masked ? 'Detalhes restritos — sem permissão para dados de menor.' : [p.document, p.phone, p.email].filter(Boolean).join(' · ') || 'Sem contato cadastrado'}
        </p>
        {alert && <p className="mt-1 text-xs font-semibold text-amber-700">⚠ {alert.label}</p>}
        {p.isMinor && !masked && p.guardians.length === 0 && <p className="mt-1 text-xs font-semibold text-red-600">Menor sem responsável vinculado.</p>}
      </div>
      <RoleBadges roles={p.roles} />
    </>
  )
  const cls = 'flex flex-wrap items-center gap-3 px-4 py-3.5 hover:bg-[#f6faff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500'
  return (
    <li>
      {p.clientId && !masked
        ? <Link href={`/clientes/${p.clientId}`} className={cls} aria-label={`Abrir ficha de ${p.name}`}>{content}</Link>
        : <div className={cls} aria-disabled={masked || undefined}>{content}
            {!p.clientId && (
              <span className="flex items-center gap-2">
                <span className="text-xs text-slate-400">só indicador (sem ficha de pessoa)</span>
                <button type="button" disabled={creating} onClick={createPerson}
                  className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700 disabled:opacity-50">
                  {creating ? 'Criando…' : 'Criar cadastro da pessoa'}
                </button>
                {rowError && <span role="alert" className="text-xs font-semibold text-red-600">{rowError}</span>}
              </span>
            )}
          </div>}
    </li>
  )
}

function NovoParceiroModal({ parceiros, userId, onClose, onCreated }: {
  parceiros: Parceiro[]; userId: number | null; onClose: () => void; onCreated: () => void
}) {
  const [form, setForm] = useState({ name: '', type: 'Pessoa Física', document: '', phone: '', email: '', birthDate: '', isMinor: false, pixKey: '', services: '' })
  const [roles, setRoles] = useState<ParceiroRole[]>(['cliente'])
  const [guardian, setGuardian] = useState({ name: '', document: '', phone: '', birthDate: '', relationship: 'mae', guardianshipType: '' })
  const [msg, setMsg] = useState(''); const [saving, setSaving] = useState(false); const [created, setCreated] = useState(false)
  const existing = useMemo(() => findByDocument(parceiros, form.document), [parceiros, form.document])
  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg('')
    if (!roles.length) return setMsg('Escolha pelo menos um papel.')
    const docOk = form.type === 'Pessoa Física' ? validateCPF(form.document) : validateCNPJ(form.document)
    if (form.document && !docOk) return setMsg(`Documento (${form.type === 'Pessoa Física' ? 'CPF' : 'CNPJ'}) inválido.`)
    if (existing) return setMsg(`Já existe ${existing.name} com este documento — abra a ficha e adicione o papel, sem duplicar.`)
    if (form.isMinor && guardian.name) {
      const errs = validateGuardianQuick({ name: guardian.name, document: guardian.document, birthDate: guardian.birthDate, type: 'Pessoa Física' })
      if (errs.length) return setMsg(errs.join(' '))
    }
    setSaving(true)
    const res = await createParceiro({ ...form, roles, guardian: form.isMinor && guardian.name ? guardian : null, userId })
    setSaving(false)
    if (res.error) return setMsg(res.error)
    if (res.notes.length) { setCreated(true); return setMsg(`Parceiro criado. ${res.notes.join(' ')} Feche e confira na lista.`) }
    onCreated()
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Novo parceiro">
      <form onSubmit={submit} className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <h2 className="text-lg font-extrabold text-slate-900">Novo parceiro</h2>
        <p className="mb-4 text-sm text-slate-500">Uma pessoa, um cadastro. Escolha os papéis dela no escritório.</p>
        <fieldset className="mb-4"><legend className={LABEL}>Papéis</legend>
          <div className="flex flex-wrap gap-2">{ALL_ROLES.map((r) => (
            <label key={r} className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm font-semibold">
              <input type="checkbox" checked={roles.includes(r)} onChange={(e) => setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))} />
              {ROLE_LABELS[r]}
            </label>))}</div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><label className={LABEL} htmlFor="np-nome">Nome completo *</label>
            <input id="np-nome" required className={INPUT} value={form.name} onChange={(e) => set('name', e.target.value)} /></div>
          <div><label className={LABEL} htmlFor="np-tipo">Tipo</label>
            <select id="np-tipo" className={INPUT} value={form.type} onChange={(e) => set('type', e.target.value)}>
              <option>Pessoa Física</option><option>Pessoa Jurídica</option></select></div>
          <div><label className={LABEL} htmlFor="np-doc">{form.type === 'Pessoa Física' ? 'CPF' : 'CNPJ'}</label>
            <input id="np-doc" className={INPUT} value={form.document} onChange={(e) => set('document', e.target.value)} inputMode="numeric" /></div>
          <div><label className={LABEL} htmlFor="np-tel">Telefone</label>
            <input id="np-tel" className={INPUT} value={form.phone} onChange={(e) => set('phone', e.target.value)} /></div>
          <div><label className={LABEL} htmlFor="np-email">E-mail</label>
            <input id="np-email" type="email" className={INPUT} value={form.email} onChange={(e) => set('email', e.target.value)} /></div>
          <div><label className={LABEL} htmlFor="np-nasc">Nascimento</label>
            <input id="np-nasc" type="date" className={INPUT} value={form.birthDate} onChange={(e) => set('birthDate', e.target.value)} /></div>
          {(roles.includes('indicador') || roles.includes('fornecedor')) && (
            <div><label className={LABEL} htmlFor="np-pix">Chave PIX</label>
              <input id="np-pix" className={INPUT} value={form.pixKey} onChange={(e) => set('pixKey', e.target.value)} /></div>)}
          {roles.includes('fornecedor') && (
            <div className="sm:col-span-2"><label className={LABEL} htmlFor="np-serv">Serviços prestados</label>
              <input id="np-serv" className={INPUT} value={form.services} onChange={(e) => set('services', e.target.value)} placeholder="Ex.: perícias, traduções, diligências" /></div>)}
        </div>
        {existing && (
          <p role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            Já existe <strong>{existing.name}</strong> com este documento ({existing.roles.map((r) => ROLE_LABELS[r]).join(', ')}).
            {existing.clientId && <> <Link className="font-bold underline" href={`/clientes/${existing.clientId}`}>Abrir a ficha e adicionar papel</Link></>}
          </p>
        )}
        <label className="mt-4 inline-flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={form.isMinor} onChange={(e) => set('isMinor', e.target.checked)} /> É menor de idade
        </label>
        {form.isMinor && (
          <fieldset className="mt-3 rounded-2xl border border-violet-200 bg-violet-50/50 p-4">
            <legend className="px-1 text-sm font-bold text-violet-800">Responsável legal (cadastro rápido, sem sair da tela)</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className={LABEL} htmlFor="np-resp-nome">Nome do responsável</label>
                <input id="np-resp-nome" className={INPUT} value={guardian.name} onChange={(e) => setGuardian({ ...guardian, name: e.target.value })} /></div>
              <div><label className={LABEL} htmlFor="np-resp-cpf">CPF (só pessoa física)</label>
                <input id="np-resp-cpf" className={INPUT} value={guardian.document} onChange={(e) => setGuardian({ ...guardian, document: e.target.value })} inputMode="numeric" /></div>
              <div><label className={LABEL} htmlFor="np-resp-parent">Parentesco</label>
                <select id="np-resp-parent" className={INPUT} value={guardian.relationship} onChange={(e) => setGuardian({ ...guardian, relationship: e.target.value })}>
                  <option value="mae">Mãe</option><option value="pai">Pai</option><option value="outro">Outro responsável</option></select></div>
              <div><label className={LABEL} htmlFor="np-resp-guarda">Guarda</label>
                <select id="np-resp-guarda" className={INPUT} value={guardian.guardianshipType} onChange={(e) => setGuardian({ ...guardian, guardianshipType: e.target.value })}>
                  <option value="">Não informado</option><option value="guarda compartilhada">Guarda compartilhada (exige os dois ou dispensa)</option>
                  <option value="guarda unilateral">Guarda unilateral</option><option value="tutela">Tutela</option><option value="curatela">Curatela</option></select></div>
              <div><label className={LABEL} htmlFor="np-resp-nasc">Nascimento do responsável</label>
                <input id="np-resp-nasc" type="date" className={INPUT} value={guardian.birthDate} onChange={(e) => setGuardian({ ...guardian, birthDate: e.target.value })} /></div>
              <div><label className={LABEL} htmlFor="np-resp-tel">Telefone do responsável</label>
                <input id="np-resp-tel" className={INPUT} value={guardian.phone} onChange={(e) => setGuardian({ ...guardian, phone: e.target.value })} /></div>
            </div>
          </fieldset>
        )}
        {msg && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{msg}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-[#e3e8f2] px-4 py-2.5 text-sm font-bold">Cancelar</button>
          <button type="submit" disabled={saving || created} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">
            {saving && <Loader2 className="animate-spin" size={16} />} Salvar parceiro
          </button>
        </div>
      </form>
    </div>
  )
}
