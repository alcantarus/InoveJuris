'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Download, FileText, Loader2, ShieldAlert, AlertTriangle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { selectViewScoped } from '@/lib/rpc-scope'
import {
  DocumentsApiError,
  checkBatchReadiness,
  generateDocumentFile,
  listDocumentTemplates,
  retryAcervoSave,
  saveCompletedClientData,
  type BatchReadinessItem,
  type DocumentTemplateSummary,
  type DocumentVersionSummary,
} from '@/lib/documents/api-client'
import {
  completionFieldsFor,
  confirmAllCompletionValues,
  confirmButtonLabel,
  confirmedManualValues,
  emptyCompletionState,
  fillablePendencies,
  isNationalityField,
  isValueConfirmed,
  setCompletionDraft,
  singleGenerateBlockReason,
  suggestNationalityDemonyms,
  type CompletionState,
} from '@/components/documents/batch-logic'
import { BTN_PRIMARY } from '@/lib/button-styles'
import { useCan } from '@/lib/use-permission'
import { ageAt } from '@/lib/documents/representation'
import { isCancelledContractStatus } from '@/lib/documents/contract-status'
import { DocumentPreviewModal, type PreviewFile } from '@/components/documents/DocumentPreviewModal'

const LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const INPUT =
  'min-h-[44px] md:min-h-0 w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-base text-slate-800 sm:text-sm outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'

interface ClientOption { id: number; name: string }
interface ProcessOption { id: number; number: string; client_id?: number | null }
interface ContractOption { id: number; contractValue: number | null; status?: string | null; client_id?: number | null }

