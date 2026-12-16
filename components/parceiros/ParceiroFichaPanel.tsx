'use client'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Clock, Copy, Link as LinkIcon, Loader2, Plus, Power, PowerOff, RefreshCw } from 'lucide-react'
import { BtnAcao } from '@/components/BtnAcao'
import { useAuth } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import {
  fetchParceiros, fetchFichaExtras, grantRole, endRole, makeIndicator,
  createGuardianQuick, activeCount, updateParceiroDados, swapGuardians,
  registerCommissionPayment, toggleCommissionPaid, fetchIndicatorTokens,
  generateFixedPortalLink, generateTempPortalLink, togglePortalToken,
} from '@/lib/parceiros/api-client'
import {
  ROLE_LABELS, ageAlert, canEndClientRole, sharedCustodyCheck, validateGuardianQuick,
  commissionTotals, commissionRowState, parseBRLInput, portalLink, portalTokenStatus,
  tempLinkExpiry, formatBRL, type Parceiro, type ParceiroRole,
} from './parceiros-logic'
import { RoleBadges } from './ParceirosPage'

const INPUT = 'w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'
const BTN = 'rounded-xl border border-[#e3e8f2] px-3 py-2 text-xs font-bold hover:bg-[#f6faff] disabled:opacity-50'
type FichaTab = 'dados' | ParceiroRole | 'historico'

