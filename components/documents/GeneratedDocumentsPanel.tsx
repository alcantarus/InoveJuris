'use client'

import React, { useEffect, useState } from 'react'
import { AlertTriangle, FileText, History, Loader2 } from 'lucide-react'
import {
  listGeneratedDocuments,
  type GeneratedDocumentSummary,
} from '@/lib/documents/api-client'

export function GeneratedDocumentsPanel({ clientId }: { clientId?: number }) {
  const [documents, setDocuments] = useState<GeneratedDocumentSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')

    listGeneratedDocuments(clientId)
      .then((data) => { if (alive) setDocuments(data.documents) })
      .catch((err) => { if (alive) setError(err instanceof Error ? err.message : 'Falha ao carregar o histórico.') })
      .finally(() => { if (alive) setLoading(false) })

    return () => { alive = false }
  }, [clientId])

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 border-b border-slate-100 p-5">
        <div className="grid h-10 w-10 place-items-center rounded-[10px] bg-[#e3eeff] text-[#2563eb]">
          <History size={18} />
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Registro</p>
          <h2 className="text-lg font-bold text-slate-900">Documentos gerados</h2>
        </div>
        <span className="ml-auto rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">
          {documents.length}
        </span>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 p-5 text-sm text-slate-500">
          <Loader2 size={15} className="animate-spin" /> Carregando...
        </p>
      ) : error ? (
        <p className="flex items-center gap-2 p-5 text-sm text-rose-700">
          <AlertTriangle size={15} /> {error}
        </p>
      ) : documents.length === 0 ? (
        <p className="p-5 text-sm text-slate-500">Nenhum documento gerado ainda.</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {documents.map((document) => (
            <div key={document.id} className="flex items-center gap-3 p-4">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500">
                <FileText size={16} />
              </div>
              <div className="min-w-0">
                <strong className="block truncate text-sm text-slate-800">
                  {document.template_label ?? 'Modelo'}
                </strong>
                <small className="block truncate font-mono text-[10px] text-slate-400">
                  {document.sha256.slice(0, 12)}... · {new Date(document.created_at).toLocaleString('pt-BR')}
                </small>
              </div>
              {document.missing_tags.length > 0 && (
                <span className="ml-auto rounded-full bg-amber-50 px-2.5 py-1 text-[9px] font-bold uppercase text-amber-700">
                  {document.missing_tags.length} sem valor
                </span>
              )}
              <span className="ml-auto rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-bold uppercase text-emerald-700">
                {document.status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
