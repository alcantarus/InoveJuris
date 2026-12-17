'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { FileText, Plus, ReceiptText, Search, Wallet } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { getTodayBR } from '@/lib/utils'
import { useAuth } from '@/lib/auth'
import {
  CONTRACT_FILTERS, CONTRACT_SORTS, honorInstallments, honorTotal,
  installmentLabel, isOpenInstallment, matchesFilter, matchesSearch,
  nextInstallment, paginate, progressPercent, receivableDespesa,
  receivableGps, receivableHonor, receivableTotal, situacao, sortContracts,
  summarizeContracts, type ContractFilter, type ContractRow, type ContractSort,
  type ExpenseRow, type GpsGuideRow,
} from '@/lib/contratos-synapse'
import { isMissingRelation } from '@/lib/gps-plus'
import {
  Badges, BTN_GHOST, BTN_GRAD, BTN_SOFT, CARD, EmptyState, fmt, fmtDate, INPUT,
  Note, SituacaoPill,
} from './ui'
import { ContratoDrawer } from './ContratoDrawer'
import { ContratoWizard, type LawyerOption, type ProductOption } from './ContratoWizard'
import { CarteiraGpsModal, LancarGpsModal, PagarGuiaModal } from './GpsModals'
import { LancarDespesaModal } from './DespesaModal'

const PER_PAGE = 15