/** Ficha única: abas conforme os papéis da pessoa. Renderizada na ficha /clientes/[id]. */
export function ParceiroFichaPanel({ clientId }: { clientId: number }) {
  const { user, can, permissionsReady } = useAuth()
  const canSeeMinor = permissionsReady && can('clients.minor.read')
  const [p, setP] = useState<Parceiro | null>(null)
  const [extras, setExtras] = useState<Awaited<ReturnType<typeof fetchFichaExtras>> | null>(null)
  const [tab, setTab] = useState<FichaTab>('dados')
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const [waiver, setWaiver] = useState('')
  const [swap, setSwap] = useState({ name: '', document: '', birthDate: '', relationship: 'mae', reason: '' })

  const load = useCallback(async () => {
    const data = await fetchParceiros()
    const found = data.parceiros.find((x) => x.clientId === clientId) || null
    setP(found)
    if (found) setExtras(await fetchFichaExtras(found))
  }, [clientId])
  useEffect(() => { void load().catch((e) => setMsg(e?.message || 'Erro ao carregar papéis.')) }, [load])

  const tabs = useMemo<Array<{ id: FichaTab; label: string }>>(() => {
    if (!p) return [{ id: 'dados', label: 'Dados' }]
    const t: Array<{ id: FichaTab; label: string }> = [{ id: 'dados', label: 'Dados' }]
    if (p.roles.includes('cliente')) t.push({ id: 'cliente', label: 'Cliente' })
    if (p.roles.includes('indicador')) t.push({ id: 'indicador', label: 'Indicador' })
    if (p.roles.includes('fornecedor')) t.push({ id: 'fornecedor', label: 'Fornecedor' })
    if (p.roles.includes('responsavel') || p.isMinor) t.push({ id: 'responsavel', label: 'Responsável' })
    t.push({ id: 'historico', label: 'Histórico de papéis' })
    return t
  }, [p])

  if (!p) return <div className="flex items-center gap-2 rounded-2xl border border-[#e3e8f2] bg-white p-4 text-sm text-slate-500" role="status"><Loader2 className="animate-spin" size={16} /> Carregando papéis do parceiro…{msg}</div>
  if (p.isMinor && !canSeeMinor) {
    return <div role="alert" className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
      <AlertTriangle size={18} className="shrink-0" /> Cadastro de menor: detalhes restritos para quem não tem a permissão de leitura de menor.</div>
  }
  const alert = ageAlert(p.birthDate)
  const totals = commissionTotals(extras?.commission || [])
  const custody = sharedCustodyCheck(p.guardians, waiver)

  const act = async (fn: () => Promise<{ error: string | null }>, ok: string) => {
    setBusy(true); setMsg('')
    const r = await fn(); setBusy(false)
    setMsg(r.error || ok); if (!r.error) void load()
  }
  const endClient = () => {
    const check = canEndClientRole({ activeContracts: activeCount(extras?.contracts || []), activeProcesses: activeCount(extras?.processes || []) })
    if (!check.allowed) return setMsg(check.reason)
    const reason = window.prompt('Motivo para encerrar o papel de cliente:') || ''
    if (reason) void act(() => endRole(clientId, 'cliente', reason), 'Papel de cliente encerrado (histórico preservado).')
  }
  const swapGuardian = async (e: React.FormEvent) => {
    e.preventDefault()
    const errs = validateGuardianQuick({ name: swap.name, document: swap.document, birthDate: swap.birthDate, type: 'Pessoa Física' })
    if (!swap.reason.trim()) errs.push('Informe o motivo da troca (ex.: mudança de guarda, falecimento).')
    if (errs.length) return setMsg(errs.join(' '))
    setBusy(true)
    const g = await createGuardianQuick(swap, user?.id ?? null)
    if (g.error || !g.clientId) { setBusy(false); return setMsg(g.error || 'Não foi possível cadastrar o novo responsável.') }
    // Mantém os demais responsáveis vigentes (guarda compartilhada) e troca
    // o principal. RPC v2 (F3) encerra quem saiu com motivo/histórico;
    // pré-F3 cai para a RPC antiga.
    const kept = p.guardians
      .filter((guardian) => !guardian.isPrimary && guardian.minorId !== g.clientId)
      .map((guardian) => ({
        related_client_id: guardian.minorId,
        relationship_type: (guardian.relationshipLabel === 'mãe' ? 'mae' : guardian.relationshipLabel === 'pai' ? 'pai' : 'outro') as 'mae' | 'pai' | 'outro',
        relationship_label: guardian.relationshipLabel || 'responsável legal',
        guardianship_type: guardian.guardianshipType || null,
        is_primary: false,
      }))
    const saved = await swapGuardians({
      clientId,
      guardians: [
        {
          related_client_id: g.clientId,
          relationship_type: (swap.relationship === 'mae' || swap.relationship === 'pai' ? swap.relationship : 'outro') as 'mae' | 'pai' | 'outro',
          relationship_label: swap.relationship === 'mae' ? 'mãe' : swap.relationship === 'pai' ? 'pai' : 'responsável legal',
          guardianship_type: null,
          is_primary: true,
        },
        ...kept,
      ],
      reason: swap.reason,
      userId: user?.id ?? null,
    })
    setBusy(false)
    setMsg(
      saved.error
        ? `Novo responsável criado, mas o vínculo falhou: ${saved.error}`
        : saved.usedV2
          ? `Responsável trocado com histórico preservado. Motivo: ${swap.reason}`
          : `Responsável trocado. Motivo anotado: ${swap.reason} (histórico do vínculo anterior depende do SQL F3).`
    )
    if (!saved.error) void load()
  }

  return (
    <section aria-label="Parceiro e papéis" className="rounded-2xl border border-[#e3e8f2] bg-white p-5 shadow-[0_10px_30px_rgba(20,35,70,.06)]">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-base font-extrabold text-slate-900">Parceiro</h2>
        <RoleBadges roles={p.roles} />
        <span className="ml-auto flex flex-wrap gap-2">
          {!p.roles.includes('indicador') && <button disabled={busy} className={BTN} onClick={() => act(() => makeIndicator(p, user?.id ?? null), 'Agora também é indicador — comissão e portal na aba Indicador.')}>Tornar indicador</button>}
          {!p.roles.includes('cliente') && <button disabled={busy} className={BTN} onClick={() => act(() => grantRole(clientId, 'cliente'), 'Agora também é cliente, sem recadastro.')}>Tornar cliente</button>}
          {!p.roles.includes('fornecedor') && <button disabled={busy} className={BTN} onClick={() => act(() => grantRole(clientId, 'fornecedor'), 'Papel de fornecedor concedido.')}>Tornar fornecedor</button>}
          {p.roles.includes('cliente') && <button disabled={busy} className={BTN} onClick={endClient}>Encerrar papel cliente</button>}
        </span>
      </div>
      {alert && <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-800">⚠ {alert.label}</p>}
      {msg && <p role="status" className="mt-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">{msg}</p>}

      <div role="tablist" aria-label="Abas da ficha" className="syn-scroll mt-4 flex overflow-x-auto rounded-xl bg-[#f6faff] p-1">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`shrink-0 rounded-lg px-3 py-2 text-xs font-bold ${tab === t.id ? 'bg-white text-blue-700 shadow' : 'text-slate-500'}`}>{t.label}</button>
        ))}
      </div>

      <div className="mt-4 text-sm text-slate-700">
        {tab === 'dados' && (
          <div className="space-y-4">
            <dl className="grid gap-3 sm:grid-cols-3">
              {[['Nome', p.name], ['Documento', p.document || '—'], ['Telefone', p.phone || '—'], ['E-mail', p.email || '—'],
                ['Tipo', p.type || '—'], ['Situação', p.status || '—'], ['Nascimento', p.birthDate || '—'],
                ['Chave PIX', p.pixKey || '—'],
                ['Endereço', [p.address, p.addressNumber, p.addressComplement, p.neighborhood, p.city && p.uf ? `${p.city}/${p.uf}` : p.city, p.cep].filter(Boolean).join(', ') || '—'],
              ].map(([k, v]) => (
                <div key={k}><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{k}</dt><dd className="font-semibold">{v}</dd></div>
              ))}
            </dl>
            <DadosForm key={p.key + (p.address || '') + (p.phone || '')} p={p} userId={user?.id ?? null}
              onSaved={(text) => { setMsg(text); void load() }} />
          </div>
        )}
        {tab === 'cliente' && (
          <div className="space-y-3">
            <p><strong>{extras?.processes.length || 0}</strong> processo(s) · <strong>{extras?.contracts.length || 0}</strong> contrato(s)
              {extras?.referredBy && <> · Quem indicou: <strong>{extras.referredBy}</strong></>}</p>
            <ul className="divide-y divide-slate-100">{(extras?.processes || []).map((r: any) => <li key={r.id} className="py-2">{r.number} — {r.type} · {r.status}</li>)}</ul>
            <ul className="divide-y divide-slate-100">{(extras?.contracts || []).map((r: any) => <li key={r.id} className="py-2">Contrato de {String(r.contractDate || '').slice(0, 10)} — {formatBRL(Number(r.contractValue || 0))} · {r.status}{r.indicator_id ? ` · comissão do indicador ${formatBRL(Number(r.commissionValue || 0))}` : ''}</li>)}</ul>
            {!extras?.processes.length && !extras?.contracts.length && <p className="text-slate-500">Sem processos ou contratos vinculados ainda.</p>}
          </div>
        )}
        {tab === 'indicador' && (
          <IndicadorTab p={p} extras={extras} totals={totals} busy={busy}
            onMsg={setMsg} onReload={() => void load()} />
        )}
        {tab === 'fornecedor' && (
          <div className="space-y-3">
            <p>Serviços: <strong>{p.supplierServices || 'não informado'}</strong> · PIX: <strong>{p.pixKey || 'não informado'}</strong></p>
            {extras?.payablesAvailable ? (
              <ul className="divide-y divide-slate-100">{extras.payables.map((r: any) => <li key={r.id} className="py-2">{r.description || 'Conta'} — {formatBRL(Number(r.amount || r.value || 0))} · vence {String(r.due_date || '').slice(0, 10) || '—'} · {r.status || 'aberta'}</li>)}</ul>
            ) : <p className="text-slate-500">Contas a pagar de fornecedor ainda não ativadas no banco — nada é inventado aqui.</p>}
            <SupplierForm clientId={clientId} initialServices={p.supplierServices || ''} initialPix={p.pixKey || ''} onMsg={setMsg} />
          </div>
        )}
        {tab === 'responsavel' && (
          <div className="space-y-4">
            {p.guardianOf.length > 0 && <>
              <h3 className="font-bold">Responsável por</h3>
              <ul className="divide-y divide-slate-100">{p.guardianOf.map((g, i) => (
                <li key={i} className="py-2"><Link className="font-semibold text-blue-700 underline" href={`/clientes/${g.minorId}`}>{g.minorName || `Menor ${g.minorId}`}</Link>
                  {' '}— {g.relationshipLabel || 'responsável'}{g.guardianshipType ? ` · ${g.guardianshipType}` : ''}{g.validUntil ? ` · até ${g.validUntil}` : ''}</li>))}</ul>
            </>}
            {p.isMinor && <>
              <h3 className="font-bold">Responsáveis deste menor</h3>
              {p.guardians.length ? <ul className="divide-y divide-slate-100">{p.guardians.map((g, i) => (
                <li key={i} className="py-2"><Link className="font-semibold text-blue-700 underline" href={`/clientes/${g.minorId}`}>{g.minorName || 'Responsável'}</Link> — {g.relationshipLabel}{g.guardianshipType ? ` · ${g.guardianshipType}` : ''}{g.isPrimary ? ' · principal' : ''}</li>))}</ul>
                : <p className="font-semibold text-red-600">Menor sem responsável vinculado.</p>}
              {!custody.ok && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="font-semibold text-amber-800">{custody.message}</p>
                <label className="mt-2 block text-xs font-bold uppercase text-slate-500" htmlFor="dispensa">Dispensa registrada (motivo)</label>
                <input id="dispensa" className={INPUT} value={waiver} onChange={(e) => setWaiver(e.target.value)} placeholder="Ex.: pai falecido, certidão anexada" />
                <button type="button" disabled={!waiver.trim()} className={`${BTN} mt-2`} onClick={async () => {
                  const { error } = await supabase.from('shared_custody_waivers').insert([{ client_id: clientId, reason: waiver.trim() }])
                  setMsg(error ? (/does not exist|schema cache/i.test(error.message) ? 'Dispensa anotada na tela; a tabela de dispensas ainda não existe no banco.' : error.message) : 'Dispensa registrada.')
                }}>Registrar dispensa</button>
              </div>}
              {custody.ok && custody.message && <p className="text-emerald-700">{custody.message}</p>}
              <form onSubmit={swapGuardian} className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4">
                <h4 className="mb-3 font-bold text-violet-900">Trocar / adicionar responsável (guiado)</h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input aria-label="Nome do novo responsável" required className={INPUT} placeholder="Nome (pessoa física)" value={swap.name} onChange={(e) => setSwap({ ...swap, name: e.target.value })} />
                  <input aria-label="CPF do novo responsável" required className={INPUT} placeholder="CPF" value={swap.document} onChange={(e) => setSwap({ ...swap, document: e.target.value })} />
                  <input aria-label="Nascimento do novo responsável" type="date" className={INPUT} value={swap.birthDate} onChange={(e) => setSwap({ ...swap, birthDate: e.target.value })} />
                  <select aria-label="Parentesco" className={INPUT} value={swap.relationship} onChange={(e) => setSwap({ ...swap, relationship: e.target.value })}>
                    <option value="mae">Mãe</option><option value="pai">Pai</option><option value="outro">Outro</option></select>
                  <input aria-label="Motivo da troca" required className={`${INPUT} sm:col-span-2`} placeholder="Motivo da troca (obrigatório)" value={swap.reason} onChange={(e) => setSwap({ ...swap, reason: e.target.value })} />
                </div>
                <button disabled={busy} className="mt-3 rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Salvar novo responsável</button>
              </form>
            </>}
            {!p.guardianOf.length && !p.isMinor && <p className="text-slate-500">Sem vínculos de responsabilidade.</p>}
          </div>
        )}
        {tab === 'historico' && (
          p.roleHistory.length ? <ul className="divide-y divide-slate-100">{p.roleHistory.map((h, i) => (
            <li key={i} className="py-2"><strong>{ROLE_LABELS[h.role]}</strong> desde {h.validFrom || '—'}{h.validUntil ? ` até ${h.validUntil} (encerrado)` : ' (vigente)'}{h.source ? ` · origem: ${h.source}` : ''}</li>))}</ul>
            : <p className="text-slate-500">Histórico de papéis aparece quando a tabela de papéis estiver ativa no banco. Papéis atuais: {p.roles.map((r) => ROLE_LABELS[r]).join(', ')}.</p>
        )}
      </div>
    </section>
  )
}

