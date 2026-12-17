'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import toast from 'react-hot-toast'
import { Gift, Plus, ReceiptText, Search, X } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { BirthdayCardGenerator } from '@/components/BirthdayCardGenerator'
import { normalizeChildSex, type ChildSex } from '@/lib/birthdays'
import { supabase } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { getTodayBR } from '@/lib/utils'
import { searchPeople, type Person } from '@/lib/clients'
import { newIdempotencyKey } from '@/lib/receber-parcela'
import {
  buildSalvarContratoArgs, CONTRATO_V2_MISSING_MESSAGE, formatSalvarContratoError,
  parseSalvarContratoResult,
} from '@/lib/contrato-transacional'
import {
  buildHonorSchedule, countableBalance, defermentStatus, generalEditLockBanner,
  honorInstallments, installmentKind, isPaidInstallment, isResidualChildInstallment,
  receivedHonor, visibleInstallments, type ContractRow,
} from '@/lib/contratos-synapse'
import {
  EXPENSE_STATUS_LABEL, expenseTypeLabel, validateExpense,
} from '@/lib/despesas-financiadas'
import {
  DespesaFields, draftToInput, emptyExpenseDraft, LancarDespesaModal,
  lancarDespesaFinanciada, type ExpenseDraft,
} from './DespesaModal'
import {
  buildLancarGpsArgs, GPS_SQL_MISSING_MESSAGE, isMissingRelation, parseGpsRpc,
} from '@/lib/gps-plus'
import {
  BTN_GHOST, BTN_GRAD, BTN_SOFT, CurrencyField, fmt, fmtDate, INPUT, Kv, LABEL,
  Note, Pill, Subhead,
} from './ui'

export interface ProductOption { id: number; name: string; law_area_id?: number | null; law_areas?: { name: string } | null }
export interface LawyerOption { id: number; name: string }

interface Props {
  isOpen: boolean
  editing: ContractRow | null
  products: ProductOption[]
  lawyers: LawyerOption[]
  userId?: number | null
  onClose: () => void
  onDone: (contractId: number) => void
}

const STEPS = ['1 · Cliente e caso', '2 · Valor, parcelas, GPS e despesas', '3 · Conferir']