export function ContratosSynapse() {
  const { user, can } = useAuth()
  const today = getTodayBR()
  const [contracts, setContracts] = useState<ContractRow[]>([])
  const [products, setProducts] = useState<ProductOption[]>([])
  const [lawyers, setLawyers] = useState<LawyerOption[]>([])
  const [bankAccounts, setBankAccounts] = useState<{ id: number; name: string }[]>([])
  const [categories, setCategories] = useState<{ id: number; name: string }[]>([])
  const [diseasesByContract, setDiseasesByContract] = useState<Map<number, string[]>>(new Map())
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [gpsSqlMissing, setGpsSqlMissing] = useState(false)
  const [despesasSqlMissing, setDespesasSqlMissing] = useState(false)
  const [filter, setFilter] = useState<ContractFilter>('ativos')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<ContractSort>('vencimento')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<number | null>(null)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [editing, setEditing] = useState<ContractRow | null>(null)
  const [carteiraOpen, setCarteiraOpen] = useState(false)
  const [lancarGpsOpen, setLancarGpsOpen] = useState(false)
  const [lancarDespesaOpen, setLancarDespesaOpen] = useState(false)
  const [pagarGuia, setPagarGuia] = useState<{ g: GpsGuideRow; c: ContractRow } | null>(null)

  const canEdit = can('contracts.update') || can('contracts.create')
  const canCreate = can('contracts.create')
  const canReceive = can('receivables.update') || canEdit

  const load = useCallback(async () => {
    const environment = getAppEnv()
    const organizationId = getSessionOrganizationId()
    const scoped = (q: any) => {
      let out = q.eq('environment', environment)
      if (organizationId) out = out.eq('organization_id', organizationId)
      return out
    }
    try {
      const [contractsRes, productsRes, lawyersRes, accountsRes, categoriesRes] = await Promise.all([
        scoped(supabase.from('contracts')
          .select('*, clients(name, document, phone), indicators(name), installments(*)'))
          .order('created_at', { ascending: false }),
        supabase.from('products').select('*, law_areas(name)').order('name'),
        scoped(supabase.from('lawyers').select('id, name')).order('name'),
        scoped(supabase.from('bank_accounts').select('id, name')).order('name'),
        scoped(supabase.from('financial_categories').select('id, name').eq('type', 'income')).order('name'),
      ])
      if (contractsRes.error) throw contractsRes.error
      const rows: ContractRow[] = contractsRes.data || []

      // Carteira de GPS: se o SQL ainda não foi aplicado, degrada honesto —
      // a tela funciona sem guias e avisa, sem inventar número.
      const guidesRes = await scoped(
        supabase.from('contract_gps_guides').select('*'),
      ).order('due_date', { ascending: true })
      if (guidesRes.error) {
        setGpsSqlMissing(isMissingRelation(guidesRes.error))
      } else {
        setGpsSqlMissing(false)
        const byContract = new Map<number, GpsGuideRow[]>()
        for (const g of guidesRes.data || []) {
          const list = byContract.get(g.contract_id) || []
          list.push(g)
          byContract.set(g.contract_id, list)
        }
        for (const c of rows) c.gps_guides = byContract.get(c.id) || []
      }

      // Despesas financiadas: sem o SQL aplicado, degrada honesto — a tela
      // funciona sem despesas e avisa, sem inventar número. O tipo/descrição
      // da despesa é colado na parcela para o rótulo sair completo.
      const expensesRes = await scoped(
        supabase.from('contract_expenses').select('*'),
      ).order('advanced_date', { ascending: false })
      if (expensesRes.error) {
        setDespesasSqlMissing(isMissingRelation(expensesRes.error))
      } else {
        setDespesasSqlMissing(false)
        const byContract = new Map<number, ExpenseRow[]>()
        const byId = new Map<number, ExpenseRow>()
        for (const e of expensesRes.data || []) {
          const list = byContract.get(e.contract_id) || []
          list.push(e)
          byContract.set(e.contract_id, list)
          if (e.id != null) byId.set(e.id, e)
        }
        for (const c of rows) {
          c.expenses = byContract.get(c.id) || []
          for (const i of c.installments || []) {
            const e = i.expense_id != null ? byId.get(i.expense_id) : undefined
            if (e) {
              i.expense_type = e.type
              i.expense_description = e.description
            }
          }
        }
      }

      const diseasesRes = await supabase.from('contract_diseases')
        .select('contract_id, diseases(cid_code, description)')
        .in('contract_id', rows.map((c) => c.id))
      if (!diseasesRes.error) {
        const map = new Map<number, string[]>()
        for (const d of diseasesRes.data || []) {
          const name = d.diseases ? `${d.diseases.cid_code} - ${d.diseases.description}` : ''
          if (!name) continue
          const list = map.get(d.contract_id) || []
          list.push(name)
          map.set(d.contract_id, list)
        }
        setDiseasesByContract(map)
      }

      setContracts(rows)
      setProducts(productsRes.data || [])
      setLawyers((lawyersRes.data || []).filter((l: any) => l.name))
      setBankAccounts(accountsRes.data || [])
      setCategories(categoriesRes.data || [])
      setLoadError('')
    } catch (e: any) {
      setLoadError(e?.message || 'Não foi possível carregar os contratos.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const summary = useMemo(() => summarizeContracts(contracts, today), [contracts, today])
  const filtered = useMemo(() => sortContracts(
    contracts.filter((c) => matchesFilter(c, filter, today) && matchesSearch(c, search)),
    sort,
  ), [contracts, filter, search, sort, today])
  const { page: currentPage, totalPages, items } = paginate(filtered, page, PER_PAGE)
  const openContract = contracts.find((c) => c.id === openId) || null
  const lawyerName = (c: ContractRow) => lawyers.find((l) => l.id === c.lawyer_id)?.name || ''

  const setFilterAndReset = (f: ContractFilter) => { setFilter(f); setPage(1) }

  const heroStats: { label: string; value: string; hint: string; action: () => void }[] = [
    { label: 'Contratos ativos', value: String(summary.ativos), hint: 'em andamento', action: () => setFilterAndReset('ativos') },
    { label: 'Honorários contratados', value: fmt(summary.contratado), hint: 'soma dos ativos, sem GPS', action: () => setFilterAndReset('ativos') },
    { label: 'Já recebido', value: fmt(summary.recebido), hint: `honorários ${fmt(summary.recebidoHonor)} · GPS ${fmt(summary.recebidoGps)} · despesas ${fmt(summary.recebidoDespesa)}`, action: () => setFilterAndReset('ativos') },
    { label: 'A receber', value: fmt(summary.aReceber), hint: `honorários ${fmt(summary.aReceberHonor)} · GPS ${fmt(summary.aReceberGps)} · despesas ${fmt(summary.aReceberDespesa)}`, action: () => setFilterAndReset('ativos') },
    { label: 'GPS adiantada em aberto', value: fmt(summary.gpsAberto), hint: `${summary.gpsClientes} cliente(s) · ver carteira`, action: () => setCarteiraOpen(true) },
    { label: 'Em atraso', value: fmt(summary.atrasadoValor), hint: `${summary.atrasados} contrato(s)`, action: () => setFilterAndReset('atrasados') },
  ]

  const alerts: { n: number; title: string; desc: string; tone: string; action: () => void }[] = [
    { n: summary.atrasados, title: 'Contratos com atraso', desc: `${fmt(summary.atrasadoValor)} vencidos — cobrar ou prorrogar`, tone: 'bg-rose-500', action: () => setFilterAndReset('atrasados') },
    { n: summary.vencendo7, title: 'Parcelas vencem em até 7 dias', desc: 'preparar lembrete de cobrança', tone: 'bg-amber-500', action: () => setFilterAndReset('ativos') },
    { n: summary.guiasAPagar, title: 'Guias de GPS a pagar', desc: `${summary.guiasVencidas} vencida(s) · ${summary.guiasVencendo7} vencendo em 7 dias · ${fmt(summary.guiasAPagarValor)}`, tone: summary.guiasVencidas ? 'bg-rose-500' : 'bg-amber-500', action: () => setCarteiraOpen(true) },
    { n: summary.gpsClientes, title: 'GPS adiantada aguardando reembolso', desc: `${fmt(summary.gpsAberto)} em parcelas de reembolso GPS`, tone: 'bg-amber-500', action: () => setCarteiraOpen(true) },
    { n: summary.despesasClientes, title: 'Despesas financiadas aguardando reembolso', desc: `${fmt(summary.despesasAberto)} em parcelas de reembolso de despesa`, tone: 'bg-amber-500', action: () => setFilterAndReset('despesas') },
    { n: summary.semAssinatura, title: 'Contrato ou procuração sem assinatura', desc: 'registrar assinatura e guardar no Acervo', tone: 'bg-amber-500', action: () => setFilterAndReset('assinatura') },
    { n: summary.aguardandoInss, title: 'Aguardando deferimento do INSS', desc: 'benefício ainda em análise', tone: 'bg-gradient-to-r from-blue-600 to-cyan-500', action: () => setFilterAndReset('ativos') },
  ]

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1240px] space-y-3 px-3 pb-24 pt-1 sm:space-y-4 sm:pb-10 min-[420px]:px-4 sm:px-5">
      <header>
        <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#6f83a0]">
          InoveJuris <span className="text-blue-600">/ Contratos</span>
        </div>
        <h1 className="mt-1 text-[20px] font-extrabold tracking-tight text-[#16263f] sm:text-[30px]">
          Contratos
        </h1>
        <p className="mt-1 max-w-[640px] text-[13px] text-[#6f83a0]">
          Quem contratou, quanto falta receber, a GPS que o escritório adiantou e o que precisa de
          atenção hoje — sem abrir tela por tela.
        </p>
        {!canEdit && (
          <p className="mt-2 inline-flex rounded-full border border-[#e3e8f2] bg-white px-3 py-1.5 text-[12px] font-bold text-[#6f83a0]">
            Só vê — você enxerga tudo e não altera nada.
          </p>
        )}
      </header>

      {gpsSqlMissing && (
        <Note warn>
          A carteira de GPS (guias, datas e arquivos de assinatura, deferimento) ainda não foi
          aplicada no banco. Rode <strong>docs/SQL-CONTRATOS-SYNAPSE-GPS-FORWARD-20261216.sql</strong>{' '}
          para liberar — até lá, contratos e parcelas funcionam e nenhum número de guia é inventado.
        </Note>
      )}
      {despesasSqlMissing && (
        <Note warn>
          As despesas financiadas ainda não foram aplicadas no banco. Rode{' '}
          <strong>docs/SQL-DESPESAS-FINANCIADAS-FORWARD-20261216.sql</strong> para liberar — até lá,
          contratos, parcelas e GPS funcionam e nenhum número de despesa é inventado.
        </Note>
      )}
      {loadError && (
        <Note warn>
          Não foi possível carregar os contratos: {loadError}{' '}
          <button type="button" className="font-extrabold underline" onClick={() => void load()}>
            Tentar de novo
          </button>
        </Note>
      )}

      <section className="rounded-[20px] bg-gradient-to-r from-blue-600 to-cyan-500 p-3.5 sm:rounded-3xl sm:p-6 text-white shadow-[0_6px_20px_rgba(20,35,70,.06)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[17px] font-extrabold sm:text-xl tracking-tight">Carteira de contratos</h2>
            <p className="mt-1 max-w-[560px] text-[12.5px] opacity-90">
              {summary.ativos} contratos em andamento · {summary.atrasados}{' '}
              {summary.atrasados === 1 ? 'precisa' : 'precisam'} de atenção por atraso ·{' '}
              {fmt(summary.gpsAberto)} de GPS adiantada aguardando reembolso.
            </p>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 lg:flex lg:w-auto [&>*]:justify-center">
            {canEdit && (
              <button type="button" onClick={() => setLancarGpsOpen(true)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-sm font-extrabold text-white ring-1 ring-white/40 transition hover:bg-white/25">
                <Plus size={16} /> Lançar GPS adiantada
              </button>
            )}
            {canEdit && (
              <button type="button" onClick={() => setLancarDespesaOpen(true)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-sm font-extrabold text-white ring-1 ring-white/40 transition hover:bg-white/25">
                <ReceiptText size={16} /> Lançar despesa financiada
              </button>
            )}
            <button type="button" onClick={() => setCarteiraOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-sm font-extrabold text-white ring-1 ring-white/40 transition hover:bg-white/25">
              <Wallet size={16} /> Carteira de GPS
            </button>
            {canCreate && (
              <button type="button" onClick={() => { setEditing(null); setWizardOpen(true) }}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-extrabold text-blue-700 transition hover:bg-blue-50">
                <Plus size={16} /> Novo contrato
              </button>
            )}
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-5 sm:gap-2.5 md:grid-cols-3 xl:grid-cols-6">
          {heroStats.map((s) => (
            <button key={s.label} type="button" onClick={s.action}
              className="min-w-0 rounded-2xl border border-white/25 bg-white/15 px-2.5 py-2.5 text-left sm:px-4 sm:py-3.5 text-white transition hover:bg-white/25 sm:px-4 sm:py-3.5">
              <span className="block text-[10px] font-bold uppercase tracking-[0.14em] opacity-85">{s.label}</span>
              <span className="mt-1 block break-words text-[14px] font-extrabold leading-snug tracking-tight min-[420px]:text-[16px] sm:text-[20px]">{s.value}</span>
              <span className="mt-0.5 block text-[11px] opacity-85">{s.hint}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3" aria-label="Alertas">
        {alerts.map((a) => (
          <button key={a.title} type="button" onClick={a.action}
            className={`${CARD} relative overflow-hidden p-3 text-left transition sm:p-3.5 hover:bg-[#f6faff]`}>
            <span className={`absolute inset-x-0 top-0 h-[3px] ${a.tone}`} aria-hidden="true" />
            <span className="block text-[16px] font-extrabold sm:text-[18px] text-[#16263f]">{a.n}</span>
            <span className="mt-0.5 block text-[12.5px] font-bold text-[#16263f]">{a.title}</span>
            <span className="block text-[11.5px] text-[#6f83a0]">{a.desc}</span>
          </button>
        ))}
      </section>

      <section className={`${CARD} overflow-hidden`}>
        <div className="px-3 pt-3 sm:px-5 sm:pt-4">
          <div className="ij-tabbar -mx-1 flex gap-1.5 px-1 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0" role="tablist" aria-label="Filtros de contratos">
            {CONTRACT_FILTERS.map((f) => {
              const n = contracts.filter((c) => matchesFilter(c, f.key, today)).length
              return (
                <button key={f.key} type="button" role="tab" aria-selected={filter === f.key}
                  onClick={() => setFilterAndReset(f.key)}
                  className={filter === f.key
                    ? 'min-h-11 lg:min-h-10 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-3 py-2 text-[12px] sm:px-4 sm:text-[13px] font-bold text-white'
                    : 'min-h-11 lg:min-h-10 rounded-full border border-[#e3e8f2] bg-white px-3 py-2 text-[12px] sm:px-4 sm:text-[13px] font-bold text-[#6f83a0] hover:bg-[#f6faff]'}>
                  {f.label} <span className="text-[12px] font-semibold opacity-75">({n})</span>
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-2 py-3 sm:py-4">
            <div className="relative min-w-0 flex-1 basis-full sm:basis-auto">
              <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="search" value={search} aria-label="Buscar contrato"
                placeholder="Buscar por cliente, produto, NB, requerimento ou processo"
                className={`${INPUT} bg-[#f9fbfe] pl-10`}
                onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
            </div>
            <select value={sort} aria-label="Ordenar contratos"
              className="min-h-11 w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-[13px] font-semibold text-[#16263f] outline-none focus:border-blue-400 sm:w-auto"
              onChange={(e) => { setSort(e.target.value as ContractSort); setPage(1) }}>
              {CONTRACT_SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
        </div>

        {loading ? (
          <p className="px-5 pb-10 text-sm text-[#6f83a0]">Carregando contratos…</p>
        ) : items.length === 0 ? (
          <EmptyState icon={<FileText size={24} />} title="Nenhum contrato aqui"
            text={search
              ? 'Nada encontrado para essa busca neste filtro. Limpe a busca ou troque de aba.'
              : 'Não há contratos nesta situação no momento.'}
            action={canCreate ? (
              <button type="button" className={BTN_GRAD}
                onClick={() => { setEditing(null); setWizardOpen(true) }}>
                <Plus size={16} /> Novo contrato
              </button>
            ) : undefined} />
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-[#e3e8f2] bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb] text-left text-[10px] font-bold uppercase tracking-[0.14em] text-[#6f83a0]">
                    <th className="px-5 py-3">Cliente e caso</th>
                    <th className="px-4 py-3">Situação</th>
                    <th className="px-4 py-3">Honorários</th>
                    <th className="px-4 py-3">A receber</th>
                    <th className="px-4 py-3">Próxima parcela</th>
                    <th className="px-5 py-3 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((c) => {
                    const sit = situacao(c, today)
                    const prox = nextInstallment(c)
                    const hon = honorInstallments(c)
                    const pagas = hon.filter((i) => !isOpenInstallment(i)).length
                    return (
                      <tr key={c.id} tabIndex={0}
                        className="cursor-pointer border-b border-[#eef2f8] last:border-0 hover:bg-[#f6faff]"
                        onClick={() => setOpenId(c.id)}
                        onKeyDown={(e) => { if (e.key === 'Enter') setOpenId(c.id) }}>
                        <td className="px-5 py-3.5">
                          <div className="text-sm font-extrabold text-[#16263f]">{c.clients?.name || 'Cliente'}</div>
                          <div className="text-[11.5px] text-[#6f83a0]">
                            #{c.contractNumber || c.id} · {c.product || ''}
                            {c.inssNB ? ` · NB ${c.inssNB}` : ''}
                            {c.inssProtocol ? ` · req. ${c.inssProtocol}` : ''}
                          </div>
                          <Badges contract={c} />
                        </td>
                        <td className="px-4 py-3.5">
                          <SituacaoPill situacao={sit} />
                          <div className="mt-1 text-[11.5px] text-[#6f83a0]">{c.lawArea || ''}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-extrabold text-[#16263f]">{fmt(honorTotal(c))}</div>
                          <div className="text-[11.5px] text-[#6f83a0]">
                            {pagas} de {hon.length} parcelas de honorários pagas
                          </div>
                          <div className="mt-1.5 h-1.5 min-w-[90px] overflow-hidden rounded-full bg-[#e8eef5]">
                            <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-500"
                              style={{ width: `${progressPercent(c)}%` }} />
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-extrabold text-[#16263f]">{fmt(receivableTotal(c))}</div>
                          <div className="text-[11.5px] text-[#6f83a0]">
                            honorários {fmt(receivableHonor(c))}
                            {receivableGps(c) > 0.005 ? ` + GPS ${fmt(receivableGps(c))}` : ''}
                            {receivableDespesa(c) > 0.005 ? ` + despesas ${fmt(receivableDespesa(c))}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          {prox ? (
                            <>
                              <div className="font-bold text-[#16263f]">{fmtDate(prox.dueDate)}</div>
                              <div className="text-[11.5px] text-[#6f83a0]">
                                {installmentLabel(c, prox)} · {fmt(Number(prox.amount || 0) - Number(prox.amountPaid || 0))}
                                {prox.awaiting_benefit ? ' · aguardando benefício'
                                  : String(prox.dueDate || '') < today
                                    ? <span className="font-bold text-rose-700"> · vencida</span> : ''}
                              </div>
                            </>
                          ) : sit === 'quitado'
                            ? <div className="font-bold text-[#16263f]">Tudo pago</div>
                            : <div className="text-[#6f83a0]">—</div>}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button type="button" className={BTN_SOFT}
                            onClick={(e) => { e.stopPropagation(); setOpenId(c.id) }}>
                            Abrir
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="space-y-2.5 px-3 pb-3 sm:px-4 sm:pb-4 lg:hidden">
              {items.map((c) => {
                const sit = situacao(c, today)
                const prox = nextInstallment(c)
                const hon = honorInstallments(c)
                const pagas = hon.filter((i) => !isOpenInstallment(i)).length
                return (
                  <button key={c.id} type="button" onClick={() => setOpenId(c.id)}
                    className="block w-full rounded-[18px] border border-[#e3e8f2] bg-white p-3 text-left shadow sm:p-4-[0_6px_20px_rgba(20,35,70,.06)]">
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block break-words text-sm font-extrabold text-[#16263f]">
                          {c.clients?.name || 'Cliente'}
                        </span>
                        <span className="block text-[11.5px] text-[#6f83a0]">
                          #{c.contractNumber || c.id} · {c.product || ''}
                          {c.inssNB ? ` · NB ${c.inssNB}` : ''}
                        </span>
                        <Badges contract={c} />
                      </span>
                      <SituacaoPill situacao={sit} />
                    </span>
                    <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-[#e8eef5]">
                      <span className="block h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-500"
                        style={{ width: `${progressPercent(c)}%` }} />
                    </span>
                    <span className="mt-2.5 grid grid-cols-2 gap-2.5 sm:mt-3 sm:gap-3 [&>*]:min-w-0">
                      <span>
                        <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Honorários</span>
                        <span className="block break-words font-extrabold text-[#16263f]">{fmt(honorTotal(c))}</span>
                        <span className="block text-[11.5px] text-[#6f83a0]">{pagas} de {hon.length} pagas</span>
                      </span>
                      <span>
                        <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">A receber</span>
                        <span className="block break-words font-extrabold text-[#16263f]">{fmt(receivableTotal(c))}</span>
                        <span className="block text-[11.5px] text-[#6f83a0]">
                          honorários {fmt(receivableHonor(c))}
                          {receivableGps(c) > 0.005 ? ` + GPS ${fmt(receivableGps(c))}` : ''}
                          {receivableDespesa(c) > 0.005 ? ` + despesas ${fmt(receivableDespesa(c))}` : ''}
                        </span>
                        {prox && (
                          <span className="block text-[11.5px] text-[#6f83a0]">
                            próxima {installmentLabel(c, prox)} · {fmtDate(prox.dueDate)}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eef2f8] px-4 py-3.5 sm:px-5">
              <span className="text-[12.5px] text-[#6f83a0]">
                {filtered.length} contrato(s) · página {currentPage} de {totalPages}
              </span>
              <span className="flex gap-2">
                <button type="button" className={BTN_GHOST} disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}>Anterior</button>
                <button type="button" className={BTN_GHOST} disabled={currentPage >= totalPages}
                  onClick={() => setPage(currentPage + 1)}>Próxima</button>
              </span>
            </div>
          </>
        )}
      </section>

      <p className="px-1 text-[12px] leading-relaxed text-[#6f83a0]">
        <strong className="text-[#40597a]">Escopo:</strong> só contratos da organização ativa, na base
        em uso (produção ou homologação) — environment + organization em toda consulta.{' '}
        <strong className="text-[#40597a]">GPS adiantada vira parcela:</strong> quando o escritório
        paga a guia, nasce uma parcela separada de reembolso GPS neste contrato, ao lado das parcelas
        de honorários. Sem comissão sobre a GPS. Não há conta de cliente nem saldo de cliente.{' '}
        <strong className="text-[#40597a]">Despesa financiada também:</strong> autenticação, xerox,
        deslocamento, combustível ou outra despesa adiantada vira uma parcela própria de reembolso,
        sem comissão — lançável mesmo com parcela já recebida ou contrato quitado, sem tocar em
        parcela paga.{' '}
        <strong className="text-[#40597a]">Sem integração com o Fluxo de Caixa:</strong> a saída do
        pagamento da GPS você lança manualmente no Fluxo de Caixa.
      </p>

      <ContratoDrawer
        contract={openContract}
        today={today}
        canEdit={canEdit}
        canReceive={canReceive}
        bankAccounts={bankAccounts}
        categories={categories}
        userId={user?.id ?? null}
        lawyerName={openContract ? lawyerName(openContract) : ''}
        diseaseNames={openContract ? diseasesByContract.get(openContract.id) || [] : []}
        onClose={() => setOpenId(null)}
        onReload={() => void load()}
        onEdit={(c) => { setEditing(c); setWizardOpen(true) }}
      />
      <ContratoWizard
        isOpen={wizardOpen}
        editing={editing}
        products={products}
        lawyers={lawyers}
        userId={user?.id ?? null}
        onClose={() => setWizardOpen(false)}
        onDone={(id) => { void load(); setOpenId(id) }}
      />
      <CarteiraGpsModal
        isOpen={carteiraOpen}
        onClose={() => setCarteiraOpen(false)}
        contracts={contracts}
        today={today}
        canEdit={canEdit}
        onOpenContract={(c) => { setCarteiraOpen(false); setOpenId(c.id) }}
        onLancar={() => { setCarteiraOpen(false); setLancarGpsOpen(true) }}
        onPagar={(g, c) => setPagarGuia({ g, c })}
      />
      <LancarGpsModal
        isOpen={lancarGpsOpen}
        onClose={() => setLancarGpsOpen(false)}
        contracts={contracts.filter((c) => ['ativo', 'atrasado'].includes(situacao(c, today)))}
        userId={user?.id ?? null}
        onDone={() => void load()}
      />
      <LancarDespesaModal
        isOpen={lancarDespesaOpen}
        onClose={() => setLancarDespesaOpen(false)}
        contracts={contracts.filter((c) => situacao(c, today) !== 'cancelado')}
        userId={user?.id ?? null}
        onDone={() => void load()}
      />
      <PagarGuiaModal
        guide={pagarGuia?.g || null}
        contract={pagarGuia?.c || null}
        onClose={() => setPagarGuia(null)}
        userId={user?.id ?? null}
        onDone={() => void load()}
      />
    </div>
  )
}

export function notifyContractsError(message: string) {
  toast.error(message)
}