function SupplierForm({ clientId, initialServices, initialPix, onMsg }: { clientId: number; initialServices: string; initialPix: string; onMsg: (m: string) => void }) {
  const [services, setServices] = useState(initialServices); const [pix, setPix] = useState(initialPix)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const payload = { client_id: clientId, services: services ? services.split(',').map((x) => x.trim()).filter(Boolean) : [], pix_key: pix || null }
    const upd = await supabase.from('partner_supplier_profiles').update(payload).eq('client_id', clientId).select('client_id')
    const { error } = !upd.error && upd.data?.length ? upd : await supabase.from('partner_supplier_profiles').insert([payload])
    onMsg(error ? (/does not exist|schema cache/i.test(error.message) ? 'Estrutura de fornecedores ainda não existe no banco — dados não gravados.' : error.message) : 'Dados de fornecedor salvos.')
  }
  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
      <input aria-label="Serviços do fornecedor" className={INPUT} placeholder="Serviços prestados" value={services} onChange={(e) => setServices(e.target.value)} />
      <input aria-label="Chave PIX do fornecedor" className={INPUT} placeholder="Chave PIX" value={pix} onChange={(e) => setPix(e.target.value)} />
      <button className={BTN} type="submit">Salvar</button>
    </form>
  )
}

const DADOS_LABEL = 'mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400'

