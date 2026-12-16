'use client'

import React, { useEffect, useState } from 'react'
import { Check, FileText, History, Loader2, Upload } from 'lucide-react'
import { DOCUMENT_CATALOG } from '@/lib/documents/catalog'
import {
  analyzeTemplateFile,
  createTemplateVersion,
  downloadSeedTemplate,
  listDocumentTemplates,
  publishTemplateVersion,
  submitTemplateVersionForReview,
  type AnalyzeResult,
  type DocumentTemplateSummary,
  type DocumentVersionSummary,
} from '@/lib/documents/api-client'
import { uploadStorageFile } from '@/lib/storage-client'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/lib/button-styles'

const LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const INPUT =
  'w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Falha ao processar.'
}

export function TemplateStudio() {
  const [templates, setTemplates] = useState<DocumentTemplateSummary[]>([])
  const [versions, setVersions] = useState<DocumentVersionSummary[]>([])
  const [templateId, setTemplateId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [analysis, setAnalysis] = useState<AnalyzeResult | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<'' | 'analyzing' | 'saving' | 'publishing'>('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [templateFilter, setTemplateFilter] = useState('')
  const [versionFilter, setVersionFilter] = useState<'all' | 'published' | 'draft' | 'retired'>('all')
  const [seedPreset, setSeedPreset] = useState('contrato-honorarios')
  const [seedFields, setSeedFields] = useState<string[]>([])

  async function refresh() {
    try {
      const data = await listDocumentTemplates()
      setTemplates(data.templates)
      setVersions(data.versions)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  useEffect(() => { refresh() }, [])

  async function handleFile(selected: File | null) {
    setFile(selected)
    setAnalysis(null)
    setMapping({})
    setMessage('')
    setError('')
    if (!selected) return

    setBusy('analyzing')
    try {
      const result = await analyzeTemplateFile(selected)
      setAnalysis(result)
      setMessage(`${result.tags.length} variavel(is) detectada(s).`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  async function handleSave() {
    if (!templateId || !file || !analysis) {
      setError('Selecione o modelo, o arquivo e analise antes de salvar.')
      return
    }
    setBusy('saving')
    setError('')
    setMessage('')
    try {
      const { path } = await uploadStorageFile('templates', file, { path: `${Date.now()}_${file.name}` })
      await createTemplateVersion(templateId, {
        storagePath: path,
        tags: analysis.tags.map((tag) => ({ tag, sourceKey: mapping[tag] || null })),
      })
      setMessage('Versao salva como rascunho.')
      setFile(null)
      setAnalysis(null)
      setMapping({})
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  async function handlePublish() {
    if (!templateId) {
      setError('Selecione o modelo.')
      return
    }
    const draft = versions
      .filter((version) => version.template_id === templateId && (version.status === 'draft' || version.status === 'review'))
      .sort((a, b) => b.version - a.version)[0]

    if (!draft) {
      setError('Nenhum rascunho para publicar.')
      return
    }

    setBusy('publishing')
    setError('')
    setMessage('')
    try {
      await publishTemplateVersion(templateId, draft.id)
      setMessage(`Versao ${draft.version} publicada.`)
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const selectedVersions = versions
    .filter((version) => version.template_id === templateId)
    .filter((version) => versionFilter === 'all' || version.status === versionFilter)
  const filteredTemplates = templates.filter((template) =>
    template.name.toLowerCase().includes(templateFilter.trim().toLowerCase())
  )

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-sm">
            <Upload size={18} />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Modelos</p>
            <h2 className="text-lg font-bold text-slate-900">Estudio de modelos</h2>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <label className={LABEL}>Modelo existente</label>
            <input
              className={INPUT + ' mb-2 py-2 text-xs'}
              placeholder="Filtrar modelos..."
              value={templateFilter}
              onChange={(event) => setTemplateFilter(event.target.value)}
            />
            <select className={INPUT} value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
              <option value="">Selecione o modelo...</option>
              {filteredTemplates.map((template) => (
                <option key={template.id} value={template.id}>{template.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className={LABEL}>Arquivo .docx</label>
            <input
              type="file"
              accept=".docx"
              onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
              className="w-full rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-3 text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white"
            />
            {busy === 'analyzing' && (
              <p className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                <Loader2 size={13} className="animate-spin" /> Analisando no servidor...
              </p>
            )}
          </div>

          {analysis && analysis.tags.length > 0 && (
            <div className="space-y-2">
              <label className={LABEL}>Mapeamento das variaveis</label>
              {analysis.tags.map((tag) => (
                <div key={tag} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 sm:grid-cols-2">
                  <code className="truncate self-center font-mono text-xs font-semibold text-blue-700">{`[[${tag}]]`}</code>
                  <select
                    className={INPUT + ' py-2 text-xs'}
                    value={mapping[tag] || ''}
                    onChange={(event) => setMapping((prev) => ({ ...prev, [tag]: event.target.value }))}
                  >
                    <option value="">Sem mapeamento</option>
                    {DOCUMENT_CATALOG.map((variable) => (
                      <option key={variable.sourceKey} value={variable.sourceKey}>
                        {variable.category} - {variable.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {analysis && analysis.issues.length > 0 && (
            <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              {analysis.issues.map((issue, index) => (
                <li key={index}>[{issue.level}] {issue.message}</li>
              ))}
            </ul>
          )}

          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
            <label className={LABEL}>Modelo-semente</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <select className={INPUT} value={seedPreset} onChange={(event) => setSeedPreset(event.target.value)}>
                <option value="contrato-honorarios">Contrato de honorários</option>
                <option value="procuracao-ad-judicia">Procuração ad judicia</option>
              </select>
              <button
                type="button"
                className={BTN_OUTLINE}
                onClick={async () => {
                  try {
                    const { blob, fileName } = await downloadSeedTemplate(seedPreset, seedFields)
                    const url = URL.createObjectURL(blob)
                    const anchor = document.createElement('a')
                    anchor.href = url
                    anchor.download = fileName
                    anchor.click()
                    URL.revokeObjectURL(url)
                    setMessage('Modelo-semente baixado. Edite no Word e envie acima.')
                  } catch (err) {
                    setError(errorMessage(err))
                  }
                }}
              >
                Baixar semente
              </button>
            </div>
            <div className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
              {DOCUMENT_CATALOG.map((variable) => (
                <label key={variable.sourceKey} className="flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={seedFields.includes(variable.sourceKey)}
                    onChange={(event) =>
                      setSeedFields((prev) =>
                        event.target.checked
                          ? [...prev, variable.sourceKey]
                          : prev.filter((key) => key !== variable.sourceKey)
                      )
                    }
                  />
                  {variable.label}
                  <span className="font-mono text-[10px] text-slate-400">{variable.sourceKey}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_PRIMARY} disabled={!!busy} onClick={handleSave}>
              {busy === 'saving' ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              Salvar versao
            </button>
            <button type="button" className={BTN_OUTLINE} disabled={!!busy} onClick={handlePublish}>
              {busy === 'publishing' ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />}
              Publicar rascunho
            </button>
            <button
              type="button"
              className={BTN_OUTLINE}
              disabled={!!busy}
              onClick={async () => {
                const draft = versions
                  .filter((version) => version.template_id === templateId && version.status === 'draft')
                  .sort((a, b) => b.version - a.version)[0]
                if (!draft) {
                  setError('Nenhum rascunho para enviar a revisao.')
                  return
                }
                try {
                  await submitTemplateVersionForReview(templateId, draft.id)
                  setMessage(`Versao ${draft.version} enviada para revisao.`)
                  await refresh()
                } catch (err) {
                  setError(errorMessage(err))
                }
              }}
            >
              Enviar para revisao
            </button>
          </div>

          {message && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{message}</p>}
          {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center gap-3 border-b border-slate-100 p-5">
          <div className="grid h-10 w-10 place-items-center rounded-[10px] bg-[#e3eeff] text-[#2563eb]">
            <History size={18} />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Governanca</p>
            <h2 className="text-lg font-bold text-slate-900">Versoes do modelo</h2>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-3">
          {(['all', 'published', 'draft', 'retired'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setVersionFilter(status)}
              className={
                'rounded-full px-2.5 py-1 text-[10px] font-bold uppercase transition ' +
                (versionFilter === status ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500 hover:text-slate-700')
              }
            >
              {status === 'all' ? 'Todas' : status}
            </button>
          ))}
        </div>

        <div className="divide-y divide-slate-100">
          {selectedVersions.length === 0 && (
            <p className="p-5 text-sm text-slate-500">Selecione um modelo para ver as versoes.</p>
          )}
          {selectedVersions.map((version) => (
            <div key={version.id} className="flex items-center gap-3 p-4">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-bold text-slate-600">
                v{version.version}
              </span>
              <div className="min-w-0">
                <strong className="block text-sm text-slate-800">{version.status}</strong>
                <small className="block truncate font-mono text-[10px] text-slate-400">
                  {version.sha256 ? `${version.sha256.slice(0, 10)}...` : 'sem hash'} - {new Date(version.created_at).toLocaleDateString()}
                </small>
              </div>
              <span
                className={
                  'ml-auto rounded-full px-2.5 py-1 text-[9px] font-bold uppercase ' +
                  (version.status === 'published'
                    ? 'bg-emerald-50 text-emerald-700'
                    : version.status === 'draft'
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-slate-100 text-slate-500')
                }
              >
                {version.status === 'published' ? 'Ativa' : version.status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