export function GenerateDocumentForm() {
  const canGenerate = useCan('doc_generation.create')
  const [templates, setTemplates] = useState<DocumentTemplateSummary[]>([])
  const [versions, setVersions] = useState<DocumentVersionSummary[]>([])
  const [clients, setClients] = useState<ClientOption[]>([])
  const [processes, setProcesses] = useState<ProcessOption[]>([])
  const [contracts, setContracts] = useState<ContractOption[]>([])

  const [versionId, setVersionId] = useState('')
  const [clientId, setClientId] = useState('')
  const [processId, setProcessId] = useState('')
  const [contractId, setContractId] = useState('')

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [missingTags, setMissingTags] = useState<string[]>([])
  const [preview, setPreview] = useState<PreviewFile | null>(null)

  // Conferência de prontidão (mesma do lote): campo faltante só entra no
  // documento/cadastro depois do clique em Confirmar; digitar é rascunho.
  const [completion, setCompletion] = useState<CompletionState>(emptyCompletionState)
  const [confirmSaving, setConfirmSaving] = useState(false)
  const [confirmError, setConfirmError] = useState('')
  const [savedRegistryValues, setSavedRegistryValues] = useState<Record<string, string>>({})
  const [readiness, setReadiness] = useState<BatchReadinessItem | null>(null)
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState('')
  const [checkNonce, setCheckNonce] = useState(0)
  const checkSeq = useRef(0)

  const [guardian, setGuardian] = useState<{ nome: string; cpf: string | null; relacao: string; compartilhada: boolean } | null>(null)
  const [minor, setMinor] = useState<{ idade: number | null; isMinor: boolean } | null>(null)

  useEffect(() => {
    let alive = true
    const id = Number(clientId)
    if (!id) {
      setGuardian(null)
      setMinor(null)
      return
    }

    ;(async () => {
      const [{ data: client }, { data: links, error: linksError }] = await Promise.all([
        supabase.from('clients').select('id, birthDate, isMinor').eq('id', id).maybeSingle(),
        selectViewScoped((withOrg) => {
          let q = supabase
            .from('v_client_guardians')
            .select('guardian_name, guardian_document, relationship_label, guardianship_type, is_primary')
            .eq('client_id', id)
            .eq('environment', getAppEnv())
          if (withOrg) q = q.eq('organization_id', getSessionOrganizationId())
          return q.order('is_primary', { ascending: false })
        }, getSessionOrganizationId()),
      ])
      if (linksError) console.error('Erro ao buscar responsáveis do cliente:', linksError.message || linksError)
      if (!alive) return

      const primary = (links ?? [])[0]
      setGuardian(
        primary
          ? {
              nome: String(primary.guardian_name || ''),
              cpf: primary.guardian_document ? String(primary.guardian_document) : null,
              relacao: String(primary.relationship_label || 'responsável legal'),
              compartilhada: /compartilhada/i.test(String(primary.guardianship_type || '')),
            }
          : null
      )
      setMinor(client ? { idade: ageAt(client.birthDate, new Date()), isMinor: Boolean(client.isMinor) } : null)
    })()

    return () => { alive = false }
  }, [clientId])

  useEffect(() => {
    let alive = true

    async function load() {
      try {
        // Processo/contrato: tenta trazer o vínculo com o cliente para
        // filtrar as listas; sem a coluna, volta para a lista geral.
        const loadLinked = async (table: string, columns: string) => {
          // Sem cliente escolhido, lista geral limitada; com cliente, o
          // filtro vai na consulta (efeito abaixo recarrega escopado).
          const linked = await supabase.from(table).select(`${columns}, client_id`).limit(500)
          if (!linked.error) return linked.data ?? []
          const plain = await supabase.from(table).select(columns).limit(500)
          return plain.data ?? []
        }
        const [documents, clientsRes, processRows, contractRows] = await Promise.all([
          listDocumentTemplates(),
          supabase.from('clients').select('id, name').order('name').limit(500),
          loadLinked('processes', 'id, number'),
          loadLinked('contracts', 'id, contractValue, status'),
        ])
        if (!alive) return

        setTemplates(documents.templates)
        setVersions(documents.versions.filter((version) => version.status === 'published'))
        setClients((clientsRes.data ?? []) as ClientOption[])
        setProcesses(processRows as ProcessOption[])
        setContracts(contractRows as ContractOption[])
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Falha ao carregar os dados.')
      }
    }

    load()
    return () => { alive = false }
  }, [])

  // Processo/contrato do cliente filtrados NA CONSULTA (Fase 2 Lote 5).
  useEffect(() => {
    if (!clientId) return
    let alive = true
    void Promise.all([
      supabase.from('processes').select('id, number, client_id').eq('client_id', Number(clientId)).limit(500),
      supabase.from('contracts').select('id, contractValue, status, client_id').eq('client_id', Number(clientId)).limit(500),
    ]).then(([procRes, contractRes]) => {
      if (!alive) return
      if (!procRes.error && procRes.data) setProcesses(procRes.data as ProcessOption[])
      if (!contractRes.error && contractRes.data) setContracts(contractRes.data as ContractOption[])
    })
    return () => { alive = false }
  }, [clientId])

  const visibleProcesses = useMemo(() => {
    const linked = processes.filter((process) => process.client_id != null)
    if (!clientId || linked.length === 0) return processes
    return linked.filter((process) => Number(process.client_id) === Number(clientId))
  }, [processes, clientId])

  const visibleContracts = useMemo(() => {
    const linked = contracts.filter((contract) => contract.client_id != null)
    if (!clientId || linked.length === 0) return contracts
    return linked.filter((contract) => Number(contract.client_id) === Number(clientId))
  }, [contracts, clientId])

  const published = useMemo(
    () =>
      versions
        .map((version) => ({
          ...version,
          template: templates.find((template) => template.id === version.template_id),
        }))
        .filter((version) => version.template),
    [versions, templates]
  )

  const selectedVersion = useMemo(
    () => published.find((version) => version.id === versionId) ?? null,
    [published, versionId]
  )
  const confirmedValues = confirmedManualValues(completion)
  const confirmedSignature = JSON.stringify(confirmedValues)

  // Confere a prontidão ao escolher modelo publicado + cliente (e ao mudar
  // processo/contrato ou confirmar um valor). Só valor confirmado vai na
  // conferência; rascunho digitado não grava nem completa pendência.
  useEffect(() => {
    if (!selectedVersion || !clientId) {
      setReadiness(null)
      setChecking(false)
      setCheckError('')
      return
    }
    const seq = ++checkSeq.current
    setChecking(true)
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const confirmed = JSON.parse(confirmedSignature) as Record<string, string>
          const response = await checkBatchReadiness([
            {
              templateId: selectedVersion.template_id,
              clientId: Number(clientId),
              processId: processId ? Number(processId) : null,
              contractId: contractId ? Number(contractId) : null,
              manualValues: confirmed,
              confirmedFields: Object.keys(confirmed),
            },
          ])
          if (seq !== checkSeq.current) return
          setReadiness(response.items[0] ?? null)
          setCheckError('')
        } catch (err) {
          if (seq !== checkSeq.current) return
          setReadiness(null)
          setCheckError(
            err instanceof Error
              ? `Não foi possível conferir os dados: ${err.message}`
              : 'Não foi possível conferir os dados.'
          )
        } finally {
          if (seq === checkSeq.current) setChecking(false)
        }
      })()
    }, 400)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVersion?.id, clientId, processId, contractId, confirmedSignature, checkNonce])

  const completionFields = readiness
    ? completionFieldsFor(readiness.pendencies, completion.confirmedMeta)
    : []
  const structuralPendencies = readiness
    ? readiness.pendencies.filter(
        (pendency) => !fillablePendencies(readiness.pendencies).includes(pendency)
      )
    : []
  const blockReason = singleGenerateBlockReason({
    selected: Boolean(versionId && clientId),
    checking,
    pendencies: readiness ? readiness.pendencies : null,
    state: completion,
  })

  // Confirmar GRAVA NA HORA no cadastro: só marca confirmado depois que o
  // servidor confere a gravação; erro legível e nada confirmado no escuro.
  async function confirmEntries(
    entries: Array<{ field: string; label: string; savesToRegistry: boolean }>
  ) {
    const pending = entries.filter(
      (entry) =>
        (completion.manualValues[entry.field] ?? '').trim() !== '' &&
        !isValueConfirmed(completion, entry.field)
    )
    if (pending.length === 0 || confirmSaving || !selectedVersion || !clientId) return
    const registry = pending.filter((entry) => entry.savesToRegistry)
    setConfirmSaving(true)
    setConfirmError('')
    try {
      if (registry.length > 0) {
        const values: Record<string, string> = {}
        const replaceFrom: Record<string, string> = {}
        for (const entry of registry) {
          values[entry.field] = (completion.manualValues[entry.field] ?? '').trim()
          if (savedRegistryValues[entry.field]) {
            replaceFrom[entry.field] = savedRegistryValues[entry.field]
          }
        }
        const result = await saveCompletedClientData({
          templateId: selectedVersion.template_id,
          clientId: Number(clientId),
          values,
          replaceFrom,
        })
        if (result.saved.length === 0) {
          throw new Error('O servidor não confirmou a gravação no cadastro.')
        }
        setSavedRegistryValues((current) => ({ ...current, ...values }))
      }
      setCompletion((current) => confirmAllCompletionValues(current, pending))
    } catch (err) {
      setConfirmError(
        err instanceof Error
          ? `Não gravou no cadastro: ${err.message}`
          : 'Não gravou no cadastro. Tente de novo.'
      )
    } finally {
      setConfirmSaving(false)
    }
  }

  function resetCompletion() {
    // Trocar modelo/cliente zera rascunho e confirmações: valor confirmado
    // para um cliente nunca pode vazar para outro documento.
    setCompletion(emptyCompletionState())
    setSavedRegistryValues({})
    setConfirmError('')
    setReadiness(null)
    setCheckError('')
    setMissingTags([])
  }

  async function handleGenerate() {
    setError('')
    setMissingTags([])

    if (!versionId || !clientId) {
      setError('Selecione o modelo e o cliente.')
      return
    }
    if (blockReason) {
      setError(blockReason)
      return
    }

    setBusy(true)
    try {
      // Destino canonico: Acervo do cliente, salvo pelo servidor na mesma
      // geracao (o attach manual via Storage nao servia ao motor).
      const file = await generateDocumentFile({
        templateVersionId: versionId,
        clientId: Number(clientId),
        processId: processId ? Number(processId) : null,
        contractId: contractId ? Number(contractId) : null,
        // Só o confirmado gera/grava; o servidor exige confirmedFields
        // para atualizar o cadastro (complete-client-data).
        manualValues: confirmedValues,
        confirmedFields: Object.keys(confirmedValues),
        saveToAcervo: true,
      })

      setMissingTags(file.missingTags)
      setPreview({ blob: file.blob, fileName: file.fileName })

      if (file.acervoStatus !== 'saved' && file.documentId) {
        try {
          const retried = await retryAcervoSave(file.documentId)
          if (retried.acervoStatus !== 'saved') {
            setError('Documento gerado, mas ficou pendente no Acervo. Use a previa para baixar e tente salvar pelo historico.')
          }
        } catch {
          setError('Documento gerado, mas ficou pendente no Acervo. Use a previa para baixar e tente salvar pelo historico.')
        }
      }
    } catch (err) {
      setError(
        err instanceof DocumentsApiError
          ? err.message
          : 'Falha ao gerar o documento.'
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-6">
      <div className="mb-3.5 sm:mb-5 flex items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-sm">
          <FileText size={18} />
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Geracao</p>
          <h2 className="text-lg font-bold text-slate-900">Gerar documento</h2>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className={LABEL}>Modelo publicado</label>
          <select className={INPUT} value={versionId} onChange={(event) => { setVersionId(event.target.value); resetCompletion() }}>
            <option value="">Selecione o modelo...</option>
            {published.map((version) => (
              <option key={version.id} value={version.id}>
                {version.template?.name} · v{version.version}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={LABEL}>Cliente principal</label>
          <select className={INPUT} value={clientId} onChange={(event) => { setClientId(event.target.value); setProcessId(''); setContractId(''); resetCompletion() }}>
            <option value="">Selecione o cliente...</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>{client.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={LABEL}>Processo (opcional)</label>
          <select className={INPUT} value={processId} onChange={(event) => setProcessId(event.target.value)}>
            <option value="">Nenhum</option>
            {visibleProcesses.map((process) => (
              <option key={process.id} value={process.id}>{process.number}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={LABEL}>Contrato (opcional)</label>
          <select className={INPUT} value={contractId} onChange={(event) => setContractId(event.target.value)}>
            <option value="">Nenhum</option>
            {visibleContracts.map((contract) => {
              const cancelled = isCancelledContractStatus(contract.status)
              return (
                <option key={contract.id} value={contract.id} disabled={cancelled}>
                  CT-{contract.id}{cancelled ? ' — Cancelado (não gera documento)' : ''}
                </option>
              )
            })}
          </select>
        </div>

        {(guardian || (minor && (minor.isMinor || (minor.idade !== null && minor.idade < 18)))) && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 md:col-span-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">Responsável legal</span>
              {minor?.idade !== null && minor?.idade !== undefined && (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">{minor.idade} anos</span>
              )}
              {guardian?.compartilhada && (
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">guarda compartilhada</span>
              )}
            </div>
            {guardian ? (
              <p className="ij-break mt-1 text-sm text-slate-700">
                <strong>{guardian.nome}</strong> · {guardian.relacao}
                {guardian.cpf ? ` · CPF ${guardian.cpf}` : ' · CPF não informado'}
              </p>
            ) : (
              <p className="mt-1 flex items-center gap-2 text-sm text-amber-700">
                <AlertTriangle size={14} /> Cliente menor sem responsável vinculado. A geração será bloqueada.
              </p>
            )}
            {guardian && !guardian.cpf && (
              <p className="mt-1 flex items-center gap-2 text-xs text-amber-700">
                <AlertTriangle size={13} /> Complete o CPF do responsável no cadastro antes de gerar.
              </p>
            )}
          </div>
        )}

        {versionId && clientId && (checking || checkError || readiness) && (
          <div className="md:col-span-2">
            {checking && !readiness ? (
              <p className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-500">
                <Loader2 size={15} className="animate-spin" /> Conferindo os dados do cliente
                para este modelo...
              </p>
            ) : checkError ? (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
                <span className="flex items-start gap-2">
                  <ShieldAlert size={16} className="mt-0.5 shrink-0" /> {checkError} Sem conferir,
                  não dá para gerar.
                </span>
                <button
                  type="button"
                  onClick={() => setCheckNonce((current) => current + 1)}
                  className="inline-flex min-h-11 items-center rounded-full border border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:border-rose-400"
                >
                  Conferir de novo
                </button>
              </div>
            ) : readiness ? (
              <div className="space-y-3">
                {structuralPendencies.map((pendency) => (
                  <p
                    key={pendency.code + pendency.message}
                    className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
                  >
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                    <span>
                      {pendency.message}{' '}
                      {pendency.code.startsWith('SHARED_CUSTODY') && clientId && (
                        <a
                          href={`/clientes/${clientId}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-[44px] items-center font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-800 md:min-h-0"
                        >
                          Abrir ficha do cliente
                        </a>
                      )}
                    </span>
                  </p>
                ))}
                {completionFields.length > 0 ? (
                  <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/60 p-3 sm:p-4">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-amber-800">
                      <AlertTriangle size={16} />
                      {completionFields.some(
                        (entry) => !isValueConfirmed(completion, entry.field)
                      )
                        ? 'Falta completar'
                        : 'Completado e confirmado ✓'}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-amber-800">
                      Este modelo precisa de dados que faltam no cadastro. Digite, confira o que
                      vai gravar e clique em Confirmar em cada campo — digitar sozinho não grava
                      nada e o documento só gera depois de confirmar.
                    </p>
                    {confirmError && (
                      <p className="mt-3 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                        {confirmError}
                      </p>
                    )}
                    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                      {completionFields.map((entry) => {
                        const draft = completion.manualValues[entry.field] ?? ''
                        const confirmed = isValueConfirmed(completion, entry.field)
                        const suggestions = isNationalityField(entry.field, entry.label)
                          ? suggestNationalityDemonyms(draft)
                          : []
                        return (
                          <div
                            key={entry.field}
                            className={`space-y-2 rounded-xl border-2 bg-white p-3 ${
                              confirmed
                                ? 'border-emerald-300 bg-emerald-50/70'
                                : 'border-amber-400'
                            }`}
                          >
                            <label className={LABEL} htmlFor={`single-${entry.field}`}>
                              {entry.label}
                              {confirmed ? ' — confirmado ✓' : ' — falta confirmar'}
                            </label>
                            <input
                              id={`single-${entry.field}`}
                              value={draft}
                              onChange={(event) =>
                                setCompletion((current) =>
                                  setCompletionDraft(current, entry.field, event.target.value)
                                )
                              }
                              onKeyDown={(event) => {
                                // Enter confirma este campo; nunca gera o documento.
                                if (event.key === 'Enter') {
                                  event.preventDefault()
                                  void confirmEntries([entry])
                                }
                              }}
                              className={`${INPUT} py-2 sm:text-sm`}
                              placeholder="Digite aqui"
                            />
                            {suggestions.length > 0 && (
                              <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                                No documento, nacionalidade é o gentílico. Usar:
                                {suggestions.map((option) => (
                                  <button
                                    key={option}
                                    type="button"
                                    onClick={() =>
                                      setCompletion((current) =>
                                        setCompletionDraft(current, entry.field, option)
                                      )
                                    }
                                    className="inline-flex min-h-11 md:min-h-8 items-center rounded-full border border-blue-200 bg-white px-2.5 py-1 font-semibold text-blue-700 hover:border-blue-400"
                                  >
                                    {option}
                                  </button>
                                ))}
                              </p>
                            )}
                            {draft.trim() !== '' && (
                              <p className="text-[11px] leading-relaxed text-slate-500">
                                {entry.savesToRegistry ? (
                                  <>
                                    Isto vai gravar no cadastro:{' '}
                                    <strong className="text-slate-700">
                                      {entry.label} = {draft.trim()}
                                    </strong>
                                    . No documento vai sair: “{draft.trim()}”.
                                  </>
                                ) : (
                                  <>
                                    No documento vai sair: “{draft.trim()}”. Não grava no
                                    cadastro.
                                  </>
                                )}
                              </p>
                            )}
                            {confirmed ? (
                              <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                                <CheckCircle2 size={14} />{' '}
                                {entry.savesToRegistry
                                  ? 'Gravado no cadastro ✓ — pode corrigir acima; se mudar, confirme de novo.'
                                  : 'Confirmado — pode corrigir acima; se mudar, confirme de novo.'}
                              </p>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={draft.trim() === '' || confirmSaving}
                                  onClick={() =>
                                    void confirmEntries([entry])
                                  }
                                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300 disabled:text-slate-600"
                                >
                                  <CheckCircle2 size={16} />{' '}
                                  {confirmSaving
                                    ? 'Gravando no cadastro…'
                                    : confirmButtonLabel(entry.savesToRegistry)}
                                </button>
                                {draft.trim() === '' && (
                                  <p className="text-center text-[11px] font-semibold text-amber-700">
                                    Digite o valor acima e confirme neste botão — digitar sozinho
                                    não grava nada.
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        )
                      })}
                    </div>
                    {completionFields.filter(
                      (entry) =>
                        (completion.manualValues[entry.field] ?? '').trim() !== '' &&
                        !isValueConfirmed(completion, entry.field)
                    ).length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          void confirmEntries(completionFields)
                        }
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border-2 border-blue-300 bg-white px-4 py-2.5 text-sm font-bold text-blue-700 hover:border-blue-500"
                      >
                        <CheckCircle2 size={15} /> Confirmar todos
                      </button>
                    )}
                  </div>
                ) : structuralPendencies.length === 0 ? (
                  <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-semibold text-emerald-700">
                    <CheckCircle2 size={15} /> Pronto para gerar — nenhum dado faltando.
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        <div className="flex flex-col items-stretch justify-end gap-2">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={!canGenerate || busy || Boolean(versionId && clientId && blockReason)}
            title={canGenerate ? undefined : 'Sem permissão para gerar documentos'}
            className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0 w-full disabled:cursor-not-allowed disabled:opacity-50'}
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            {busy ? 'Gerando...' : 'Gerar e baixar'}
          </button>
          {versionId && clientId && blockReason && !busy && (
            <p className="text-center text-xs font-semibold text-amber-700">{blockReason}</p>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {missingTags.length > 0 && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>
            Documento gerado, mas sem valor para: <strong>{missingTags.join(', ')}</strong>. Confira o cadastro antes de assinar.
          </span>
        </div>
      )}

      <DocumentPreviewModal file={preview} onClose={() => setPreview(null)} />
    </div>
  )
}