/** Edição cadastral essencial (endereço/contato do formulário antigo). */
function DadosForm({ p, userId, onSaved }: { p: Parceiro; userId: number | null; onSaved: (msg: string) => void }) {
  const [form, setForm] = useState({
    name: p.name || '', phone: p.phone || '', email: p.email || '',
    birthDate: (p.birthDate || '').slice(0, 10), civilStatus: p.civilStatus || '',
    nationality: p.nationality || '', profession: p.profession || '',
    address: p.address || '', addressNumber: p.addressNumber || '',
    addressComplement: p.addressComplement || '', neighborhood: p.neighborhood || '',
    city: p.city || '', uf: p.uf || '', cep: p.cep || '', pisNisNit: p.pisNisNit || '',
  })
  const [saving, setSaving] = useState(false)
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }))
  const field = (key: keyof typeof form, label: string, type = 'text') => (
    <div>
      <label className={DADOS_LABEL} htmlFor={`dados-${key}`}>{label}</label>
      <input id={`dados-${key}`} type={type} className={INPUT} value={form[key]} onChange={set(key)} />
    </div>
  )
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    const result = await updateParceiroDados(p.clientId!, form, userId)
    setSaving(false)
    onSaved(result.error || 'Dados cadastrais salvos.')
  }
  return (
    <form onSubmit={save} className="rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
      <h3 className="mb-3 font-bold text-slate-800">Editar dados cadastrais</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        {field('name', 'Nome completo')}
        {field('phone', 'Telefone')}
        {field('email', 'E-mail', 'email')}
        {field('birthDate', 'Nascimento', 'date')}
        {field('civilStatus', 'Estado civil')}
        {field('nationality', 'Nacionalidade')}
        {field('profession', 'Profissão')}
        {field('pisNisNit', 'PIS/NIS/NIT')}
        {field('cep', 'CEP')}
        {field('address', 'Logradouro')}
        {field('addressNumber', 'Número')}
        {field('addressComplement', 'Complemento')}
        {field('neighborhood', 'Bairro')}
        {field('city', 'Cidade')}
        {field('uf', 'UF')}
      </div>
      <button type="submit" disabled={saving}
        className="mt-3 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
        {saving ? 'Salvando…' : 'Salvar dados'}
      </button>
      <p className="mt-2 text-[11px] text-slate-400">
        Documento e papéis não mudam aqui — documento é a identidade do cadastro único.
      </p>
    </form>
  )
}

