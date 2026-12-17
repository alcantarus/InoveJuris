'use client'

import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  History,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import {
  deleteGeneratedDocument,
  listGeneratedDocuments,
  retryAcervoSave,
  type GeneratedDocumentSummary,
} from '@/lib/documents/api-client'
import { useCan } from '@/lib/use-permission'

const STATUS_LABEL: Record<string, string> = {
  generated: 'Gerado',
  preview: 'Prévia',
  final: 'Emitido',
  error: 'Erro',
  attached: 'No Acervo',
  acervo_pending: 'Pendente no Acervo',
}

export function GeneratedDocumentsPanel({
  clientId,
  refreshKey = 0,
}: {
  clientId?: number
  /** Mude o valor para recarregar (ex.: depois de gerar um lote). */
  refreshKey?: number
}) {
  const [documents, setDocuments] = useState<GeneratedDocumentSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retrying, setRetrying] = useState<Set<string>>(new Set())
  const [notice, setNotice] = useState('')
  const canRead = useCan('documents.read')
  const canGenerate = useCan('doc_generation.create')
  const canDelete = useCan('documents.delete')

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')

    listGeneratedDocuments(clientId)
      .then((data) => { if (alive) setDocuments(data.documents) })
      .catch((err) => { if (alive) setError(err instanceof Error ? err.message : 'Falha ao carregar o histórico.') })
      .finally(() => { if (alive) setLoading(false) })

    return () => { alive = false }
  }, [clientId, refreshKey])

  async function handleRetry(document: GeneratedDocumentSummary) {
    setRetrying((current) => new Set(current).add(document.id))
    setNotice('')
    try {
      await retryAcervoSave(document.id)
      setDocuments((current) =>
        current.map((item) =>
          item.id === document.id ? { ...item, acervo_status: 'saved' } : item
        )
      )
      setNotice('Documento salvo no Acervo.')
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'Ainda não foi possível salvar no Acervo.'
      )
    } finally {
      setRetrying((current) => {
        const next = new Set(current)
        next.delete(document.id)
        return next
      })
    }
  }

  async function handleDelete(document: GeneratedDocumentSummary) {
    const nome = document.file_name ?? document.template_label ?? 'este documento'
    if (!confirm(`Excluir "${nome}"? Só prévia ou documento com erro pode ser excluído; documento emitido é registro e não apaga.`)) return
    try {
      const result = await deleteGeneratedDocument(document.id)
      setDocuments((current) => current.filter((item) => item.id !== document.id))
      setNotice(result.message)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Não foi possível excluir o documento.')
    }
  }

  return (
    <div className="rounded-[18px] border border-slate-200 bg-white shadow-sm">
      <div className="flex min-w-0 items-center gap-3 border-b border-slate-100 p-3.5 sm:p-5">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[#e3eeff] text-[#2563eb]">
          <History size={18} />
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Registro</p>
          <h2 className="text-lg font-bold text-slate-900">Documentos gerados</h2>
        </div>
        <span className="ml-auto shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">
          {documents.length}
        </span>
      </div>

      {notice && (
        <p className="border-b border-slate-100 px-3.5 sm:px-5 py-2 text-xs text-slate-600" role="status">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="flex items-center gap-2 p-3.5 sm:p-5 text-sm text-slate-500">
          <Loader2 size={15} className="animate-spin" /> Carregando...
        </p>
      ) : error ? (
        <p className="flex items-center gap-2 p-3.5 sm:p-5 text-sm text-rose-700">
          <AlertTriangle size={15} /> {error}
        </p>
      ) : documents.length === 0 ? (
        <p className="p-3.5 sm:p-5 text-sm text-slate-500">
          Nenhum documento gerado ainda. Gere o primeiro lote acima.
        </p>
      ) : (
        <div className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto">
          {documents.map((document) => {
            const acervoPending =
              document.acervo_status != null && document.acervo_status !== 'saved'
            return (
              <div key={document.id} className="flex flex-wrap items-center gap-2 p-3 sm:gap-3 sm:p-4">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500">
                  <FileText size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <strong className="ij-break block text-sm text-slate-800">
                    {document.file_name ?? document.template_label ?? 'Documento'}
                  </strong>
                  <small className="ij-break block text-[11px] text-slate-400">
                    {document.client_name ? `${document.client_name} · ` : ''}
                    {new Date(document.created_at).toLocaleString('pt-BR')}
                    {document.batch_id ? ' · lote' : ''}
                  </small>
                </div>
                {document.missing_tags.length > 0 && (
                  <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[9px] font-bold uppercase text-amber-700">
                    {document.missing_tags.length} sem valor
                  </span>
                )}
                {document.acervo_status === 'saved' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-bold uppercase text-emerald-700">
                    <CheckCircle2 size={10} /> No Acervo
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-bold uppercase text-emerald-700">
                    {STATUS_LABEL[document.status] ?? document.status}
                  </span>
                )}
                <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                  {canRead && (
                  <a
                    href={document.download_path ?? `/api/documents/${encodeURIComponent(document.id)}`}
                    className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-full sm:flex-none md:min-h-9 border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-blue-200"
                  >
                    <Download size={11} /> Baixar
                  </a>
                  )}
                  {canDelete && (document.status === 'preview' || document.status === 'error') && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(document)}
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-full sm:flex-none md:min-h-9 border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700"
                      title="Excluir prévia/documento com erro"
                    >
                      <Trash2 size={11} /> Excluir
                    </button>
                  )}
                  {canGenerate && acervoPending && (
                    <button
                      type="button"
                      disabled={retrying.has(document.id)}
                      onClick={() => void handleRetry(document)}
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-full sm:flex-none md:min-h-9 border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 disabled:opacity-50"
                    >
                      {retrying.has(document.id) ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <RefreshCw size={11} />
                      )}
                      Salvar no Acervo
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