export function ContratoWizard({ isOpen, editing, products, lawyers, userId, onClose, onDone }: Props) {
  const [step, setStep] = useState(1)
  const [client, setClient] = useState<Person | null>(null)
  const [clientSearch, setClientSearch] = useState('')
  const [clientResults, setClientResults] = useState<Person[] | null>(null)
  const [productId, setProductId] = useState<number | null>(null)
  const [lawyerId, setLawyerId] = useState<number | null>(null)
  const [processNumber, setProcessNumber] = useState('')
  const [nb, setNb] = useState('')
  const [protocol, setProtocol] = useState('')
  const [deferment, setDeferment] = useState('aguardando')
  const [defermentDate, setDefermentDate] = useState('')
  const [proBono, setProBono] = useState(false)
  const [financed, setFinanced] = useState(false)
  const [financedBy, setFinancedBy] = useState('Escritório — adianta a GPS')
  const [contractSigned, setContractSigned] = useState(false)
  const [contractSignedAt, setContractSignedAt] = useState('')
  const [proxySigned, setProxySigned] = useState(false)
  const [proxySignedAt, setProxySignedAt] = useState('')
  const [childbirthDate, setChildbirthDate] = useState('')
  const [rnBirthDate, setRnBirthDate] = useState('')
  const [rnName, setRnName] = useState('')
  const [rnSex, setRnSex] = useState<ChildSex>('Feminino')
  const [diseases, setDiseases] = useState<{ id: number; cid_code: string; description: string }[]>([])
  const [diseaseSearch, setDiseaseSearch] = useState('')
  const [diseaseResults, setDiseaseResults] = useState<any[]>([])
  const [total, setTotal] = useState(0)
  const [count, setCount] = useState(12)
  const [firstDue, setFirstDue] = useState('')
  const [indicator, setIndicator] = useState<Person | null>(null)
  const [indicatorSearch, setIndicatorSearch] = useState('')
  const [indicatorResults, setIndicatorResults] = useState<Person[] | null>(null)
  const [commissionBase, setCommissionBase] = useState(0)
  const [commissionPct, setCommissionPct] = useState(10)
  const [commissionOverride, setCommissionOverride] = useState('')
  const [gpsOn, setGpsOn] = useState(false)
  const [gpsAmount, setGpsAmount] = useState(0)
  const [gpsCompetence, setGpsCompetence] = useState('')
  const [gpsDue, setGpsDue] = useState('')
  const [gpsMode, setGpsMode] = useState<'adiantada' | 'a_pagar' | 'cliente'>('adiantada')
  const [gpsPaidDate, setGpsPaidDate] = useState(getTodayBR())
  const [expenses, setExpenses] = useState<ExpenseDraft[]>([])
  const [observations, setObservations] = useState('')
  const [saving, setSaving] = useState(false)
  const [cardOpen, setCardOpen] = useState(false)
  const [despesaOpen, setDespesaOpen] = useState(false)
  const keyRef = useRef('')
  const gpsKeyRef = useRef('')
  const expenseKeysRef = useRef<string[]>([])

  const product = products.find((p) => p.id === productId) || null
  const area = product?.law_areas?.name || editing?.lawArea || ''
  const maternity = String(product?.name || editing?.product || '').toLowerCase().includes('maternidade')
  const areas = useMemo(
    () => [...new Set(products.map((p) => p.law_areas?.name).filter(Boolean))] as string[],
    [products],
  )
  const [areaFilter, setAreaFilter] = useState('')

  useEffect(() => {
    if (!isOpen) return
    keyRef.current = newIdempotencyKey()
    gpsKeyRef.current = newIdempotencyKey()
    setStep(1)
    setClientResults(null)
    setIndicatorResults(null)
    if (editing) {
      setClient(editing.client_id ? {
        id: editing.client_id, name: editing.clients?.name || 'Cliente',
        document: editing.clients?.document || null, roles: ['cliente'], rolesKnown: true,
      } as Person : null)
      setClientSearch(editing.clients?.name || '')
      setProductId(editing.product_id ?? null)
      setAreaFilter(editing.lawArea || '')
      setLawyerId(editing.lawyer_id ?? null)
      setProcessNumber(editing.processNumber || '')
      setNb(editing.inssNB || '')
      setProtocol(editing.inssProtocol || '')
      setDeferment(defermentStatus(editing))
      setDefermentDate(editing.inss_deferment_date || '')
      setProBono(Boolean(editing.isProBono))
      setFinanced(Boolean(editing.isFinanced))
      setFinancedBy(editing.financed_by || 'Escritório — adianta a GPS')
      setContractSigned(Boolean(editing.contractSigned))
      setContractSignedAt(editing.contract_signed_at || '')
      setProxySigned(Boolean(editing.proxySigned))
      setProxySignedAt(editing.proxy_signed_at || '')
      setChildbirthDate(editing.childbirthDate || '')
      setRnBirthDate(editing.rn_birth_date || '')
      setRnName(editing.rn_name || '')
      setRnSex(normalizeChildSex(editing.rn_sex) ?? 'Feminino')
      setTotal(Number(editing.contractValue || 0))
      const open = honorInstallments(editing).filter((i) => countableBalance(visibleInstallments(editing), i) > 0.005)
      setCount(Math.max(1, open.length || Number(editing.installmentsCount || 1)))
      setFirstDue(String(open[0]?.dueDate || '').slice(0, 10) || getTodayBR())
      setIndicator(editing.indicator_id ? {
        id: editing.indicator_id, name: editing.indicators?.name || 'Indicador',
        document: null, roles: ['indicador'], rolesKnown: true,
      } as unknown as Person : null)
      setIndicatorSearch(editing.indicators?.name || '')
      setCommissionBase(Number(editing.base_comissao || 0))
      setCommissionPct(Number(editing.commissionPercent || 0))
      setCommissionOverride(editing.commission_override_value != null
        ? String(editing.commission_override_value) : '')
      setObservations(editing.observations || '')
      setGpsOn(false)
      setExpenses([])
      expenseKeysRef.current = []
      // Doenças já ligadas
      supabase.from('contract_diseases')
        .select('disease_id, diseases(id, cid_code, description)')
        .eq('contract_id', editing.id)
        .then(({ data }: any) => setDiseases(
          (data || []).map((d: any) => d.diseases).filter(Boolean),
        ))
    } else {
      setClient(null); setClientSearch(''); setProductId(null); setAreaFilter('')
      setLawyerId(lawyers[0]?.id ?? null); setProcessNumber(''); setNb(''); setProtocol('')
      setDeferment('aguardando'); setDefermentDate(''); setProBono(false)
      setFinanced(true); setFinancedBy('Escritório — adianta a GPS')
      setContractSigned(false); setContractSignedAt(''); setProxySigned(false); setProxySignedAt('')
      setChildbirthDate(''); setRnBirthDate(''); setRnName(''); setRnSex('Feminino'); setDiseases([])
      setTotal(0); setCount(12)
      const d = new Date(`${getTodayBR()}T12:00:00`); d.setMonth(d.getMonth() + 1)
      setFirstDue(d.toISOString().slice(0, 10))
      setIndicator(null); setIndicatorSearch(''); setCommissionBase(0); setCommissionPct(10)
      setCommissionOverride(''); setGpsOn(false); setGpsAmount(0); setGpsCompetence('')
      setGpsDue(''); setGpsMode('adiantada'); setGpsPaidDate(getTodayBR()); setObservations('')
      setExpenses([])
      expenseKeysRef.current = []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editing])

  // Busca do cliente digitando, sem pré-lista (mockup).
  useEffect(() => {
    const term = clientSearch.trim()
    if (!isOpen || (client && term === client.name)) { setClientResults(null); return }
    const digits = term.replace(/\D/g, '')
    if (term.length < 2 && digits.length < 3) { setClientResults(null); return }
    const t = setTimeout(() => {
      searchPeople(term, { roles: ['cliente'], limit: 10 })
        .then(setClientResults)
        .catch(() => setClientResults([]))
    }, 300)
    return () => clearTimeout(t)
  }, [clientSearch, client, isOpen])

  useEffect(() => {
    const term = indicatorSearch.trim()
    if (!isOpen || (indicator && term === indicator.name) || term.length < 2) {
      setIndicatorResults(null); return
    }
    const t = setTimeout(() => {
      searchPeople(term, { roles: ['indicador'] as any, limit: 10 })
        .then(setIndicatorResults)
        .catch(() => setIndicatorResults([]))
    }, 300)
    return () => clearTimeout(t)
  }, [indicatorSearch, indicator, isOpen])

  useEffect(() => {
    const term = diseaseSearch.trim()
    if (term.length < 2) { setDiseaseResults([]); return }
    const t = setTimeout(() => {
      supabase.from('diseases').select('id, cid_code, description')
        .or(`description.ilike.%${term}%,cid_code.ilike.%${term}%`).limit(8)
        .then(({ data }: any) => setDiseaseResults(data || []))
    }, 300)
    return () => clearTimeout(t)
  }, [diseaseSearch])

  const paidHonor = editing ? receivedHonor(editing) : 0
  const scheduleTotal = proBono ? 0 : Math.max(0, total - paidHonor)
  const schedule = useMemo(
    () => buildHonorSchedule({ total: scheduleTotal, count, firstDue: firstDue || getTodayBR(), proBono }),
    [scheduleTotal, count, firstDue, proBono],
  )
  const commissionValue = commissionOverride.trim()
    ? Number(commissionOverride.replace(',', '.')) || 0
    : Math.round(commissionBase * commissionPct) / 100

  const validateStep = (s: number): string | null => {
    if (s === 1) {
      if (!client) return 'Selecione o cliente pesquisando pelo nome ou CPF.'
      if (!productId && !editing) return 'Selecione o produto.'
      if (maternity && !childbirthDate && !rnBirthDate) {
        return 'Para salário-maternidade, informe a previsão de nascimento ou o nascimento.'
      }
    }
    if (s === 2) {
      if (!proBono && total <= 0) return 'Informe o valor dos honorários (ou marque pró-bono).'
      if (!proBono && scheduleTotal > 0 && !firstDue) return 'Informe o primeiro vencimento.'
      if (gpsOn && !editing) {
        if (!(gpsAmount > 0)) return 'Informe o valor da GPS.'
        if (!/^\d{2}\/\d{4}$/.test(gpsCompetence.trim())) return 'Competência da GPS no formato MM/AAAA.'
        if (!gpsDue) return 'Informe o vencimento da guia de GPS.'
      }
      if (!editing) {
        for (const [idx, d] of expenses.entries()) {
          const err = validateExpense(draftToInput(1, d))
          if (err) return `Despesa ${idx + 1}: ${err}`
        }
      }
    }
    return null
  }

  const save = async () => {
    if (saving) return
    const err = validateStep(1) || validateStep(2)
    if (err) { toast.error(err); return }
    const organizationId = getSessionOrganizationId()
    if (!organizationId) { toast.error('Organização ativa não identificada na sessão. Nada foi gravado.'); return }
    const environment = getAppEnv()
    setSaving(true)
    try {
      // Parcela paga, GPS e excedente existentes vão intactos; só o
      // cronograma aberto de honorários é redesenhado (decisão do mockup).
      // Contrato com árvore residual (1 -> 1.1 -> 1.1.1): a edição geral
      // NÃO redesenha o cronograma — todas as parcelas visíveis voltam
      // intactas, com parent_installment_id/installment_path, para não
      // apagar o desdobramento nem duplicar o saldo da folha.
      const hasTree = editing
        ? visibleInstallments(editing).some(isResidualChildInstallment) : false
      const kept = editing
        ? visibleInstallments(editing)
          .filter((i) => hasTree || installmentKind(i) !== 'honorarios'
            || isPaidInstallment(i) || Number(i.amountPaid || 0) > 0.005)
          .map((i) => ({
            id: i.id, installmentNumber: i.installmentNumber, dueDate: i.dueDate,
            amount: i.amount, amountPaid: i.amountPaid, status: i.status,
            // Despesa grava kind='gps_reembolso' + expense_id; devolver o
            // kind como está mantém a parcela imutável na edição geral.
            kind: installmentKind(i) === 'despesa' ? 'gps_reembolso'
              : i.kind || (installmentKind(i) === 'gps' ? 'gps_reembolso' : 'honorarios'),
            gps_guide_id: i.gps_guide_id ?? null, gps_competence: i.gps_competence ?? null,
            expense_id: i.expense_id ?? null,
            parent_installment_id: i.parent_installment_id ?? null,
            installment_path: i.installment_path ?? null,
            is_excess: Boolean(i.is_excess),
            awaiting_benefit: Boolean(i.awaiting_benefit),
          }))
        : []
      const paidCount = kept.filter((i) => i.kind === 'honorarios').length
      // Número é único no contrato entre todos os tipos: honorário novo
      // nunca cai no número de parcela mantida (paga/GPS/excedente).
      const keptNumbers = new Set(kept.map((i) => Number(i.installmentNumber)).filter((n) => n > 0))
      let candidate = paidCount + 1
      const fresh = (hasTree ? [] : schedule).map((s) => {
        while (keptNumbers.has(candidate)) candidate += 1
        const installmentNumber = candidate
        keptNumbers.add(installmentNumber)
        candidate += 1
        return {
          installmentNumber, dueDate: s.dueDate, amount: s.amount,
          amountPaid: 0, status: 'Aberto', kind: 'honorarios',
        }
      })
      const contractData: Record<string, unknown> = {
        client_id: client!.id,
        product_id: productId,
        product: product?.name || editing?.product || 'Não informado',
        lawArea: area || 'Não informada',
        status: editing?.status && String(editing.status).toLowerCase() !== 'cancelado'
          ? editing.status : 'Aberto',
        launchDate: editing?.launchDate || getTodayBR(),
        contractDate: editing?.contractDate || getTodayBR(),
        processNumber: processNumber || null,
        contractValue: proBono ? 0 : total,
        base_comissao: indicator ? commissionBase : 0,
        commissionPercent: indicator && !proBono ? commissionPct : 0,
        commission_override_value: indicator && commissionOverride.trim() ? commissionValue : null,
        paymentMethod: schedule.length > 1 ? 'Parcelado' : 'À Vista',
        installmentsCount: Math.max(1, paidCount + (hasTree ? 0 : schedule.length)),
        isProBono: proBono,
        // Despesa financiada no passo 2 marca Financiado automaticamente.
        isFinanced: financed || expenses.length > 0,
        financed_by: financed || expenses.length > 0
          ? financedBy || 'Escritório — adianta despesas' : null,
        contractSigned, proxySigned,
        contract_signed_at: contractSigned ? contractSignedAt || null : null,
        proxy_signed_at: proxySigned ? proxySignedAt || null : null,
        inssProtocol: protocol || null,
        inssNB: nb || null,
        inssDeferred: deferment === 'deferido',
        inss_deferment_status: deferment,
        inss_deferment_date: defermentDate || null,
        childbirthDate: maternity ? childbirthDate || null : null,
        rn_birth_date: maternity ? rnBirthDate || null : null,
        rn_name: maternity ? rnName || null : null,
        rn_sex: maternity ? rnSex : null,
        indicator_id: indicator?.id ?? null,
        lawyer_id: lawyerId,
        observations: observations || null,
        updated_by: userId ?? null,
      }
      if (!editing) contractData.created_by = userId ?? null
      const { data, error } = await supabase.rpc('app_salvar_contrato_v2', buildSalvarContratoArgs({
        contractId: editing?.id ?? null,
        contract: contractData,
        installments: [...kept, ...fresh],
        diseaseIds: diseases.map((d) => d.id),
        idempotencyKey: keyRef.current || newIdempotencyKey(),
        environment, organizationId,
      }))
      if (error) {
        throw new Error(isMissingRelation(error) ? CONTRATO_V2_MISSING_MESSAGE : formatSalvarContratoError(error))
      }
      const parsed = parseSalvarContratoResult(data)
      if (!parsed.ok) throw new Error(parsed.error)

      if (gpsOn && !editing) {
        const gpsRes = await supabase.rpc('app_lancar_gps_v1', buildLancarGpsArgs({
          contractId: parsed.contractId, competence: gpsCompetence, dueDate: gpsDue,
          amount: gpsAmount,
          paidBy: gpsMode === 'cliente' ? 'cliente' : 'escritorio',
          paidDate: gpsMode === 'a_pagar' ? undefined : gpsPaidDate,
          paidAmount: gpsMode === 'a_pagar' ? undefined : gpsAmount,
          awaitingBenefit: gpsMode === 'adiantada' && deferment === 'aguardando',
          environment, organizationId, userId,
          idempotencyKey: gpsKeyRef.current || newIdempotencyKey(),
        }))
        if (gpsRes.error || parseGpsRpc(gpsRes.data, '').ok === false) {
          toast.error(isMissingRelation(gpsRes.error)
            ? `Contrato criado, mas a GPS não: ${GPS_SQL_MISSING_MESSAGE}`
            : 'Contrato criado, mas a GPS não foi lançada. Lance pela aba GPS do contrato.')
        }
      }
      if (!editing && expenses.length > 0) {
        // Cada despesa nasce pela operação própria (despesa + parcela de
        // reembolso, idempotente), depois do contrato existir.
        const created: ContractRow = {
          id: parsed.contractId,
          client_id: client!.id,
          clients: { name: client!.name },
        }
        let launched = 0
        for (const [idx, draft] of expenses.entries()) {
          try {
            if (!expenseKeysRef.current[idx]) {
              expenseKeysRef.current[idx] = newIdempotencyKey()
            }
            await lancarDespesaFinanciada({
              contract: created, draft, userId,
              idempotencyKey: expenseKeysRef.current[idx],
            })
            launched += 1
          } catch (e: any) {
            toast.error(
              `Contrato criado, mas a despesa ${idx + 1} (${expenseTypeLabel(draft.type)}) não: `
              + `${e?.message || 'erro ao lançar'} Lance pelo detalhe do contrato, na aba Despesas.`)
          }
        }
        if (launched === expenses.length) {
          toast.success(expenses.length === 1
            ? 'Despesa financiada lançada: nasceu a parcela de reembolso.'
            : `${expenses.length} despesas financiadas lançadas, cada uma com sua parcela de reembolso.`)
        }
      }
      toast.success(editing ? 'Caso atualizado sem tocar parcela paga.' : 'Contrato criado.')
      onDone(parsed.contractId)
      onClose()
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao salvar o contrato. Nada foi confirmado.')
    } finally { setSaving(false) }
  }

  const switchRow = (
    label: string, hint: string, checked: boolean, onChange: (v: boolean) => void,
  ) => (
    <label className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-[#e3e8f2] bg-[#f9fbfe] px-4 py-3">
      <span>
        <span className="block text-sm font-extrabold text-[#16263f]">{label}</span>
        <span className="block text-[12px] text-[#6f83a0]">{hint}</span>
      </span>
      <input type="checkbox" className="h-5 w-5 shrink-0 accent-blue-600" checked={checked}
        onChange={(e) => onChange(e.target.checked)} aria-label={label} />
    </label>
  )

  const personResults = (
    results: Person[] | null, term: string, onPick: (p: Person) => void, papel: string,
  ) => {
    const digits = term.replace(/\D/g, '')
    if (term.trim().length < 2 && digits.length < 3) {
      return (
        <div className="mt-2 rounded-xl border border-[#e3e8f2] bg-[#f6faff] px-3.5 py-3 text-[12.5px] text-[#6f83a0]">
          Digite o nome ou os números do CPF na caixa acima — a pessoa é localizada conforme você
          digita. Nenhuma listagem fica aberta antes.
        </div>
      )
    }
    if (results === null) return <div className="mt-2 text-[12.5px] text-[#6f83a0]">Buscando…</div>
    return (
      <div className="mt-2 overflow-hidden rounded-xl border border-[#e3e8f2]">
        {results.map((p) => (
          <button key={p.id} type="button" onClick={() => onPick(p)}
            className="flex min-h-[44px] w-full items-center justify-between gap-3 border-b border-[#eef2f8] bg-white px-3.5 py-3 text-left last:border-0 hover:bg-[#f6faff]">
            <span>
              <span className="block text-sm font-bold text-[#16263f]">{p.name}</span>
              <span className="block text-[11.5px] text-[#6f83a0]">
                {p.document ? `CPF ${p.document} · ` : ''}papel {papel} em Parceiros
              </span>
            </span>
            <Pill tone="ativo">Selecionar</Pill>
          </button>
        ))}
        <Link href="/parceiros"
          className="flex min-h-[44px] w-full items-center justify-between gap-3 bg-[#f9fbfe] px-3.5 py-3 text-left hover:bg-[#f6faff]">
          <span>
            <span className="block text-sm font-bold text-[#16263f]">
              {results.length === 0 ? 'Nenhuma pessoa encontrada' : 'Pessoa nova?'}
            </span>
            <span className="block text-[11.5px] text-[#6f83a0]">
              Cadastrar “{term.trim()}” em Parceiros (papel {papel}) e voltar aqui
            </span>
          </span>
          <Pill tone="gps">Cadastrar</Pill>
        </Link>
      </div>
    )
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose}
      title={editing ? `Editar caso — ${editing.clients?.name || ''}` : 'Novo contrato'}
      className="max-w-3xl">
      <div className="space-y-5">
        <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:gap-2" aria-label="Passos">
          {STEPS.map((s, i) => (
            <span key={s} className={step === i + 1
              ? 'flex min-h-[44px] items-center justify-center rounded-2xl bg-gradient-to-r from-blue-600 to-cyan-500 px-2 py-2 text-center text-[11.5px] font-bold leading-tight text-white sm:min-h-0 sm:rounded-full sm:px-4 sm:text-[13px]'
              : 'flex min-h-[44px] items-center justify-center rounded-2xl border border-[#e3e8f2] bg-white px-2 py-2 text-center text-[11.5px] font-bold leading-tight text-[#6f83a0] sm:min-h-0 sm:rounded-full sm:px-4 sm:text-[13px]'}>
              {s}
            </span>
          ))}
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className={LABEL} htmlFor="wiz-cliente">Cliente — pesquise por nome ou CPF</label>
              <div className="relative">
                <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input id="wiz-cliente" type="search" autoComplete="off"
                  className={`${INPUT} pl-10`} value={clientSearch}
                  placeholder="Digite o nome ou os números do CPF"
                  onChange={(e) => { setClientSearch(e.target.value); if (client && e.target.value !== client.name) setClient(null) }} />
              </div>
              {client ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3">
                  <span className="text-sm text-[#16263f]">
                    <strong>{client.name}</strong>
                    {client.document ? <span className="text-[#6f83a0]"> · CPF {client.document} · papel Cliente</span> : null}
                  </span>
                  <span className="flex items-center gap-2">
                    <Pill tone="paga">Cliente selecionado</Pill>
                    <button type="button" className={BTN_SOFT}
                      onClick={() => { setClient(null); setClientSearch('') }}>Trocar</button>
                  </span>
                </div>
              ) : personResults(clientResults, clientSearch, (p) => {
                setClient(p); setClientSearch(p.name); setClientResults(null)
              }, 'Cliente')}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="wiz-area">Área</label>
                <select id="wiz-area" className={INPUT} value={areaFilter}
                  onChange={(e) => { setAreaFilter(e.target.value); setProductId(null) }}>
                  <option value="">Todas as áreas</option>
                  {areas.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL} htmlFor="wiz-produto">Produto</label>
                <select id="wiz-produto" className={INPUT} value={productId ?? ''}
                  onChange={(e) => setProductId(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">Selecione o produto</option>
                  {products
                    .filter((p) => !areaFilter || p.law_areas?.name === areaFilter)
                    .map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </div>
            {maternity && (
              <div className="rounded-[18px] border border-pink-200 bg-pink-50/60 p-4">
                <Subhead>Salário-maternidade — bebê</Subhead>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className={LABEL} htmlFor="wiz-prev">Previsão de nascimento</label>
                    <input id="wiz-prev" type="date" className={INPUT} value={childbirthDate}
                      onChange={(e) => setChildbirthDate(e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL} htmlFor="wiz-rn-data">Nascimento do recém-nascido</label>
                    <input id="wiz-rn-data" type="date" className={INPUT} value={rnBirthDate}
                      onChange={(e) => setRnBirthDate(e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL} htmlFor="wiz-rn-nome">Nome do recém-nascido</label>
                    <input id="wiz-rn-nome" className={INPUT} value={rnName}
                      onChange={(e) => setRnName(e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL} htmlFor="wiz-rn-sexo">Sexo da criança</label>
                    <select id="wiz-rn-sexo" className={INPUT} value={rnSex}
                      onChange={(e) => setRnSex(e.target.value as ChildSex)}>
                      <option value="Feminino">Feminino</option>
                      <option value="Masculino">Masculino</option>
                    </select>
                  </div>
                </div>
                <button type="button" onClick={() => setCardOpen(true)}
                  className={`mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-5 sm:w-auto py-2.5 text-sm font-extrabold text-white hover:brightness-105 ${rnSex === 'Feminino' ? 'bg-pink-500' : 'bg-blue-600'}`}>
                  <Gift size={16} /> Gerar Card
                </button>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="wiz-adv">Advogado responsável</label>
                <select id="wiz-adv" className={INPUT} value={lawyerId ?? ''}
                  onChange={(e) => setLawyerId(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">Selecione</option>
                  {lawyers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL} htmlFor="wiz-proc">Número do processo judicial (se já existir)</label>
                <input id="wiz-proc" className={INPUT} value={processNumber} placeholder="Pode deixar em branco"
                  onChange={(e) => setProcessNumber(e.target.value)} />
              </div>
            </div>
            <div>
              <label className={LABEL} htmlFor="wiz-doenca">Doenças ligadas</label>
              <div className="mb-2 flex flex-wrap gap-2">
                {diseases.map((d) => (
                  <span key={d.id} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-blue-200 bg-[#edf5ff] px-3 py-1.5 text-[12px] font-bold text-blue-700 sm:min-h-0">
                    {d.cid_code} - {d.description}
                    <button type="button" aria-label={`Remover ${d.description}`}
                      onClick={() => setDiseases(diseases.filter((x) => x.id !== d.id))}>
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
              <input id="wiz-doenca" className={INPUT} value={diseaseSearch}
                placeholder="Digite o CID ou o nome da doença"
                onChange={(e) => setDiseaseSearch(e.target.value)} />
              {diseaseResults.length > 0 && (
                <div className="mt-2 overflow-hidden rounded-xl border border-[#e3e8f2]">
                  {diseaseResults.map((d) => (
                    <button key={d.id} type="button"
                      className="block min-h-[44px] w-full border-b border-[#eef2f8] bg-white px-3.5 py-2.5 text-left text-sm last:border-0 hover:bg-[#f6faff]"
                      onClick={() => {
                        if (!diseases.some((x) => x.id === d.id)) setDiseases([...diseases, d])
                        setDiseaseSearch(''); setDiseaseResults([])
                      }}>
                      <strong>{d.cid_code}</strong> - {d.description}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Subhead>Benefício e INSS</Subhead>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="wiz-nb">Número do benefício (NB)</label>
                <input id="wiz-nb" className={INPUT} value={nb} placeholder="Ainda sem NB"
                  onChange={(e) => setNb(e.target.value)} />
              </div>
              <div>
                <label className={LABEL} htmlFor="wiz-req">Número do requerimento</label>
                <input id="wiz-req" className={INPUT} value={protocol} placeholder="Protocolo do INSS"
                  onChange={(e) => setProtocol(e.target.value)} />
              </div>
              <div>
                <label className={LABEL} htmlFor="wiz-def">Houve deferimento do INSS?</label>
                <select id="wiz-def" className={INPUT} value={deferment}
                  onChange={(e) => setDeferment(e.target.value)}>
                  <option value="aguardando">Ainda não — aguardando</option>
                  <option value="deferido">Sim — deferido</option>
                  <option value="indeferido">Não — indeferido</option>
                  <option value="nao_se_aplica">Não se aplica</option>
                </select>
              </div>
              <div>
                <label className={LABEL} htmlFor="wiz-def-data">Data do deferimento</label>
                <input id="wiz-def-data" type="date" className={INPUT} value={defermentDate}
                  onChange={(e) => setDefermentDate(e.target.value)} />
              </div>
            </div>
            <Subhead>Condições do caso</Subhead>
            <div className="space-y-3">
              {switchRow('Pró-bono', 'Atendimento sem honorários (sem parcelas). A GPS adiantada pode coexistir.', proBono, setProBono)}
              {switchRow('Financiado', 'Escritório ou terceiro adianta custos, como a GPS.', financed, setFinanced)}
              {financed && (
                <div>
                  <label className={LABEL} htmlFor="wiz-fin">Quem financia / o que é adiantado</label>
                  <input id="wiz-fin" className={INPUT} value={financedBy}
                    onChange={(e) => setFinancedBy(e.target.value)} />
                </div>
              )}
            </div>
            <Subhead>Assinaturas</Subhead>
            <div className="grid gap-4 sm:grid-cols-2">
              {switchRow('Contrato assinado', 'Contrato de honorários', contractSigned, setContractSigned)}
              {switchRow('Procuração assinada', 'Procuração', proxySigned, setProxySigned)}
              {contractSigned && (
                <div>
                  <label className={LABEL} htmlFor="wiz-ass-c">Data da assinatura do contrato</label>
                  <input id="wiz-ass-c" type="date" className={INPUT} value={contractSignedAt}
                    onChange={(e) => setContractSignedAt(e.target.value)} />
                </div>
              )}
              {proxySigned && (
                <div>
                  <label className={LABEL} htmlFor="wiz-ass-p">Data da assinatura da procuração</label>
                  <input id="wiz-ass-p" type="date" className={INPUT} value={proxySignedAt}
                    onChange={(e) => setProxySignedAt(e.target.value)} />
                </div>
              )}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            {editing && generalEditLockBanner(editing, getTodayBR()) && (
              <Note warn>{generalEditLockBanner(editing, getTodayBR())}</Note>
            )}
            {editing && paidHonor > 0.005 && (
              <Note>
                Já recebido em honorários: <strong>{fmt(paidHonor)}</strong>. Parcela paga é imutável —
                o cronograma abaixo redesenha só o que falta ({fmt(scheduleTotal)}).
              </Note>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className={LABEL}>Honorários contratados</label>
                <CurrencyField value={total} onChange={setTotal} disabled={proBono} />
              </div>
              <div>
                <label className={LABEL} htmlFor="wiz-qtd">Parcelas de honorários</label>
                <input id="wiz-qtd" type="number" min={1} max={120} className={INPUT} value={count}
                  disabled={proBono}
                  onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 1))} />
              </div>
              <div>
                <label className={LABEL} htmlFor="wiz-primeiro">Primeiro vencimento</label>
                <input id="wiz-primeiro" type="date" className={INPUT} value={firstDue} disabled={proBono}
                  onChange={(e) => setFirstDue(e.target.value)} />
              </div>
            </div>
            <Subhead hint="papel Indicador em Parceiros">Comissão do indicador</Subhead>
            <div>
              <label className={LABEL} htmlFor="wiz-ind">Indicador — pesquise por nome ou CPF</label>
              <input id="wiz-ind" type="search" autoComplete="off" className={INPUT}
                value={indicatorSearch} placeholder="Sem indicador? Deixe em branco"
                onChange={(e) => {
                  setIndicatorSearch(e.target.value)
                  if (indicator && e.target.value !== indicator.name) setIndicator(null)
                  if (!e.target.value.trim()) setIndicator(null)
                }} />
              {indicator ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3">
                  <strong className="text-sm text-[#16263f]">{indicator.name}</strong>
                  <button type="button" className={BTN_SOFT}
                    onClick={() => { setIndicator(null); setIndicatorSearch('') }}>Remover</button>
                </div>
              ) : indicatorSearch.trim() ? personResults(indicatorResults, indicatorSearch, (p) => {
                setIndicator(p); setIndicatorSearch(p.name); setIndicatorResults(null)
              }, 'Indicador') : null}
            </div>
            {indicator && (
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className={LABEL}>Base da comissão (digitada)</label>
                  <CurrencyField value={commissionBase} onChange={setCommissionBase} />
                  <p className="mt-1 text-[11.5px] text-[#6f83a0]">
                    Pode ficar abaixo do valor fechado ({fmt(total)}); o percentual incide sobre esta base.
                  </p>
                </div>
                <div>
                  <label className={LABEL} htmlFor="wiz-pct">Percentual sobre a base</label>
                  <input id="wiz-pct" type="number" min={0} max={100} step="0.5" className={INPUT}
                    value={commissionPct} onChange={(e) => setCommissionPct(Number(e.target.value) || 0)} />
                </div>
                <div>
                  <label className={LABEL} htmlFor="wiz-override">Valor fechado da comissão (opcional)</label>
                  <input id="wiz-override" className={INPUT} value={commissionOverride}
                    placeholder="Se preencher, manda este valor"
                    onChange={(e) => setCommissionOverride(e.target.value)} />
                  <p className="mt-1 text-[11.5px] text-[#6f83a0]">
                    Comissão: <strong>{fmt(commissionValue)}</strong>, só sobre honorários, gerada
                    conforme o cliente paga. GPS e excedente não geram comissão.
                  </p>
                </div>
              </div>
            )}
            {!editing && (
              <>
                <Subhead>GPS</Subhead>
                {switchRow('Tem GPS neste contrato',
                  'Guia a pagar, paga pelo cliente ou adiantada pelo escritório (vira parcela de reembolso).',
                  gpsOn, setGpsOn)}
                {gpsOn && (
                  <div className="space-y-4 rounded-[18px] border border-cyan-200 bg-cyan-50/50 p-3.5 sm:p-4">
                    <div className="ij-tabbar -mx-1 flex gap-2 px-1 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0">
                      {([
                        ['adiantada', 'Escritório já adiantou'],
                        ['a_pagar', 'Guia a pagar'],
                        ['cliente', 'Cliente pagou'],
                      ] as const).map(([key, label]) => (
                        <button key={key} type="button" onClick={() => setGpsMode(key)}
                          className={gpsMode === key
                            ? 'min-h-11 lg:min-h-10 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-[13px] font-bold text-white'
                            : 'min-h-11 lg:min-h-10 rounded-full border border-[#e3e8f2] bg-white px-4 py-2 text-[13px] font-bold text-[#6f83a0]'}>
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div>
                        <label className={LABEL}>Valor da guia</label>
                        <CurrencyField value={gpsAmount} onChange={setGpsAmount} />
                      </div>
                      <div>
                        <label className={LABEL} htmlFor="wiz-gps-comp">Competência (MM/AAAA)</label>
                        <input id="wiz-gps-comp" className={INPUT} value={gpsCompetence} placeholder="01/2027"
                          onChange={(e) => setGpsCompetence(e.target.value)} />
                      </div>
                      <div>
                        <label className={LABEL} htmlFor="wiz-gps-venc">Vencimento da guia</label>
                        <input id="wiz-gps-venc" type="date" className={INPUT} value={gpsDue}
                          onChange={(e) => setGpsDue(e.target.value)} />
                      </div>
                      {gpsMode !== 'a_pagar' && (
                        <div>
                          <label className={LABEL} htmlFor="wiz-gps-pago">Data do pagamento</label>
                          <input id="wiz-gps-pago" type="date" className={INPUT} value={gpsPaidDate}
                            onChange={(e) => setGpsPaidDate(e.target.value)} />
                        </div>
                      )}
                    </div>
                    {gpsMode === 'adiantada' && (
                      <p className="text-[12.5px] text-[#40597a]">
                        Nasce uma parcela de reembolso GPS de <strong>{fmt(gpsAmount)}</strong>, sem
                        comissão, ao lado das parcelas de honorários. A saída do pagamento você lança
                        manualmente no Fluxo de Caixa.
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
            <>
              <Subhead hint="cada despesa vira uma parcela própria de reembolso, sem comissão">
                Despesas financiadas
              </Subhead>
              {editing && (editing.expenses?.length || 0) > 0 && (
                <div className="space-y-2">
                  {editing.expenses!.map((e) => (
                    <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] border border-[#e3e8f2] bg-[#f9fbfe] px-4 py-3">
                      <span className="min-w-0">
                        <span className="block text-sm font-extrabold text-[#16263f]">
                          {expenseTypeLabel(e.type)} · {fmt(Number(e.amount || 0))}
                        </span>
                        <span className="block text-[12px] text-[#6f83a0]">
                          {e.description} · vence {fmtDate(String(e.due_date || '').slice(0, 10))}
                          {' · '}{EXPENSE_STATUS_LABEL[String(e.status || '')] || e.status || 'Aguardando reembolso'}
                        </span>
                      </span>
                      <Pill tone="gps">Parcela de reembolso</Pill>
                    </div>
                  ))}
                </div>
              )}
              {editing ? (
                <div className="rounded-[18px] border border-amber-200 bg-amber-50/50 p-4">
                  <p className="text-[13px] text-[#40597a]">
                    Adiantou GPS, autenticação, xerox, deslocamento, combustível ou despesa
                    extrajudicial pelo cliente? Lance aqui, em <strong>operação separada</strong> da
                    edição geral: nasce só a parcela de reembolso, <strong>mesmo com parcela já
                    recebida ou contrato quitado</strong>, sem tocar em parcela paga e sem precisar
                    salvar as alterações do caso.
                  </p>
                  <button type="button" className={`${BTN_SOFT} mt-3`}
                    onClick={() => setDespesaOpen(true)}>
                    <ReceiptText size={15} /> Lançar despesa financiada
                  </button>
                </div>
              ) : expenses.length === 0 ? (
                <div className="rounded-[18px] border border-amber-200 bg-amber-50/50 p-4">
                  <p className="text-[13px] text-[#40597a]">
                    Adiantou GPS, autenticação, xerox, deslocamento, combustível ou despesa
                    extrajudicial pelo cliente? Adicione a despesa aqui: ela nasce como{' '}
                    <strong>parcela de reembolso</strong> ao lado das de honorários e o contrato
                    fica <strong>Financiado</strong> automaticamente. Dá para lançar depois também,
                    pelo detalhe do contrato — mesmo com parcela recebida ou contrato quitado.
                  </p>
                  <button type="button" className={`${BTN_SOFT} mt-3`}
                    onClick={() => setExpenses([emptyExpenseDraft()])}>
                    <ReceiptText size={15} /> Lançar despesa financiada
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {expenses.map((d, idx) => (
                    <div key={idx} className="rounded-[18px] border border-amber-200 bg-amber-50/50 p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-[#16263f]">
                          Despesa {idx + 1} · {expenseTypeLabel(d.type)}
                          {d.amount > 0 ? ` · ${fmt(d.amount)}` : ''}
                        </span>
                        <button type="button" className={BTN_SOFT}
                          onClick={() => setExpenses(expenses.filter((_, i) => i !== idx))}>
                          <X size={15} /> Remover
                        </button>
                      </div>
                      <DespesaFields draft={d} idPrefix={`wiz-despesa-${idx}`}
                        onChange={(next) => setExpenses(
                          expenses.map((x, i) => (i === idx ? next : x)))} />
                      <p className="mt-3 text-[12.5px] text-[#40597a]">
                        Prévia: nasce uma parcela de reembolso de despesa de{' '}
                        <strong>{fmt(d.amount)}</strong>, vencimento {fmtDate(d.dueDate)}, sem
                        comissão. Comprovante no Acervo, na pasta do cliente.
                      </p>
                    </div>
                  ))}
                  <button type="button" className={BTN_SOFT}
                    onClick={() => setExpenses([...expenses, emptyExpenseDraft()])}>
                    <Plus size={15} /> Lançar outra despesa financiada
                  </button>
                </div>
              )}
            </>
            <div>
              <label className={LABEL} htmlFor="wiz-obs">Observações</label>
              <textarea id="wiz-obs" className={INPUT} rows={3} value={observations}
                onChange={(e) => setObservations(e.target.value)} />
            </div>
            <Subhead>Prévia das parcelas</Subhead>
            {previewTable()}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Kv label="Cliente" value={client?.name || '—'} />
              <Kv label="Produto" value={product?.name || editing?.product || '—'} />
              <Kv label="Área" value={area || '—'} />
              <Kv label="Advogado" value={lawyers.find((l) => l.id === lawyerId)?.name || '—'} />
              <Kv label="Honorários" value={proBono ? 'Pró-bono — sem honorários' : fmt(total)} />
              <Kv label="Parcelas" value={proBono ? 'Nenhuma' : `${schedule.length} de honorários`} />
              <Kv label="Comissão" value={indicator ? `${fmt(commissionValue)} para ${indicator.name}` : 'Sem indicador'} />
              <Kv label="GPS" value={gpsOn && !editing
                ? `${fmt(gpsAmount)} · competência ${gpsCompetence} · ${gpsMode === 'adiantada' ? 'adiantada pelo escritório' : gpsMode === 'a_pagar' ? 'a pagar' : 'paga pelo cliente'}`
                : 'Sem GPS inicial'} />
              <Kv label="NB / requerimento" value={`${nb || 'sem NB'} / ${protocol || 'sem requerimento'}`} />
              <Kv label="Deferimento" value={deferment} />
              <Kv label="Assinaturas" value={`Contrato ${contractSigned ? 'assinado' : 'pendente'} · Procuração ${proxySigned ? 'assinada' : 'pendente'}`} />
              <Kv label="Financiado" value={financed || expenses.length > 0
                ? financedBy || 'Escritório — adianta despesas' : 'Não'} />
              <Kv label="Despesas financiadas" value={!editing && expenses.length > 0
                ? expenses.map((d) => `${expenseTypeLabel(d.type)} ${fmt(d.amount)} · vence ${fmtDate(d.dueDate)}`).join(' · ')
                : editing && (editing.expenses?.length || 0) > 0
                  ? editing.expenses!.map((e) => `${expenseTypeLabel(e.type)} ${fmt(Number(e.amount || 0))} · vence ${fmtDate(String(e.due_date || '').slice(0, 10))}`).join(' · ') + ' — já lançada(s), sem mudança nesta edição'
                  : 'Nenhuma'} />
            </div>
            {maternity && (
              <Note>
                Salário-maternidade: previsão {childbirthDate ? fmtDate(childbirthDate) : '—'}
                {rnName ? ` · recém-nascido ${rnName}` : ''}{` · sexo ${rnSex}`}
                {rnBirthDate ? ` · nasceu em ${fmtDate(rnBirthDate)}` : ''}.
              </Note>
            )}
            <Subhead>Parcelas que vão nascer</Subhead>
            {previewTable()}
            <Note>
              Escopo: só contratos da organização ativa, na base em uso (produção ou homologação) —
              environment + organization em toda gravação. Parcela paga é imutável e contrato com
              pagamento ou GPS adiantada em aberto não cancela.
            </Note>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 border-t border-[#eef2f8] pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between [&>*]:w-full sm:[&>*]:w-auto">
          <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
          <span className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap [&>*]:w-full sm:[&>*]:w-auto">
            {step > 1 && (
              <button type="button" className={BTN_GHOST} onClick={() => setStep(step - 1)}>Voltar</button>
            )}
            {step < 3 ? (
              <button type="button" className={BTN_GRAD} onClick={() => {
                const err = validateStep(step)
                if (err) { toast.error(err); return }
                setStep(step + 1)
              }}>
                Continuar
              </button>
            ) : (
              <button type="button" className={BTN_GRAD} onClick={save} disabled={saving}>
                {saving ? 'Gravando…' : editing ? 'Salvar alterações' : 'Criar contrato'}
              </button>
            )}
          </span>
        </div>
      </div>

      {editing && (
        <LancarDespesaModal isOpen={despesaOpen} onClose={() => setDespesaOpen(false)}
          contracts={[editing]} fixedContract={editing} userId={userId}
          onDone={() => { setDespesaOpen(false); onDone(editing.id); onClose() }} />
      )}
      {cardOpen && (
        <BirthdayCardGenerator
          clientName={rnName || 'Recém-nascido'}
          clientId={editing ? `maternity_${editing.id}` : 'maternity_0'}
          childSex={rnSex}
          onClose={() => setCardOpen(false)}
        />
      )}
    </Modal>
  )

  function previewTable() {
    const gpsRow = gpsOn && !editing && gpsMode === 'adiantada' && gpsAmount > 0
    const expenseRows = !editing ? expenses.filter((d) => d.amount > 0) : []
    if (!schedule.length && !gpsRow && !expenseRows.length) {
      return (
        <p className="text-sm text-[#6f83a0]">
          {proBono ? 'Pró-bono: nenhuma parcela de honorários.' : 'Nenhuma parcela na prévia.'}
          {gpsOn && gpsMode !== 'adiantada' ? ' A guia de GPS fica cadastrada sem parcela de reembolso.' : ''}
        </p>
      )
    }
    return (
      <>
      {/* Celular: previa em cartoes, sem rolagem de lado */}
      <div className="space-y-2 sm:hidden">
        {schedule.slice(0, 6).map((s) => (
          <div key={`m-${s.installmentNumber}`} className="rounded-2xl border border-[#e3e8f2] bg-white px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Pill tone="honorarios">Honorários</Pill>
              <span className="break-words text-sm font-extrabold text-[#16263f]">{fmt(s.amount)}</span>
            </div>
            <p className="mt-1.5 text-[12.5px] font-semibold text-[#16263f]">
              Parcela {s.installmentNumber} de {schedule.length} · vence em {fmtDate(s.dueDate)}
            </p>
          </div>
        ))}
        {schedule.length > 6 && (
          <p className="px-1 text-[12.5px] text-[#6f83a0]">
            … e mais {schedule.length - 6} parcelas mensais de honorários de{' '}
            {fmt(schedule[6].amount)}, última em {fmtDate(schedule[schedule.length - 1].dueDate)}.
          </p>
        )}
        {gpsRow && (
          <div className="rounded-2xl border border-cyan-200 bg-cyan-50/50 px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Pill tone="gps">Reembolso GPS</Pill>
              <span className="break-words text-sm font-extrabold text-[#16263f]">{fmt(gpsAmount)}</span>
            </div>
            <p className="mt-1.5 text-[12.5px] font-semibold text-[#16263f]">
              Competência {gpsCompetence} · vence em {fmtDate(gpsDue)} · sem comissão
            </p>
          </div>
        )}
        {expenseRows.map((d, idx) => (
          <div key={`m-despesa-${idx}`} className="rounded-2xl border border-amber-200 bg-amber-50/50 px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Pill tone="despesa">Reembolso de despesa</Pill>
              <span className="break-words text-sm font-extrabold text-[#16263f]">{fmt(d.amount)}</span>
            </div>
            <p className="ij-break mt-1.5 text-[12.5px] font-semibold text-[#16263f]">
              {expenseTypeLabel(d.type)}
              {d.description.trim() ? ` — ${d.description.trim()}` : ''} · vence em {fmtDate(d.dueDate)} · sem comissão
            </p>
          </div>
        ))}
      </div>
      <div className="ij-table-wrap hidden rounded-2xl border border-[#e3e8f2] sm:block">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb] text-left text-[10px] font-bold uppercase tracking-[0.14em] text-[#6f83a0]">
              <th className="px-4 py-3">Tipo</th>
              <th className="px-4 py-3">Parcela</th>
              <th className="px-4 py-3">Vencimento</th>
              <th className="px-4 py-3 text-right">Valor</th>
            </tr>
          </thead>
          <tbody>
            {schedule.slice(0, 6).map((s) => (
              <tr key={s.installmentNumber} className="border-t border-[#eef2f8]">
                <td className="px-4 py-3"><Pill tone="honorarios">Honorários</Pill></td>
                <td className="px-4 py-3 font-semibold text-[#16263f]">
                  Parcela {s.installmentNumber} de {schedule.length} — honorários
                </td>
                <td className="px-4 py-3 text-[#40597a]">{fmtDate(s.dueDate)}</td>
                <td className="px-4 py-3 text-right font-extrabold text-[#16263f]">{fmt(s.amount)}</td>
              </tr>
            ))}
            {schedule.length > 6 && (
              <tr className="border-t border-[#eef2f8]">
                <td className="px-4 py-3" />
                <td className="px-4 py-3 text-[12.5px] text-[#6f83a0]" colSpan={3}>
                  … e mais {schedule.length - 6} parcelas mensais de honorários de{' '}
                  {fmt(schedule[6].amount)}, última em {fmtDate(schedule[schedule.length - 1].dueDate)}.
                </td>
              </tr>
            )}
            {gpsRow && (
              <tr className="border-t border-cyan-100 bg-cyan-50/50">
                <td className="px-4 py-3"><Pill tone="gps">Reembolso GPS</Pill></td>
                <td className="px-4 py-3 font-semibold text-[#16263f]">
                  Reembolso GPS · competência {gpsCompetence} · sem comissão
                </td>
                <td className="px-4 py-3 text-[#40597a]">{fmtDate(gpsDue)}</td>
                <td className="px-4 py-3 text-right font-extrabold text-[#16263f]">{fmt(gpsAmount)}</td>
              </tr>
            )}
            {expenseRows.map((d, idx) => (
              <tr key={`despesa-${idx}`} className="border-t border-amber-100 bg-amber-50/50">
                <td className="px-4 py-3"><Pill tone="despesa">Reembolso de despesa</Pill></td>
                <td className="px-4 py-3 font-semibold text-[#16263f]">
                  {expenseTypeLabel(d.type)}
                  {d.description.trim() ? ` — ${d.description.trim()}` : ''} · sem comissão
                </td>
                <td className="px-4 py-3 text-[#40597a]">{fmtDate(d.dueDate)}</td>
                <td className="px-4 py-3 text-right font-extrabold text-[#16263f]">{fmt(d.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </>
    )
  }
}
