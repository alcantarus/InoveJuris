'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react'
import PizZip from 'pizzip'
import { supabase } from '@/lib/supabase'
import { isCancelledContractStatus } from '@/lib/documents/contract-status'
import { BTN_PRIMARY } from '@/lib/button-styles'
import { useCan } from '@/lib/use-permission'
import {
  checkBatchReadiness,
  generateBatch,
  listDocumentTemplates,
  retryAcervoSave,
  saveCompletedClientData,
  type BatchFormat,
  type BatchItemInput,
  type BatchReadinessItem,
  type BatchResultItem,
} from '@/lib/documents/api-client'
import {
  DOCUMENT_KITS,
  buildMatrix,
  completionFieldsFor,
  confirmAllCompletionValues,
  confirmButtonLabel,
  confirmCompletionValue,
  confirmedManualValues,
  fillablePendencies,
  hasUnconfirmedValues,
  isNationalityField,
  isValueConfirmed,
  setCompletionDraft,
  suggestNationalityDemonyms,
  unconfirmedFields,
  filterByClient,
  matchKitTemplates,
  minorLabel,
  normalizeText,
  summarizeReadiness,
  uniqueZipName,
  type BatchClientOption,
  type BatchTemplateOption,
  type ClientExtras,
  type MatrixItem,
} from '@/components/documents/batch-logic'

const LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const INPUT =
  'min-h-[44px] md:min-h-0 w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-base text-slate-800 sm:text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const CARD = 'min-w-0 rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-6'
const CHIP =
  'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition md:min-h-0'
const CHUNK_SIZE = 5

interface ProcessOption { id: number; number: string; client_id?: number | null }
interface ContractOption { id: number; contractValue: number | null; status?: string | null; client_id?: number | null }
interface NamedOption { id: number; name: string }

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

async function downloadFromPath(path: string, fileName: string) {
  const response = await fetch(path, { credentials: 'same-origin' })
  if (!response.ok) throw new Error('Não foi possível baixar o arquivo.')
  saveBlob(await response.blob(), fileName)
}

/**
 * Busca defensiva: tenta trazer o vínculo com o cliente (client_id);
 * se a coluna não existir nesta base, repete sem ela. O filtro por
 * cliente acontece aqui na tela; a conferência final é do servidor.
 */
async function loadLinked<T>(table: string, columns: string, orderBy: string, clientIds?: number[]): Promise<T[]> {
  // Filtro pelo cliente NA CONSULTA (Fase 2 Lote 5): processo/contrato do
  // cliente selecionado não some atrás de teto de lista geral.
  let linkedQuery = supabase.from(table).select(`${columns}, client_id`).order(orderBy)
  if (clientIds && clientIds.length > 0) linkedQuery = linkedQuery.in('client_id', clientIds)
  const withLink = await linkedQuery.limit(500)
  if (!withLink.error) return (withLink.data ?? []) as T[]
  const plain = await supabase.from(table).select(columns).order(orderBy).limit(500)
  return (plain.data ?? []) as T[]
}

/** Busca de cliente no servidor por nome/documento, sem teto escondido. */
async function searchClients(term: string): Promise<BatchClientOption[]> {
  const clean = term.trim()
  let query = supabase.from('clients').select('id, name, document').order('name').limit(50)
  if (clean) query = query.or(`name.ilike.%${clean}%,document.ilike.%${clean}%`)
  const { data, error } = await query
  if (error) return []
  return (data ?? []) as BatchClientOption[]
}

async function loadNamed(table: string, columns: string): Promise<NamedOption[]> {
  const { data, error } = await supabase.from(table).select(columns).order('name').limit(500)
  if (error) return []
  return (data ?? []) as unknown as NamedOption[]
}

