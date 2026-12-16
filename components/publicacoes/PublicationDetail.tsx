'use client'

import React, { useEffect, useRef, useState } from 'react'
import { BtnAcao } from '@/components/BtnAcao'
import { toast } from 'sonner'
import {
  BookOpen,
  CalendarPlus,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react'
import { Modal } from '@/components/Modal'
import { cn, formatDate, getTodayBR } from '@/lib/utils'
import { getAppEnv } from '@/lib/env'
import { supabase } from '@/lib/supabase'
import { getSessionOrganizationId, awaitSessionReady } from '@/lib/session-token'
import { isMissingOrganizationColumnError } from '@/lib/tenant-scope'
import { createDeadlineRecord, deleteDeadlineRecord } from '@/lib/deadline-mutations'
import { useAuth } from '@/lib/auth'
import {
  addBusinessDays,
  buildCalculationMemory,
  suggestDeadlineDays,
  type PublicationItem,
  type PublicationLawyerOption,
  type PublicationProcessOption,
} from '@/lib/publications'
import { BTN_DANGER, BTN_DANGER_SOFT, BTN_ICON, BTN_OUTLINE, BTN_PRIMARY, BTN_SECONDARY_SM } from '@/lib/button-styles'

type Mode = 'view' | 'ignore' | 'deadline'

interface PublicationDetailProps {
  publication: PublicationItem | null
  processes: PublicationProcessOption[]
  lawyers: PublicationLawyerOption[]
  onClose: () => void
  onChanged: () => void
  /** "inline" renderiza o mesmo detalhe/ações como painel lateral, sem Modal. */
  variant?: 'modal' | 'inline'
}

const PublicationSummary = React.memo(function PublicationSummary({ publication }: { publication: PublicationItem }) {
  const pageLabel = publication.page
    ? `p. ${publication.page}`
    : publication.communicationNumber
      ? `Comunicação nº ${publication.communicationNumber}`
      : '—'

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#e3e8f2] bg-[#f6faff]/60 p-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Disponibilidade</p>
          <p className="mt-1 text-sm font-semibold text-slate-800">
            {publication.publicationDate ? formatDate(publication.publicationDate) : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-[#e3e8f2] bg-[#f6faff]/60 p-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Câmara</p>
          <p className="mt-1 text-sm font-semibold text-slate-800">{publication.chamber || '—'}</p>
        </div>
        <div className="rounded-xl border border-[#e3e8f2] bg-[#f6faff]/60 p-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Página</p>
          <p className="mt-1 text-sm font-semibold text-slate-800">{pageLabel}</p>
        </div>
        <div className="rounded-xl border border-[#e3e8f2] bg-[#f6faff]/60 p-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Importância</p>
          <p className="mt-1 text-sm font-semibold text-blue-700">
            {publication.importance || (publication.suggestedDays ? `${publication.suggestedDays} dia(s) · sugestão` : 'Não classificada')}
          </p>
        </div>
      </div>

      <div className="space-y-1 text-sm">
        <p className="break-all font-mono text-xs font-bold text-slate-800">{publication.processNumber || 'Sem CNJ'}</p>
        <p className="text-slate-600">
          <strong className="text-slate-800">{publication.court || 'Tribunal não informado'}</strong>
          {publication.unit ? ` · ${publication.unit}` : ''}
        </p>
        <p className="text-xs text-slate-500">
          Origem: {publication.source} · Situação: <strong>{publication.status}</strong>
          {publication.responsibleName !== 'Não atribuído' && ` · Responsável: ${publication.responsibleName}`}
        </p>
        {publication.clientName && <p className="text-xs text-slate-500">Cliente: {publication.clientName}</p>}
      </div>

      {publication.recipients.length > 0 && (
        <div>
          <p className="text-xs font-bold text-slate-700 mb-1">Destinatários</p>
          <div className="flex flex-wrap gap-1.5">
            {publication.recipients.slice(0, 8).map((recipient, index) => (
              <span key={`${recipient.name}-${index}`} className="max-w-full break-words rounded-full border border-[#e3e8f2] bg-[#f6faff] px-2 py-0.5 text-[11px] text-slate-600">
                {recipient.lawyer ? `${recipient.lawyer}${recipient.oab ? ` · OAB ${recipient.oab}/${recipient.ufOab || ''}` : ''}` : recipient.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  )
})

export function PublicationDetail({ publication, processes, lawyers, onClose, onChanged, variant = 'modal' }: PublicationDetailProps) {
  const { user } = useAuth()
  const [mode, setMode] = useState<Mode>('view')
  const [expanded, setExpanded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [processId, setProcessId] = useState('')
  const [lawyerId, setLawyerId] = useState('')
  const [days, setDays] = useState('5')
  const [deadlineDate, setDeadlineDate] = useState(getTodayBR())
  const [description, setDescription] = useState('')
  const [importance, setImportance] = useState('')
  const [justification, setJustification] = useState('')
  const [notes, setNotes] = useState('')

  useEffect(() => {
    if (!publication) return
    const suggested = publication.suggestedDays ?? suggestDeadlineDays(publication.content)
    const safeDays = Math.min(Math.max(suggested ?? 5, 1), 60)
    setMode('view')
    setExpanded(false)
    setSaving(false)
    setProcessId(publication.processId ? String(publication.processId) : '')
    setLawyerId(publication.responsibleId ? String(publication.responsibleId) : '')
    setDays(String(safeDays))
    setDeadlineDate(addBusinessDays(publication.publicationDate || getTodayBR(), safeDays))
    setDescription(`Prazo por publicação — ${publication.court || publication.source}`)
    setImportance(publication.importance || (suggested ? `${suggested} dia(s)` : ''))
    setJustification('')
    setNotes('')
  }, [publication?.id])

  // Trava contra clique duplo/retry: criar prazo duas vezes para a mesma
  // publicação é o defeito que esta frente fecha (junto da conferência de
  // deadline_id já vinculado, refeita no banco antes de criar).
  const creatingDeadlineRef = useRef(false)

  /**
   * Update em publications com escopo explícito environment + organization.
   * publications ainda pode não ter a coluna organization_id no banco
   * (pré-SQL da Fase 1): nesse caso — e só nesse — refaz sem o filtro de
   * org, mantendo id+environment, em vez de quebrar a triagem com 400.
   * Retorno conferido: exatamente 1 linha, senão é erro (nada de sucesso
   * fingido).
   */
  const updatePublication = async (
    payload: Record<string, any>,
    organizationId: string | null,
  ): Promise<void> => {
    const env = getAppEnv()
    const publicationId = publication?.id
    if (publicationId == null) throw new Error('Publicação não selecionada.')
    const run = async (withOrg: boolean) => {
      let query = supabase
        .from('publications')
        .update(payload)
        .eq('id', publicationId)
        .eq('environment', env)
      if (withOrg && organizationId) query = query.eq('organization_id', organizationId)
      return query.select('id')
    }
    let { data, error } = await run(true)
    if (error && organizationId && isMissingOrganizationColumnError(error)) {
      ;({ data, error } = await run(false))
    }
    if (error) throw error
    if (!data || data.length !== 1) {
      throw new Error(
        'A publicação não foi atualizada: nenhum registro foi alterado neste ambiente/organização. Recarregue a fila e tente de novo.',
      )
    }
  }

  // Registra a leitura uma única vez por publicação.
  useEffect(() => {
    if (!publication || publication.readAt) return
    void (async () => {
      await awaitSessionReady()
      try {
        await updatePublication(
          { read_at: new Date().toISOString() },
          getSessionOrganizationId(),
        )
      } catch (error: any) {
        // Leitura é registro auxiliar: não bloqueia a triagem, mas também
        // não finge que gravou.
        console.warn('[publicacoes] não foi possível registrar a leitura:', error?.message || error)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publication?.id])

  if (!publication) return null

  const env = getAppEnv()

  const changeDays = (value: string) => {
    const parsed = Math.min(Math.max(Number(value) || 1, 1), 60)
    setDays(String(parsed))
    setDeadlineDate(addBusinessDays(publication.publicationDate || getTodayBR(), parsed))
  }

  const updateDecision = async (payload: Record<string, any>, successMessage: string) => {
    setSaving(true)
    try {
      await awaitSessionReady()
      const organizationId = getSessionOrganizationId()
      if (!organizationId) {
        throw new Error('Sessão sem organização ativa. Selecione uma organização ou faça login novamente; nenhuma decisão foi registrada.')
      }
      await updatePublication(
        {
          updated_at: new Date().toISOString(),
          ...('reviewed_by' in payload
            ? {}
            : { reviewed_by: user?.id ?? null, reviewed_at: new Date().toISOString() }),
          ...payload,
        },
        organizationId,
      )
      toast.success(successMessage)
      onChanged()
      onClose()
    } catch (error: any) {
      toast.error('Não foi possível registrar a decisão.', { description: error?.message })
    } finally {
      setSaving(false)
    }
  }

  const handleIgnore = () => {
    if (!notes.trim()) {
      toast.error('Informe o motivo para ignorar a publicação.')
      return
    }
    void updateDecision({
      status: 'Ignorada',
      decision: 'Ignorada',
      decision_notes: notes.trim(),
    }, 'Publicação ignorada e registrada.')
  }

  const handleClassify = () => {
    void updateDecision({
      status: 'Triada',
      decision: 'Classificada sem prazo',
      decision_notes: notes.trim() || null,
      importance: importance.trim() || null,
      suggested_days: days ? Number(days) : null,
      responsible_id: lawyerId ? Number(lawyerId) : null,
      process_id: processId ? Number(processId) : null,
    }, 'Publicação classificada. Nenhum prazo foi criado.')
  }

  const handleReopen = () => {
    void updateDecision({
      status: 'A triar',
      decision: null,
      decision_notes: null,
      reviewed_by: null,
      reviewed_at: null,
    }, 'Publicação reaberta para triagem.')
  }

  const handleCreateDeadline = async () => {
    if (!processId) {
      toast.error('Selecione o processo para o qual o prazo será criado.')
      return
    }
    if (!deadlineDate) {
      toast.error('Informe a data de vencimento.')
      return
    }
    if (!justification.trim()) {
      toast.error('A criação do prazo exige confirmação expressa: descreva a justificativa.')
      return
    }
    if (creatingDeadlineRef.current) return
    creatingDeadlineRef.current = true
    setSaving(true)
    let createdDeadlineId: number | null = null
    try {
      await awaitSessionReady()
      const organizationId = getSessionOrganizationId()
      if (!organizationId) {
        throw new Error('Sessão sem organização ativa. Selecione uma organização ou faça login novamente; nenhum prazo foi criado.')
      }
      const businessDays = Math.min(Math.max(Number(days) || 1, 1), 60)
      const selectedProcess = processes.find(option => String(option.id) === processId)

      // Anti-duplicação em retry/re-triagem: confere no banco (não só na
      // tela) se esta publicação já tem prazo vinculado. Com vínculo, não
      // cria outro — reabrir a triagem não apaga o vínculo de propósito.
      const readCurrent = async (withOrg: boolean) => {
        let query = supabase
          .from('publications')
          .select('id, deadline_id, status')
          .eq('id', publication.id)
          .eq('environment', env)
        if (withOrg) query = query.eq('organization_id', organizationId)
        return query.maybeSingle()
      }
      let current = await readCurrent(true)
      if (current.error && isMissingOrganizationColumnError(current.error)) {
        current = await readCurrent(false)
      }
      if (current.error) throw current.error
      if (!current.data) {
        throw new Error('Publicação não encontrada neste ambiente/organização. Recarregue a fila.')
      }
      if (current.data.deadline_id != null || publication.deadlineId != null) {
        toast.error('Esta publicação já possui um prazo vinculado; nenhum prazo novo foi criado.', {
          description: 'Para criar outro, exclua ou desvincule o prazo existente antes.',
        })
        onChanged()
        return
      }

      // Criação pela RPC transacional existente (mesma das telas de
      // Processos/Prazos/Calendário), não mais insert cru sem organization.
      const created = await createDeadlineRecord({
        processId: Number(processId),
        deadlineDate,
        description: description.trim() || 'Prazo por publicação',
        responsibleId: lawyerId ? Number(lawyerId) : null,
        businessDays,
        calculationMemory: buildCalculationMemory(
          publication.publicationDate,
          businessDays,
          deadlineDate,
          publication.source
        ),
        userId: user?.id ?? null,
        source: 'publicacoes',
      })
      if (created.error) throw new Error(created.error)
      if (created.id == null) {
        throw new Error('O prazo pode ter sido criado, mas o retorno não trouxe o id para vincular à publicação. Confira os prazos do processo antes de tentar de novo.')
      }
      createdDeadlineId = created.id

      // Campos próprios da publicação + organization/environment explícitos,
      // retorno conferido (1 linha). A RPC não recebe organization_id; este
      // update escopado é quem grava/confere o tenant do prazo.
      const { data: stamped, error: stampError } = await supabase
        .from('process_deadlines')
        .update({
          organization_id: organizationId,
          environment: env,
          notification_date: publication.publicationDate || null,
          publication_date: publication.publicationDate || null,
          count_start_date: publication.publicationDate || null,
          confirmed_at: new Date().toISOString(),
          confirmed_by: user?.id ?? null,
          justification: justification.trim(),
        })
        .eq('id', createdDeadlineId)
        .eq('environment', env)
        .eq('organization_id', organizationId)
        .select('id')
      if (stampError) throw stampError
      if (!stamped || stamped.length !== 1) {
        throw new Error('O prazo foi criado, mas não foi possível gravar os dados da publicação nele neste escopo.')
      }

      await updatePublication(
        {
          status: 'Triada',
          decision: 'Prazo criado',
          decision_notes: justification.trim(),
          importance: importance.trim() || `${businessDays} dia(s)`,
          suggested_days: businessDays,
          responsible_id: lawyerId ? Number(lawyerId) : null,
          process_id: Number(processId),
          process_number: selectedProcess?.number ? selectedProcess.number.replace(/\D/g, '') : publication.processNumberRaw,
          deadline_id: createdDeadlineId,
          reviewed_by: user?.id ?? null,
          reviewed_at: new Date().toISOString(),
          read_at: publication.readAt || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        organizationId,
      )
      // Vínculo gravado: a partir daqui não há compensação.
      createdDeadlineId = null

      toast.success('Prazo criado após confirmação expressa.')
      onChanged()
      onClose()
    } catch (error: any) {
      // Compensação: prazo criado sem vínculo viraria órfão e o retry
      // duplicaria. Exclui pela RPC; se nem isso der, diz o id para
      // vincular/excluir manualmente — nunca finge que nada aconteceu.
      if (createdDeadlineId != null) {
        const compensation = await deleteDeadlineRecord(
          createdDeadlineId,
          'Compensação: falha ao vincular prazo à publicação',
          user?.id ?? null,
          'publicacoes',
        )
        toast.error('Não foi possível concluir a criação do prazo.', {
          description: compensation.error
            ? `${error?.message || ''} O prazo ${createdDeadlineId} foi criado mas não vinculado e não pôde ser excluído automaticamente (${compensation.error}). Vincule ou exclua esse prazo manualmente antes de tentar de novo.`
            : `${error?.message || ''} O prazo criado sem vínculo foi excluído; pode tentar de novo sem duplicar.`,
        })
      } else {
        toast.error('Não foi possível criar o prazo.', { description: error?.message })
      }
    } finally {
      creatingDeadlineRef.current = false
      setSaving(false)
    }
  }

  const body = (
      <div className="space-y-5">
        <PublicationSummary publication={publication} />

        <div>
          <button
            type="button"
            data-privacy-exempt
            onClick={() => setExpanded(previous => !previous)}
            className={BTN_OUTLINE}
          >
            {expanded ? <EyeOff size={15} /> : <BookOpen size={15} />}
            {expanded ? 'Ocultar texto' : 'Ler o texto'}
          </button>
          {expanded && (
            <pre className="mt-3 p-4 rounded-xl border border-[#e3e8f2] bg-[#f6faff] text-xs leading-relaxed text-slate-700 whitespace-pre-wrap break-words max-h-72 overflow-y-auto custom-scrollbar font-sans">
              {publication.content || 'Teor não disponível nesta publicação.'}
            </pre>
          )}
          {publication.link && (
            <a href={publication.link} target="_blank" rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:underline">
              Abrir inteiro teor no tribunal <ExternalLink size={12} />
            </a>
          )}
        </div>

        {publication.decision && (
          <div className="p-3 rounded-xl border border-[#e3e8f2] bg-[#f6faff] text-xs text-slate-600">
            <p className="font-bold text-slate-800">Decisão registrada: {publication.decision}</p>
            {publication.decisionNotes && <p className="mt-1 whitespace-pre-wrap break-words">{publication.decisionNotes}</p>}
            {publication.reviewedAt && <p className="mt-1 text-slate-400">Em {formatDate(publication.reviewedAt)}</p>}
          </div>
        )}

        <div className="border-t border-[#e3e8f2] pt-4 space-y-4">
          <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900">
            Nenhum prazo é criado pela importação. A criação exige leitura, classificação e confirmação expressa
            do advogado responsável. A data sugerida considera apenas fins de semana (sem feriados/recessos).
          </div>

          {mode === 'view' && (
            <div className="flex flex-wrap gap-2">
              {publication.status === 'A triar' ? (
                <>
                  <button type="button" onClick={() => setMode('deadline')}
                    className={BTN_PRIMARY}>
                    <CalendarPlus size={15} /> Criar prazo
                  </button>
                  <button type="button" onClick={() => setMode('ignore')}
                    className={BTN_SECONDARY_SM}>
                    <XCircle size={15} /> Ignorar
                  </button>
                  <BtnAcao slug="publicacoes.update" type="button" onClick={handleClassify} disabled={saving}
                    className={BTN_OUTLINE}>
                    <CheckCircle2 size={15} /> Classificar sem prazo
                  </BtnAcao>
                </>
              ) : (
                <BtnAcao slug="publicacoes.update" type="button" onClick={handleReopen} disabled={saving}
                  className={BTN_OUTLINE}>
                  <RotateCcw size={15} /> Reabrir para triagem
                </BtnAcao>
              )}
            </div>
          )}

          {mode === 'ignore' && (
            <div className="space-y-3">
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">Motivo da decisão</span>
                <textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)}
                  placeholder="Ex.: publicação já acompanhada em outro processo, sem prazo para esta parte..."
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-400 resize-y" />
              </label>
              <div className="flex gap-2">
                <BtnAcao slug="publicacoes.update" type="button" onClick={handleIgnore} disabled={saving}
                  className={BTN_DANGER_SOFT}>
                  {saving ? 'Salvando...' : 'Confirmar ignoração'}
                </BtnAcao>
                <button type="button" onClick={() => setMode('view')}
                  className={BTN_SECONDARY_SM}>
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {mode === 'deadline' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">Processo *</span>
                  <select value={processId} onChange={e => setProcessId(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-blue-400">
                    <option value="">Selecione o processo</option>
                    {processes.map(option => (
                      <option key={option.id} value={option.id}>{option.number} — {option.client}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">Advogado responsável</span>
                  <select value={lawyerId} onChange={e => setLawyerId(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-blue-400">
                    <option value="">Não atribuído</option>
                    {lawyers.map(option => (
                      <option key={option.id} value={option.id}>{option.name}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">Dias úteis (sugestão)</span>
                  <input type="number" min={1} max={60} value={days} onChange={e => changeDays(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-400" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">Vencimento confirmado *</span>
                  <input type="date" value={deadlineDate} onChange={e => setDeadlineDate(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-400" />
                </label>
              </div>

              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">Descrição do prazo</span>
                <input value={description} onChange={e => setDescription(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-400" />
              </label>

              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">Importância</span>
                <input value={importance} onChange={e => setImportance(e.target.value)} placeholder="Ex.: 5 dias"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-400" />
              </label>

              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">Confirmação expressa do advogado *</span>
                <textarea rows={3} value={justification} onChange={e => setJustification(e.target.value)}
                  placeholder="Descreva a leitura e o motivo do prazo. Este campo registra a confirmação responsável."
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-blue-400 resize-y" />
              </label>

              <p className={cn('text-[11px] text-slate-500')}>
                Memória de cálculo: contagem de {days} dia(s) úteis a partir de{' '}
                {publication.publicationDate ? formatDate(publication.publicationDate) : 'data não informada'},
                {' '}com vencimento em {deadlineDate ? formatDate(deadlineDate) : '—'}. Feriados e recessos não foram considerados.
              </p>

              <div className="flex flex-wrap gap-2">
                <BtnAcao slug="prazos.create" type="button" onClick={handleCreateDeadline} disabled={saving}
                  className={BTN_PRIMARY}>
                  <CheckCircle2 size={15} /> {saving ? 'Criando...' : 'Confirmar e criar prazo'}
                </BtnAcao>
                <button type="button" onClick={() => setMode('view')}
                  className={BTN_SECONDARY_SM}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
  )

  if (variant === 'inline') {
    return (
      <aside className="min-w-0 overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] xl:sticky xl:top-6">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <h3 className="flex min-w-0 items-center gap-2.5 text-sm font-extrabold uppercase tracking-[0.08em] text-slate-700">
            <span className="h-5 w-1 shrink-0 rounded-full bg-gradient-to-b from-blue-600 to-cyan-500" />
            Detalhe da publicação
          </h3>
          <button
            type="button"
            onClick={onClose}
            className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center`}
            aria-label="Fechar detalhe"
          >
            <X size={16} />
          </button>
        </div>
        <div className="max-h-[calc(100dvh-10rem)] overflow-y-auto p-4 syn-scroll">
          {body}
        </div>
      </aside>
    )
  }

  return (
    <Modal
      isOpen={Boolean(publication)}
      onClose={onClose}
      title="Detalhe da publicação"
      className="max-w-3xl"
    >
      {body}
    </Modal>
  )
}