const formatDateBR = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString('pt-BR') : '-'
const formatDateTimeBR = (value?: string | null) =>
  value ? new Date(value).toLocaleString('pt-BR') : 'Nunca acessado'

/**
 * Aba Indicador: comissões por contrato (registrar pagamento, marcar paga)
 * e acessos ao portal (link fixo/temporário, revogar/reativar, copiar).
 * Mesmas ações e textos da tela antiga de Indicadores.
 */
function IndicadorTab({ p, extras, totals, busy, onMsg, onReload }: {
  p: Parceiro
  extras: Awaited<ReturnType<typeof fetchFichaExtras>> | null
  totals: { total: number; paid: number; balance: number }
  busy: boolean
  onMsg: (m: string) => void
  onReload: () => void
}) {
  const [tokens, setTokens] = useState<any[]>(extras?.tokens || [])
  const [tempHours, setTempHours] = useState('24')
  const [working, setWorking] = useState(false)
  useEffect(() => { setTokens(extras?.tokens || []) }, [extras?.tokens])

  if (!p.indicatorId) {
    return <p className="text-slate-500">Esta pessoa tem o papel de indicador, mas ainda não tem cadastro de indicador ligado — comissão e portal aparecem quando o vínculo existir.</p>
  }
  const indicatorId = p.indicatorId

  const copyLink = async (token: string) => {
    try {
      await navigator.clipboard.writeText(portalLink(window.location.origin, token))
      onMsg('Link copiado para a área de transferência!')
    } catch {
      onMsg('Não foi possível copiar automaticamente. Copie o link da lista.')
    }
  }
  const refreshTokens = async () => {
    const r = await fetchIndicatorTokens(indicatorId)
    if (r.error) return onMsg(r.error)
    setTokens(r.tokens)
  }
  const run = async (fn: () => Promise<{ error: string | null }>, ok: string, after?: () => Promise<void>) => {
    setWorking(true)
    const r = await fn()
    setWorking(false)
    onMsg(r.error || ok)
    if (!r.error) { if (after) await after(); onReload() }
  }
  const newFixedLink = () => {
    if (!window.confirm(
      'Gerar um novo link fixo vai revogar imediatamente o link fixo atual. ' +
      'O indicador só terá acesso pelo novo link. Deseja continuar?'
    )) return
    void run(async () => {
      const r = await generateFixedPortalLink(indicatorId)
      if (!r.error && r.token) await copyLink(r.token)
      return r
    }, 'Novo link fixo gerado com sucesso.', refreshTokens)
  }
  const newTempLink = () => void run(async () => {
    const r = await generateTempPortalLink(indicatorId, tempLinkExpiry(parseInt(tempHours, 10)))
    if (!r.error && r.token) await copyLink(r.token)
    return r
  }, 'Link temporário gerado com sucesso.', refreshTokens)

  return (
    <div className="space-y-5">
      <section aria-label="Comissões do indicador">
        <p>Comissão total <strong>{formatBRL(totals.total)}</strong> · pago <strong>{formatBRL(totals.paid)}</strong> · saldo a pagar <strong>{formatBRL(totals.balance)}</strong></p>
        <ul className="mt-2 divide-y divide-slate-100">
          {(extras?.indicatedContracts || []).map((contract: any) => {
            const status = (extras?.commission || []).find((row: any) => row.contract_id === contract.id)
            const row = commissionRowState(contract, status)
            return (
              <li key={contract.id} className={`py-3 ${row.isCancelado ? 'opacity-75' : ''}`}>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span>Indicou <strong>{contract.clients?.name || `cliente ${contract.client_id}`}</strong></span>
                  <span className="text-xs text-slate-400">Contrato {contract.id} · {contract.status}</span>
                  {row.isCancelado
                    ? <span className="rounded border border-red-200 bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">Cancelado</span>
                    : !row.hasBalance && <span className="text-sm font-semibold text-emerald-700">Quitado</span>}
                </div>
                <p className="mt-1 text-slate-600">
                  Base {formatBRL(Number(contract.base_comissao || 0))} · comissão {formatBRL(row.totalCommission)} ({contract.commissionPercent || 0}%)
                  {' '}· pago {formatBRL(row.totalPaid)} · <strong>saldo {formatBRL(row.balance)}</strong>
                  {row.commissionPaid ? ' · marcada como paga' : ''}
                </p>
                {!row.isCancelado && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {row.hasBalance && (
                      <CommissionPaymentFields contractId={contract.id} disabled={busy || working}
                        onPay={(value, description) => run(
                          () => registerCommissionPayment({ contractId: contract.id, indicatorId, amount: parseBRLInput(value), description }),
                          'Pagamento registrado!',
                        )} />
                    )}
                    <BtnAcao slug="indicators.update" type="button" disabled={busy || working}
                      onClick={() => void run(() => toggleCommissionPaid(contract.id, row.commissionPaid),
                        row.commissionPaid ? 'Comissão desmarcada como paga.' : 'Comissão marcada como paga.')}
                      className={`${BTN} disabled:opacity-40`}>
                      {row.commissionPaid ? 'Desmarcar paga' : 'Marcar como paga'}
                    </BtnAcao>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {!extras?.indicatedContracts.length && <p className="text-slate-500">Nenhum cliente indicado com contrato ainda.</p>}
      </section>

      <section aria-label="Acessos ao portal do indicador" className="space-y-3">
        <h3 className="font-bold text-slate-800">Portal do indicador</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="relative overflow-hidden rounded-xl border border-[#e3e8f2] bg-white p-4">
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
            <h4 className="mb-2 flex items-center gap-2 font-bold text-slate-800"><LinkIcon size={18} className="text-blue-600" /> Link Fixo</h4>
            <p className="mb-4 text-sm text-slate-600">Um link permanente que o indicador pode usar para consultar suas comissões a qualquer momento.</p>
            <BtnAcao slug="indicators.update" type="button" disabled={busy || working} onClick={newFixedLink}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-4 py-2 font-medium text-blue-700 transition-colors hover:bg-[#f6faff] disabled:cursor-not-allowed disabled:opacity-40">
              <RefreshCw size={16} /> Gerar Novo Link Fixo
            </BtnAcao>
          </div>
          <div className="relative overflow-hidden rounded-xl border border-[#e3e8f2] bg-white p-4">
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-amber-400 to-orange-400" />
            <h4 className="mb-2 flex items-center gap-2 font-bold text-slate-800"><Clock size={18} className="text-amber-600" /> Link Temporário</h4>
            <p className="mb-4 text-sm text-slate-600">Um link com validade definida. Ideal para acessos pontuais e maior segurança.</p>
            <div className="flex gap-2">
              <select aria-label="Validade do link temporário" value={tempHours} onChange={(e) => setTempHours(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500">
                <option value="24">24 Horas</option>
                <option value="48">48 Horas</option>
                <option value="168">7 Dias</option>
              </select>
              <BtnAcao slug="indicators.update" type="button" disabled={busy || working} onClick={newTempLink}
                className="flex items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-4 py-2 font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40">
                <Plus size={16} /> Gerar
              </BtnAcao>
            </div>
          </div>
        </div>

        <div>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h4 className="font-semibold text-slate-800">Links Gerados</h4>
            <button type="button" onClick={() => void refreshTokens()}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-[#f6faff] hover:text-blue-700">
              <RefreshCw size={14} /> Atualizar
            </button>
          </div>
          {tokens.length === 0 ? (
            <p className="rounded-xl border border-[#e3e8f2] p-6 text-center text-slate-500">Nenhum link gerado para este indicador.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-[#e3e8f2] bg-white">
              {tokens.map((token: any) => {
                const status = portalTokenStatus(token)
                return (
                  <li key={token.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
                    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${token.type === 'fixed' ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>
                      {token.type === 'fixed' ? 'Fixo' : 'Temporário'}
                    </span>
                    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${status.colorClass}`}>{status.label}</span>
                    <span className="text-slate-600">Gerado em {formatDateBR(token.created_at)}</span>
                    <span className="text-slate-600">Expira em {formatDateBR(token.expires_at)}</span>
                    <span className="text-slate-600">Último acesso: {formatDateTimeBR(token.last_accessed_at)}</span>
                    <span className="ml-auto flex items-center gap-1">
                      <button type="button" onClick={() => void copyLink(token.token)} title="Copiar Link"
                        className="rounded p-1.5 text-slate-500 transition-colors hover:bg-[#f6faff] hover:text-blue-700">
                        <Copy size={16} />
                      </button>
                      <BtnAcao slug="indicators.update" type="button" disabled={busy || working}
                        onClick={() => void run(() => togglePortalToken(token.id, token.is_active),
                          token.is_active ? 'Acesso revogado.' : 'Acesso reativado.', refreshTokens)}
                        title={token.is_active ? 'Revogar Acesso' : 'Reativar Acesso'}
                        className={`rounded p-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${token.is_active ? 'text-slate-500 hover:bg-red-50 hover:text-red-600' : 'text-slate-500 hover:bg-emerald-50 hover:text-emerald-600'}`}>
                        {token.is_active ? <PowerOff size={16} /> : <Power size={16} />}
                      </BtnAcao>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  )
}

/** Valor + descrição + registrar, por contrato (como na tela antiga). */
function CommissionPaymentFields({ contractId, disabled, onPay }: {
  contractId: number
  disabled: boolean
  onPay: (value: string, description: string) => void
}) {
  const [value, setValue] = useState('')
  const [description, setDescription] = useState('')
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input aria-label={`Valor do pagamento do contrato ${contractId}`} inputMode="decimal"
        className={`${INPUT} w-32`} placeholder="Valor (R$)" value={value}
        onChange={(e) => setValue(e.target.value)} />
      <input aria-label={`Descrição do pagamento do contrato ${contractId}`}
        className={`${INPUT} w-44`} placeholder="Descrição (opcional)" value={description}
        onChange={(e) => setDescription(e.target.value)} />
      <BtnAcao slug="indicators.update" type="button" disabled={disabled || !parseBRLInput(value)}
        onClick={() => { onPay(value, description); setValue(''); setDescription('') }}
        className="rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">
        Registrar pagamento
      </BtnAcao>
    </span>
  )
}