export function BatchGenerate({ onBatchFinished }: { onBatchFinished?: () => void }) {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const canGenerate = useCan('doc_generation.create')
  const [templates, setTemplates] = useState<BatchTemplateOption[]>([])
  const [clients, setClients] = useState<BatchClientOption[]>([])
  const [processes, setProcesses] = useState<ProcessOption[]>([])
  const [contracts, setContracts] = useState<ContractOption[]>([])
  const [products, setProducts] = useState<NamedOption[]>([])
  const [lawyers, setLawyers] = useState<NamedOption[]>([])

  const [templateSearch, setTemplateSearch] = useState('')
  const [category, setCategory] = useState('Todos')
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([])
  const [clientSearch, setClientSearch] = useState('')
  const [selectedClients, setSelectedClients] = useState<BatchClientOption[]>([])
  const [extrasByClient, setExtrasByClient] = useState<Record<number, ClientExtras>>({})
  const [overrides, setOverrides] = useState<Record<string, Partial<MatrixItem>>>({})
  const [editedFileNames, setEditedFileNames] = useState<Set<string>>(new Set())

  const [readiness, setReadiness] = useState<Record<string, BatchReadinessItem>>({})
  const [checking, setChecking] = useState(false)
  const [confirmSaving, setConfirmSaving] = useState<Record<string, boolean>>({})
  const [confirmError, setConfirmError] = useState<Record<string, string>>({})
  const [savedRegistryValues, setSavedRegistryValues] = useState<
    Record<string, Record<string, string>>
  >({})
  const [checkError, setCheckError] = useState('')
  const [format, setFormat] = useState<BatchFormat>('docx')
  const [saveToAcervo, setSaveToAcervo] = useState(true)
  const [wantZip, setWantZip] = useState(false)

  const [generating, setGenerating] = useState(false)
  const [generatingKeys, setGeneratingKeys] = useState<Set<string>>(new Set())
  const [results, setResults] = useState<Record<string, BatchResultItem>>({})
  const [batchIds, setBatchIds] = useState<string[]>([])
  const [generateError, setGenerateError] = useState('')
  const [retrying, setRetrying] = useState<Set<string>>(new Set())
  const [zipping, setZipping] = useState(false)
  const checkSeq = useRef(0)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [documents, clientsRes, processRows, contractRows, productRows, lawyerRows] =
          await Promise.all([
            listDocumentTemplates(),
            supabase.from('clients').select('id, name').order('name').limit(500),
            loadLinked<ProcessOption>('processes', 'id, number', 'number'),
            loadLinked<ContractOption>('contracts', 'id, contractValue, status', 'id'),
            loadNamed('products', 'id, name'),
            loadNamed('lawyers', 'id, name'),
          ])
        if (!alive) return
        const publishedIds = new Set(
          documents.versions
            .filter((version) => version.status === 'published')
            .map((version) => version.template_id)
        )
        const archivedIds = new Set(
          documents.templates
            .filter((template) => {
              const own = documents.versions.filter((version) => version.template_id === template.id)
              return own.length > 0 && own.every((version) => version.status === 'retired')
            })
            .map((template) => template.id)
        )
        setTemplates(
          documents.templates
            .filter((template) => !archivedIds.has(template.id))
            .map((template) => ({
            id: template.id,
            name: template.name,
            category: template.category,
            published: publishedIds.has(template.id),
          }))
        )
        setClients((clientsRes.data ?? []) as BatchClientOption[])
        setProcesses(processRows)
        setContracts(contractRows)
        setProducts(productRows)
        setLawyers(lawyerRows)
      } catch (err) {
        if (alive) {
          setLoadError(
            err instanceof Error ? err.message : 'Não foi possível carregar modelos e clientes.'
          )
        }
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [])

  const categories = useMemo(
    () => ['Todos', ...new Set(templates.map((t) => t.category || 'Geral'))],
    [templates]
  )
  const visibleTemplates = useMemo(() => {
    const term = normalizeText(templateSearch)
    return templates.filter(
      (template) =>
        (category === 'Todos' || (template.category || 'Geral') === category) &&
        (!term || normalizeText(template.name).includes(term))
    )
  }, [templates, templateSearch, category])

  useEffect(() => {
    if (!clientSearch.trim()) return
    let alive = true
    const timer = setTimeout(() => {
      void searchClients(clientSearch).then((rows) => {
        if (!alive) return
        setClients((prev) => {
          const byId = new Map(prev.map((c) => [c.id, c]))
          for (const row of rows) byId.set(row.id, row)
          for (const sel of selectedClients) byId.set(sel.id, sel)
          return [...byId.values()]
        })
      })
    }, 300)
    return () => { alive = false; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientSearch])

  // Processo/contrato dos clientes selecionados, filtrados na consulta.
  useEffect(() => {
    if (selectedClients.length === 0) return
    let alive = true
    const ids = selectedClients.map((c) => c.id)
    void Promise.all([
      loadLinked<ProcessOption>('processes', 'id, number', 'number', ids),
      loadLinked<ContractOption>('contracts', 'id, contractValue, status', 'id', ids),
    ]).then(([processRows, contractRows]) => {
      if (!alive) return
      setProcesses((prev) => [...new Map([...prev, ...processRows].map((r) => [r.id, r])).values()])
      setContracts((prev) => [...new Map([...prev, ...contractRows].map((r) => [r.id, r])).values()])
    })
    return () => { alive = false }
  }, [selectedClients])

  const clientSuggestions = useMemo(() => {
    const term = normalizeText(clientSearch)
    if (!term) return []
    return clients
      .filter(
        (client) =>
          normalizeText(client.name).includes(term) &&
          !selectedClients.some((selected) => selected.id === client.id)
      )
      .slice(0, 8)
  }, [clients, clientSearch, selectedClients])

  const selectedTemplates = useMemo(
    () => templates.filter((template) => selectedTemplateIds.includes(template.id)),
    [templates, selectedTemplateIds]
  )
  const matrix = useMemo(
    () => buildMatrix(selectedTemplates, selectedClients, extrasByClient, overrides),
    [selectedTemplates, selectedClients, extrasByClient, overrides]
  )
  const readinessSummary = useMemo(
    () => summarizeReadiness(matrix.map((item) => readiness[item.key]).filter(Boolean)),
    [matrix, readiness]
  )
  // Valor digitado/alterado sem confirmar nunca gera: item sai dos prontos
  // até a pessoa clicar em Confirmar (ou apagar o rascunho).
  const readyItems = matrix.filter(
    (item) => readiness[item.key]?.ready && !hasUnconfirmedValues(item)
  )
  const unconfirmedCount = matrix.reduce(
    (total, item) => total + unconfirmedFields(item).length,
    0
  )
  const blockedItems = matrix.filter(
    (item) => readiness[item.key] && !readiness[item.key].ready
  )
  const doneCount = Object.keys(results).length

  function toInput(item: MatrixItem): BatchItemInput {
    return {
      templateId: item.templateId,
      clientId: item.clientId,
      secondClientId: item.extras.secondClientId ?? null,
      processId: item.extras.processId ?? null,
      contractId: item.extras.contractId ?? null,
      productId: item.extras.productId ?? null,
      lawyerId: item.extras.lawyerId ?? null,
      // Só o confirmado vai para prontidão/geração; rascunho não grava nada.
      manualValues: confirmedManualValues(item),
      confirmedFields: Object.keys(confirmedManualValues(item)),
      fileName: item.fileName,
    }
  }

  async function runReadiness(items: MatrixItem[]) {
    if (items.length === 0) {
      setReadiness({})
      return
    }
    const seq = ++checkSeq.current
    setChecking(true)
    setCheckError('')
    try {
      const response = await checkBatchReadiness(items.map(toInput))
      if (seq !== checkSeq.current) return
      const next: Record<string, BatchReadinessItem> = {}
      for (const entry of response.items) {
        const item = items[entry.index]
        if (item) next[item.key] = entry
      }
      setReadiness(next)
      // Adota o nome sugerido pelo servidor, salvo se a pessoa já editou.
      setOverrides((current) => {
        const updated = { ...current }
        for (const entry of response.items) {
          const item = items[entry.index]
          if (item && entry.fileNameSuggestion && !editedFileNames.has(item.key)) {
            updated[item.key] = { ...updated[item.key], fileName: entry.fileNameSuggestion }
          }
        }
        return updated
      })
    } catch (err) {
      if (seq === checkSeq.current) {
        setCheckError(
          err instanceof Error
            ? `Não foi possível conferir a prontidão: ${err.message}`
            : 'Não foi possível conferir a prontidão.'
        )
      }
    } finally {
      if (seq === checkSeq.current) setChecking(false)
    }
  }

  // Confere a prontidão automaticamente quando a matriz muda.
  const matrixSignature = matrix
    .map(
      (item) =>
        `${item.key}|${JSON.stringify(item.extras)}|${JSON.stringify(confirmedManualValues(item))}`
    )
    .join(';')
  useEffect(() => {
    if (loading || generating) return
    const timer = setTimeout(() => { void runReadiness(matrix) }, 600)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matrixSignature, loading])

  function toggleTemplate(id: string) {
    setSelectedTemplateIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    )
  }

  function applyKit(kitId: string) {
    const kit = DOCUMENT_KITS.find((item) => item.id === kitId)
    if (!kit) return
    const matched = matchKitTemplates(kit, templates)
    setSelectedTemplateIds((current) => [...new Set([...current, ...matched.map((t) => t.id)])])
  }

  function addClient(client: BatchClientOption) {
    setSelectedClients((current) => [...current, client])
    setClientSearch('')
  }

  function removeClient(id: number) {
    setSelectedClients((current) => current.filter((client) => client.id !== id))
  }

  function setExtra(clientId: number, field: keyof ClientExtras, value: string) {
    setExtrasByClient((current) => ({
      ...current,
      [clientId]: { ...current[clientId], [field]: value ? Number(value) : null },
    }))
  }

  function setManualValue(item: MatrixItem, field: string, value: string) {
    // Editar só mexe no rascunho: nada grava e, se já estava confirmado,
    // a confirmação reabre até clicar em Confirmar de novo.
    const next = setCompletionDraft(item, field, value)
    setOverrides((current) => ({
      ...current,
      [item.key]: { ...current[item.key], ...next },
    }))
  }

  // Confirmar GRAVA NA HORA no cadastro (botão promete isso): só marca como
  // confirmado depois que o servidor confere a gravação. Erro é legível e
  // nada fica confirmado fingindo que salvou.
  async function confirmManualValues(
    item: MatrixItem,
    fields: Array<{ field: string; label: string; savesToRegistry: boolean }>
  ) {
    const pending = fields.filter(
      (entry) =>
        (item.manualValues[entry.field] ?? '').trim() !== '' &&
        !isValueConfirmed(item, entry.field)
    )
    if (pending.length === 0 || confirmSaving[item.key]) return
    const registry = pending.filter((entry) => entry.savesToRegistry)
    setConfirmSaving((current) => ({ ...current, [item.key]: true }))
    setConfirmError((current) => ({ ...current, [item.key]: '' }))
    try {
      if (registry.length > 0) {
        const values: Record<string, string> = {}
        const replaceFrom: Record<string, string> = {}
        for (const entry of registry) {
          values[entry.field] = (item.manualValues[entry.field] ?? '').trim()
          const previous = savedRegistryValues[item.key]?.[entry.field]
          if (previous) replaceFrom[entry.field] = previous
        }
        const result = await saveCompletedClientData({
          templateId: item.templateId,
          clientId: item.clientId,
          secondClientId: item.extras.secondClientId ?? null,
          values,
          replaceFrom,
        })
        if (result.saved.length === 0) {
          throw new Error('O servidor não confirmou a gravação no cadastro.')
        }
        setSavedRegistryValues((current) => ({
          ...current,
          [item.key]: { ...current[item.key], ...values },
        }))
      }
      const next = confirmAllCompletionValues(item, pending)
      setOverrides((current) => ({
        ...current,
        [item.key]: { ...current[item.key], ...next },
      }))
    } catch (err) {
      setConfirmError((current) => ({
        ...current,
        [item.key]:
          err instanceof Error
            ? `Não gravou no cadastro: ${err.message}`
            : 'Não gravou no cadastro. Tente de novo.',
      }))
    } finally {
      setConfirmSaving((current) => ({ ...current, [item.key]: false }))
    }
  }

  function confirmManualValue(
    item: MatrixItem,
    field: string,
    label: string,
    savesToRegistry: boolean
  ) {
    void confirmManualValues(item, [{ field, label, savesToRegistry }])
  }

  function confirmAllManualValues(
    item: MatrixItem,
    fields: Array<{ field: string; label: string; savesToRegistry: boolean }>
  ) {
    void confirmManualValues(item, fields)
  }

  function setFileName(item: MatrixItem, value: string) {
    setEditedFileNames((current) => new Set(current).add(item.key))
    setOverrides((current) => ({
      ...current,
      [item.key]: { ...current[item.key], fileName: value },
    }))
  }

  async function handleGenerate() {
    if (readyItems.length === 0) return
    setGenerating(true)
    setGenerateError('')
    setResults({})
    setBatchIds([])
    try {
      // Em blocos pequenos para mostrar progresso item a item e isolar falhas.
      for (let start = 0; start < readyItems.length; start += CHUNK_SIZE) {
        const chunk = readyItems.slice(start, start + CHUNK_SIZE)
        setGeneratingKeys(new Set(chunk.map((item) => item.key)))
        try {
          const response = await generateBatch({
            items: chunk.map(toInput),
            format,
            saveToAcervo,
          })
          setBatchIds((current) => [...current, response.batchId])
          setResults((current) => {
            const next = { ...current }
            for (const result of response.results) {
              const item = chunk[result.index]
              if (item) next[item.key] = result
            }
            return next
          })
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Falha ao gerar estes documentos.'
          setResults((current) => {
            const next = { ...current }
            for (const item of chunk) {
              next[item.key] = {
                index: 0,
                status: 'error',
                files: [],
                missingTags: [],
                error: message,
                acervoStatus: 'failed',
              }
            }
            return next
          })
        }
      }
      onBatchFinished?.()
    } finally {
      setGenerating(false)
      setGeneratingKeys(new Set())
    }
  }

  async function handleRetryAcervo(item: MatrixItem, result: BatchResultItem) {
    if (!result.generatedDocumentId) return
    setRetrying((current) => new Set(current).add(item.key))
    try {
      const updated = await retryAcervoSave(result.generatedDocumentId)
      setResults((current) => ({
        ...current,
        [item.key]: { ...result, ...updated, files: updated.files?.length ? updated.files : result.files },
      }))
      onBatchFinished?.()
    } catch (err) {
      setResults((current) => ({
        ...current,
        [item.key]: {
          ...result,
          error: err instanceof Error ? err.message : 'Não foi possível salvar no Acervo.',
        },
      }))
    } finally {
      setRetrying((current) => {
        const next = new Set(current)
        next.delete(item.key)
        return next
      })
    }
  }

  async function handleZip() {
    const downloadable = matrix.flatMap((item) =>
      (results[item.key]?.files ?? [])
        .filter((file) => file.downloadPath)
        .map((file) => ({ item, file }))
    )
    if (downloadable.length === 0) {
      setGenerateError(
        'Nenhum arquivo disponível para baixar em .zip. Baixe item a item pelo botão Baixar.'
      )
      return
    }
    setZipping(true)
    try {
      const zip = new PizZip()
      const used = new Set<string>()
      for (const { item, file } of downloadable) {
        const response = await fetch(file.downloadPath as string, { credentials: 'same-origin' })
        if (!response.ok) continue
        const folder = item.clientName.replace(/[\\/:*?"<>|]/g, ' ').trim()
        zip.file(`${folder}/${uniqueZipName(file.fileName, used)}`, await response.arrayBuffer())
      }
      saveBlob(
        zip.generate({ type: 'blob', mimeType: 'application/zip' }),
        `documentos-${new Date().toISOString().slice(0, 10)}.zip`
      )
    } catch {
      setGenerateError('Não foi possível montar o .zip. Baixe os arquivos item a item.')
    } finally {
      setZipping(false)
    }
  }

  function newBatch() {
    setResults({})
    setBatchIds([])
    setGenerateError('')
    void runReadiness(matrix)
  }

  if (loading) {
    return (
      <div className={CARD} role="status">
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 size={16} className="animate-spin" /> Carregando modelos e clientes...
        </p>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className={CARD} role="alert">
        <p className="flex items-start gap-2 text-sm text-rose-700">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" /> {loadError}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Passo 1: modelos */}
      <section className={CARD} aria-labelledby="lote-modelos">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-[#2563eb] to-[#06b6d4] text-white shadow-sm">
            <FileText size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Passo 1</p>
            <h2 id="lote-modelos" className="text-lg font-bold text-slate-900">
              Quais documentos você quer gerar?
            </h2>
          </div>
          <span className="ml-auto shrink-0 rounded-full bg-[#e3eeff] px-2.5 py-1 text-[10px] font-bold text-[#2563eb]">
            {selectedTemplateIds.length} selecionado(s)
          </span>
        </div>

        <div className="ij-tabbar mb-4 flex max-w-full gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0" aria-label="Kits de documentos">
          {DOCUMENT_KITS.map((kit) => {
            const matched = matchKitTemplates(kit, templates)
            return (
              <button
                key={kit.id}
                type="button"
                onClick={() => applyKit(kit.id)}
                disabled={matched.length === 0}
                title={kit.description}
                className={`${CHIP} border-[#cfe2ff] bg-[#f3f8ff] text-[#2563eb] hover:bg-[#e3eeff] disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <Sparkles size={13} /> {kit.name}
                <span className="text-slate-400">
                  {matched.length}/{kit.pieces.length} modelos
                </span>
              </button>
            )
          })}
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              type="search"
              aria-label="Buscar modelo"
              placeholder="Buscar modelo..."
              value={templateSearch}
              onChange={(event) => setTemplateSearch(event.target.value)}
              className={`${INPUT} pl-9`}
            />
          </div>
          <div className="ij-tabbar flex max-w-full gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0" aria-label="Categorias">
            {categories.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setCategory(item)}
                aria-pressed={category === item}
                className={`${CHIP} ${
                  category === item
                    ? 'border-[#cfe2ff] bg-[#e3eeff] text-[#2563eb]'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        {visibleTemplates.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
            Nenhum modelo encontrado. Cadastre e publique um modelo em “Gestão de Modelos”.
          </p>
        ) : (
          <ul className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {visibleTemplates.map((template) => {
              const checked = selectedTemplateIds.includes(template.id)
              return (
                <li key={template.id}>
                  <label
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition sm:gap-3 sm:p-3 ${
                      checked
                        ? 'border-blue-300 bg-[#f3f8ff] ring-1 ring-blue-200'
                        : 'border-slate-200 hover:border-blue-200'
                    } ${template.published ? '' : 'cursor-not-allowed opacity-60'}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!template.published}
                      onChange={() => toggleTemplate(template.id)}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[#2563eb] sm:h-4 sm:w-4"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-800">
                        {template.name}
                      </span>
                      <span className="text-xs text-slate-400">
                        {template.category || 'Geral'}
                        {template.published ? '' : ' · ainda não publicado'}
                      </span>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Passo 2: clientes */}
      <section className={CARD} aria-labelledby="lote-clientes">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[#e3eeff] text-[#2563eb]">
            <UserPlus size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Passo 2</p>
            <h2 id="lote-clientes" className="text-lg font-bold text-slate-900">
              Para quais clientes?
            </h2>
          </div>
          <span className="ml-auto shrink-0 rounded-full bg-[#e3eeff] px-2.5 py-1 text-[10px] font-bold text-[#2563eb]">
            {selectedClients.length} cliente(s)
          </span>
        </div>

        <div className="relative max-w-xl">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
          <input
            type="search"
            aria-label="Buscar cliente para adicionar"
            placeholder="Digite o nome do cliente para adicionar..."
            value={clientSearch}
            onChange={(event) => setClientSearch(event.target.value)}
            className={`${INPUT} pl-9`}
          />
          {clientSuggestions.length > 0 && (
            <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
              {clientSuggestions.map((client) => (
                <li key={client.id}>
                  <button
                    type="button"
                    onClick={() => addClient(client)}
                    className="flex min-h-11 w-full items-center gap-2 px-3.5 py-2.5 text-left text-sm text-slate-700 hover:bg-[#f3f8ff]"
                  >
                    <Plus size={14} className="shrink-0 text-[#2563eb]" /> <span className="min-w-0 break-words">{client.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {selectedClients.length === 0 ? (
          <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
            Nenhum cliente adicionado ainda. Você pode gerar para um ou vários clientes de uma vez.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {selectedClients.map((client) => {
              const extras = extrasByClient[client.id] ?? {}
              const clientProcesses = filterByClient(processes, client.id)
              const clientContracts = filterByClient(contracts, client.id)
              return (
                <fieldset key={client.id} className="rounded-2xl border border-slate-200 p-3 sm:p-4">
                  <legend className="sr-only">Dados de {client.name}</legend>
                  <div className="mb-3 flex items-center gap-2">
                    <strong className="ij-break min-w-0 flex-1 text-sm text-slate-800">{client.name}</strong>
                    <button
                      type="button"
                      onClick={() => removeClient(client.id)}
                      aria-label={`Remover ${client.name}`}
                      className="ml-auto inline-flex min-h-11 md:min-h-9 shrink-0 items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 hover:border-rose-200 hover:text-rose-600"
                    >
                      <X size={12} /> Remover
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 [&>*]:min-w-0 sm:gap-3 lg:grid-cols-3">
                    <div>
                      <label className={LABEL} htmlFor={`segundo-${client.id}`}>2º cliente (se houver)</label>
                      <select
                        id={`segundo-${client.id}`}
                        className={INPUT}
                        value={extras.secondClientId ?? ''}
                        onChange={(event) => setExtra(client.id, 'secondClientId', event.target.value)}
                      >
                        <option value="">Nenhum</option>
                        {clients
                          .filter((other) => other.id !== client.id)
                          .map((other) => (
                            <option key={other.id} value={other.id}>{other.name}</option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL} htmlFor={`processo-${client.id}`}>Processo</label>
                      <select
                        id={`processo-${client.id}`}
                        className={INPUT}
                        value={extras.processId ?? ''}
                        onChange={(event) => setExtra(client.id, 'processId', event.target.value)}
                      >
                        <option value="">Nenhum</option>
                        {clientProcesses.rows.map((process) => (
                          <option key={process.id} value={process.id}>{process.number}</option>
                        ))}
                      </select>
                      {!clientProcesses.filtered && (
                        <p className="mt-1 text-[11px] text-slate-400">
                          Lista geral: confira se o processo é deste cliente.
                        </p>
                      )}
                    </div>
                    <div>
                      <label className={LABEL} htmlFor={`contrato-${client.id}`}>Contrato</label>
                      <select
                        id={`contrato-${client.id}`}
                        className={INPUT}
                        value={extras.contractId ?? ''}
                        onChange={(event) => setExtra(client.id, 'contractId', event.target.value)}
                      >
                        <option value="">Nenhum</option>
                        {clientContracts.rows.map((contract) => {
                          const cancelled = isCancelledContractStatus(contract.status)
                          return (
                            <option key={contract.id} value={contract.id} disabled={cancelled}>
                              CT-{contract.id}{cancelled ? ' — Cancelado (não gera documento)' : ''}
                            </option>
                          )
                        })}
                      </select>
                      {!clientContracts.filtered && (
                        <p className="mt-1 text-[11px] text-slate-400">
                          Lista geral: confira se o contrato é deste cliente.
                        </p>
                      )}
                    </div>
                    <div>
                      <label className={LABEL} htmlFor={`produto-${client.id}`}>Produto/serviço</label>
                      <select
                        id={`produto-${client.id}`}
                        className={INPUT}
                        value={extras.productId ?? ''}
                        onChange={(event) => setExtra(client.id, 'productId', event.target.value)}
                      >
                        <option value="">Nenhum</option>
                        {products.map((product) => (
                          <option key={product.id} value={product.id}>{product.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <label className={LABEL} htmlFor={`advogado-${client.id}`}>Advogado responsável</label>
                      <select
                        id={`advogado-${client.id}`}
                        className={INPUT}
                        value={extras.lawyerId ?? ''}
                        onChange={(event) => setExtra(client.id, 'lawyerId', event.target.value)}
                      >
                        <option value="">Nenhum</option>
                        {lawyers.map((lawyer) => (
                          <option key={lawyer.id} value={lawyer.id}>{lawyer.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </fieldset>
              )
            })}
          </div>
        )}
      </section>

      {/* Passo 3: formato e destino */}
      <section className={CARD} aria-labelledby="lote-formato">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Passo 3</p>
        <h2 id="lote-formato" className="mb-4 text-lg font-bold text-slate-900">
          Formato e onde guardar
        </h2>
        <div className="ij-tabbar -mx-1 flex max-w-full items-center gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0" role="radiogroup" aria-label="Formato">
          {(
            [
              ['docx', 'Word (.docx)'],
              ['pdf', 'PDF'],
              ['both', 'Word + PDF'],
            ] as [BatchFormat, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={format === value}
              onClick={() => setFormat(value)}
              className={`${CHIP} px-4 py-2 text-sm ${
                format === value
                  ? 'border-[#cfe2ff] bg-[#e3eeff] text-[#2563eb]'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mt-4 space-y-2">
          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1 text-sm text-slate-700 md:min-h-0 md:py-0">
            <input
              type="checkbox"
              checked={saveToAcervo}
              onChange={(event) => setSaveToAcervo(event.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[#2563eb] sm:h-4 sm:w-4"
            />
            <span>
              <strong>Salvar no Acervo</strong>, na pasta de cada cliente
              <span className="block text-xs text-slate-400">
                Recomendado: o documento fica guardado e registrado no histórico.
              </span>
            </span>
          </label>
          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1 text-sm text-slate-700 md:min-h-0 md:py-0">
            <input
              type="checkbox"
              checked={wantZip}
              onChange={(event) => setWantZip(event.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[#2563eb] sm:h-4 sm:w-4"
            />
            <span>
              <strong>Baixar tudo em um arquivo .zip</strong> ao final
              <span className="block text-xs text-slate-400">
                Os arquivos vêm separados em pastas por cliente.
              </span>
            </span>
          </label>
        </div>
      </section>

      {/* Passo 4: matriz */}
      <section className={CARD} aria-labelledby="lote-matriz">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Passo 4</p>
            <h2 id="lote-matriz" className="text-lg font-bold text-slate-900">
              Confira e gere
            </h2>
          </div>
          <p className="w-full text-sm text-slate-500 sm:ml-auto sm:w-auto" aria-live="polite">
            {matrix.length === 0
              ? 'Nenhum documento ainda'
              : `${selectedTemplates.length} modelo(s) × ${selectedClients.length} cliente(s) = ${matrix.length} documento(s)`}
            {matrix.length > 0 &&
              (checking
                ? ' · conferindo...'
                : ` · ${readinessSummary.ready} pronto(s), ${readinessSummary.blocked} com pendência`)}
          </p>
        </div>

        {checkError && (
          <p className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="alert">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" /> {checkError}
          </p>
        )}

        {matrix.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
            Escolha pelo menos um modelo e um cliente para ver aqui a lista de documentos.
          </p>
        ) : (
          <div className="min-w-0 overflow-x-clip md:overflow-x-auto md:overscroll-x-contain">
            <table className="block w-full text-left text-sm md:table md:min-w-[760px]">
              <thead className="hidden md:table-header-group">
                <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                  <th className="py-2 pr-3">Documento</th>
                  <th className="py-2 pr-3">Nome do arquivo</th>
                  <th className="py-2 pr-3">Onde vai ficar</th>
                  <th className="py-2">Situação</th>
                </tr>
              </thead>
              <tbody className="block space-y-3 md:table-row-group md:space-y-0 md:divide-y md:divide-slate-100">
                {matrix.map((item) => {
                  const info = readiness[item.key]
                  const result = results[item.key]
                  const minor = minorLabel(info?.minor)
                  const fillable = info ? fillablePendencies(info.pendencies) : []
                  // Pendência estrutural (não completável digitando) aparece
                  // como bloqueio com mensagem, nunca como caixinha.
                  const blocking = info
                    ? info.pendencies.filter((pendency) => !fillable.includes(pendency))
                    : []
                  // Campos a completar + já confirmados (continuam editáveis
                  // antes de gerar; editar reabre a confirmação).
                  const completionFields = info
                    ? completionFieldsFor(info.pendencies, item.confirmedMeta)
                    : []
                  const itemUnconfirmed = unconfirmedFields(item)
                  const pdfMissing =
                    result &&
                    (format === 'pdf' || format === 'both') &&
                    result.files.length > 0 &&
                    !result.files.some((file) => file.format === 'pdf')
                  return (
                    <tr key={item.key} className="block rounded-2xl border border-slate-200 bg-slate-50/50 p-3 align-top md:table-row md:rounded-none md:border-0 md:bg-transparent md:p-0">
                      <td className="block pb-2 md:table-cell md:py-3 md:pr-3">
                        <strong className="block break-words text-slate-800">{item.templateName}</strong>
                        <span className="break-words text-xs text-slate-500">{item.clientName}</span>
                        {minor && (
                          <span className="ij-break mt-1 block w-fit max-w-full rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                            {minor}
                            {info?.minor?.guardianName ? ` (${info.minor.guardianName})` : ''}
                          </span>
                        )}
                      </td>
                      <td className="block pb-2 md:table-cell md:py-3 md:pr-3">
                        <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 md:hidden">Nome do arquivo</span>
                        <input
                          aria-label={`Nome do arquivo de ${item.templateName} para ${item.clientName}`}
                          value={item.fileName}
                          onChange={(event) => setFileName(item, event.target.value)}
                          className={`${INPUT} min-w-0 py-2 md:min-w-52 md:py-1.5 md:text-[13px]`}
                        />
                        <span className="mt-1 block text-[11px] text-slate-400">
                          {format === 'both' ? '.docx e .pdf' : format === 'pdf' ? '.pdf' : '.docx'}
                        </span>
                      </td>
                      <td className="block pb-2 text-xs text-slate-500 md:table-cell md:py-3 md:pr-3">
                        <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 md:hidden">Onde vai ficar</span>
                        {saveToAcervo ? (
                          <span className="ij-break">Acervo › pasta de {item.clientName}</span>
                        ) : (
                          'Somente download'
                        )}
                      </td>
                      <td className="block border-t border-slate-200 pt-3 md:table-cell md:min-w-56 md:border-0 md:py-3">
                        <span className="mb-2 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 md:hidden">Situação</span>
                        {generatingKeys.has(item.key) ? (
                          <span className="flex items-center gap-2 text-slate-500">
                            <Loader2 size={14} className="animate-spin" /> Gerando...
                          </span>
                        ) : result ? (
                          <div className="space-y-1.5">
                            {result.error && result.files.length === 0 ? (
                              <p className="flex items-start gap-1.5 text-rose-700">
                                <ShieldAlert size={14} className="mt-0.5 shrink-0" /> {result.error}
                              </p>
                            ) : (
                              <p className="flex items-center gap-1.5 font-semibold text-emerald-700">
                                <CheckCircle2 size={14} />
                                {result.acervoStatus === 'saved'
                                  ? 'Salvo no Acervo ✓'
                                  : 'Documento gerado'}
                              </p>
                            )}
                            {pdfMissing && (
                              <p className="flex items-start gap-1.5 text-amber-700">
                                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                                {result.error ||
                                  'O PDF não ficou pronto agora; o Word foi gerado normalmente.'}
                              </p>
                            )}
                            {result.savedClientData && result.savedClientData.length > 0 && (
                              <p className="flex items-start gap-1.5 text-xs font-semibold text-emerald-700">
                                <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
                                Cadastro atualizado:{' '}
                                {result.savedClientData
                                  .map((saved) => `${saved.label} de ${saved.clientName}`)
                                  .join('; ')}
                                .
                              </p>
                            )}
                            {result.missingTags.length > 0 && (
                              <p className="text-xs text-amber-700">
                                Sem valor para: {result.missingTags.join(', ')}. Confira antes de assinar.
                              </p>
                            )}
                            <div className="flex flex-wrap gap-2">
                              {result.files.map((file) => (
                                <span key={`${file.format}-${file.fileName}`} className="flex gap-2">
                                  {file.downloadPath && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void downloadFromPath(file.downloadPath as string, file.fileName)
                                          .catch(() => setGenerateError('Não foi possível baixar o arquivo.'))
                                      }
                                      className="inline-flex min-h-11 md:min-h-9 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-blue-200"
                                    >
                                      <Download size={11} /> Baixar {file.format}
                                    </button>
                                  )}
                                </span>
                              ))}
                              {result.generatedDocumentId &&
                                result.acervoStatus !== 'saved' &&
                                saveToAcervo && (
                                  <button
                                    type="button"
                                    disabled={retrying.has(item.key)}
                                    onClick={() => void handleRetryAcervo(item, result)}
                                    className="inline-flex min-h-11 md:min-h-9 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 disabled:opacity-50"
                                  >
                                    {retrying.has(item.key) ? (
                                      <Loader2 size={11} className="animate-spin" />
                                    ) : (
                                      <RefreshCw size={11} />
                                    )}
                                    Pendente no Acervo — tentar de novo
                                  </button>
                                )}
                            </div>
                          </div>
                        ) : checking && !info ? (
                          <span className="flex items-center gap-2 text-slate-400">
                            <Loader2 size={14} className="animate-spin" /> Conferindo...
                          </span>
                        ) : info ? (
                          <div className="space-y-2">
                            {info.ready && itemUnconfirmed.length === 0 ? (
                              <span className="flex items-center gap-1.5 font-semibold text-emerald-700">
                                <CheckCircle2 size={14} /> Pronto para gerar
                              </span>
                            ) : (
                              <p className="flex items-center gap-1.5 font-semibold text-amber-700">
                                <AlertTriangle size={14} />{' '}
                                {itemUnconfirmed.length > 0
                                  ? 'Confira e confirme os valores'
                                  : 'Falta completar'}
                              </p>
                            )}
                            {blocking.map((pendency) => (
                              <p key={pendency.code + pendency.message} className="text-xs text-slate-600">
                                {pendency.message}{' '}
                                {pendency.code.startsWith('SHARED_CUSTODY') && (
                                  <a
                                    href={`/clientes/${item.clientId}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex min-h-[44px] items-center font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-800 md:min-h-0"
                                  >
                                    Abrir ficha do cliente
                                  </a>
                                )}
                              </p>
                            ))}
                            {confirmError[item.key] && (
                              <p className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                                {confirmError[item.key]}
                              </p>
                            )}
                            {completionFields.map((entry) => {
                              const draft = item.manualValues[entry.field] ?? ''
                              const confirmed = isValueConfirmed(item, entry.field)
                              const suggestions = isNationalityField(entry.field, entry.label)
                                ? suggestNationalityDemonyms(draft)
                                : []
                              return (
                                <div
                                  key={entry.field}
                                  className={`space-y-2 rounded-xl border-2 p-3 ${
                                    confirmed
                                      ? 'border-emerald-300 bg-emerald-50/70'
                                      : 'border-amber-400 bg-amber-50'
                                  }`}
                                >
                                  <label className={LABEL} htmlFor={`${item.key}-${entry.field}`}>
                                    {entry.label}
                                    {confirmed ? ' — confirmado ✓' : ' — falta confirmar'}
                                  </label>
                                  <input
                                    id={`${item.key}-${entry.field}`}
                                    value={draft}
                                    onChange={(event) =>
                                      setManualValue(item, entry.field, event.target.value)
                                    }
                                    onKeyDown={(event) => {
                                      // Enter confirma este campo; nunca gera o lote.
                                      if (event.key === 'Enter') {
                                        event.preventDefault()
                                        confirmManualValue(
                                          item,
                                          entry.field,
                                          entry.label,
                                          entry.savesToRegistry
                                        )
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
                                          onClick={() => setManualValue(item, entry.field, option)}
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
                                        disabled={draft.trim() === '' || confirmSaving[item.key]}
                                        onClick={() =>
                                          confirmManualValue(
                                            item,
                                            entry.field,
                                            entry.label,
                                            entry.savesToRegistry
                                          )
                                        }
                                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300 disabled:text-slate-600"
                                      >
                                        <CheckCircle2 size={16} />{' '}
                                        {confirmSaving[item.key]
                                          ? 'Gravando no cadastro…'
                                          : confirmButtonLabel(entry.savesToRegistry)}
                                      </button>
                                      {draft.trim() === '' && (
                                        <p className="text-center text-[11px] font-semibold text-amber-700">
                                          Digite o valor acima e confirme neste botão — digitar
                                          sozinho não grava nada.
                                        </p>
                                      )}
                                    </>
                                  )}
                                </div>
                              )
                            })}
                            {completionFields.filter(
                              (entry) =>
                                (item.manualValues[entry.field] ?? '').trim() !== '' &&
                                !isValueConfirmed(item, entry.field)
                            ).length > 1 && (
                              <button
                                type="button"
                                onClick={() => confirmAllManualValues(item, completionFields)}
                                className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-blue-300 bg-white px-4 py-2.5 text-sm font-bold text-blue-700 hover:border-blue-500"
                              >
                                <CheckCircle2 size={15} /> Confirmar todos
                              </button>
                            )}
                            {completionFields.length > 0 && (
                              <p className="text-[11px] text-slate-400">
                                Digitar não grava nada: só o valor confirmado entra no documento
                                {completionFields.some((entry) => entry.savesToRegistry)
                                  ? ' e atualiza o cadastro do cliente ao gerar.'
                                  : '.'}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">Aguardando conferência</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {unconfirmedCount > 0 && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="alert">
            {unconfirmedCount} valor(es) digitado(s) aguardando confirmação. Confira cada um e
            clique em Confirmar — sem confirmar, nada é gravado no cadastro e o documento não é
            gerado com esse valor.
          </p>
        )}
        {blockedItems.length > 0 && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {blockedItems.length} documento(s) com pendência não serão gerados agora. Complete os
            dados acima ou gere os demais e volte depois.
          </p>
        )}
        {generateError && (
          <p className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
            <ShieldAlert size={15} className="mt-0.5 shrink-0" /> {generateError}
          </p>
        )}

        <div className="mt-4 sm:mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={!canGenerate || generating || checking || readyItems.length === 0}
            title={canGenerate ? undefined : 'Sem permissão para gerar documentos'}
            className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0 w-full disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto`}
          >
            {generating ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
            {generating
              ? `Gerando... ${doneCount} de ${readyItems.length}`
              : `Gerar ${readyItems.length} documento(s)`}
          </button>
          {doneCount > 0 && !generating && (
            <>
              <button
                type="button"
                onClick={() => void handleZip()}
                disabled={zipping}
                className={`${CHIP} flex-1 justify-center border-slate-200 bg-white px-4 py-2 text-sm text-slate-700 hover:border-blue-200 disabled:opacity-50 sm:flex-none`}
              >
                {zipping ? <Loader2 size={14} className="animate-spin" /> : <FileArchive size={14} />}
                Baixar .zip
              </button>
              <button
                type="button"
                onClick={newBatch}
                className={`${CHIP} flex-1 justify-center border-slate-200 bg-white px-4 py-2 text-sm text-slate-700 hover:border-blue-200 sm:flex-none`}
              >
                <RefreshCw size={14} /> Novo lote
              </button>
              <span className="text-xs text-slate-400">
                Lote registrado no histórico
                {batchIds.length > 0 ? ` (${batchIds.length} remessa(s))` : ''}.
              </span>
            </>
          )}
          {wantZip && doneCount > 0 && !generating && (
            <span className="text-xs text-slate-400">Use “Baixar .zip” para reunir os arquivos.</span>
          )}
        </div>
      </section>
    </div>
  )
}
