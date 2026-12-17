'use client'

// Estúdio de modelos: caminho principal é o Editor Visual (mockup B).
// Fluxo: escolher/criar o modelo -> abrir versão existente, enviar o Word
// ou começar de modelo-semente/em branco -> editar/vincular no editor ->
// salvar nova versão (rascunho) -> revisar/publicar.
//
// Dois jeitos de salvar, explícitos na tela:
// 1. "Salvar conteúdo do editor": o servidor regenera o DOCX do conteúdo
//    (texto, formatação básica, campos, texto fixo, "perguntar ao gerar",
//    bloco condicional) e guarda no Acervo. Formatação rica do Word
//    original (estilos/tabelas/timbrado) NÃO é preservada nesse caminho.
// 2. "Salvar arquivo Word enviado": preserva o arquivo original; grava os
//    vínculos do editor. Campos inseridos só no editor não entram.
// Texto fixo/"perguntar ao gerar" e o conteúdo do editor dependem do SQL
// opcional (docs/SQL-DOCUMENTOS-EDITOR-20261216.md); sem ele o servidor
// avisa no retorno e a tela mostra o aviso — nunca finge que gravou.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Archive, Check, Copy, FileText, History, Loader2, PenLine, Plus, Sprout, Trash2, Upload, X } from 'lucide-react'
import {
  analyzeTemplateFile,
  createDocumentTemplate,
  downloadSeedTemplate,
  downloadTemplateVersionFile,
  getTemplateVersion,
  listDocumentTemplates,
  publishTemplateVersion,
  removeDocumentTemplate,
  saveTemplateVersionFromEditor,
  submitTemplateVersionForReview,
  uploadTemplateVersion,
  type AnalyzeResult,
  type DocumentTemplateSummary,
  type DocumentVersionSummary,
  type SaveVersionResult,
} from '@/lib/documents/api-client'
import { BTN_PRIMARY, BTN_OUTLINE, BTN_DANGER, BTN_DANGER_SOFT } from '@/lib/button-styles'
import { useCan } from '@/lib/use-permission'
import { VisualTemplateEditor, type VisualEditorState } from './VisualTemplateEditor'
import { blankTemplateDoc, extractTemplateFromDocx } from './visual-editor/docx-content'
import {
  bindingsFromServer,
  blockingItems,
  initialBindings,
  persistableBindings,
  type Bindings,
  type EditorNode,
} from './visual-editor/editor-model'

const LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const INPUT =
  'min-h-[44px] md:min-h-0 w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-base text-slate-800 sm:text-sm outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'

const STATUS_LABEL: Record<DocumentVersionSummary['status'], string> = {
  draft: 'Rascunho',
  review: 'Em revisão',
  published: 'Publicada',
  retired: 'Retirada',
  legacy: 'Antiga',
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Falha ao processar.'
}

interface OpenTemplate {
  doc: EditorNode
  bindings: Bindings
  session: number
}

export function TemplateStudio() {
  const [templates, setTemplates] = useState<DocumentTemplateSummary[]>([])
  const [versions, setVersions] = useState<DocumentVersionSummary[]>([])
  const [templateId, setTemplateId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [analysis, setAnalysis] = useState<AnalyzeResult | null>(null)
  const [open, setOpen] = useState<OpenTemplate | null>(null)
  const [editorState, setEditorState] = useState<VisualEditorState | null>(null)
  const [savedSignature, setSavedSignature] = useState<string | null>(null)
  const [busy, setBusy] = useState<
    '' | 'analyzing' | 'saving' | 'publishing' | 'reviewing' | 'seed' | 'opening' | 'creating' | 'duplicating' | 'removing'
  >('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [templateFilter, setTemplateFilter] = useState('')
  const [versionFilter, setVersionFilter] = useState<'all' | 'published' | 'draft' | 'retired'>('all')
  const [seedPreset, setSeedPreset] = useState('contrato-honorarios')
  const [newName, setNewName] = useState('')
  const [newCategory, setNewCategory] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const canDeleteTemplate = useCan('doc_templates.delete')
  const canCreateTemplate = useCan('doc_templates.create')
  const canUpdateTemplate = useCan('doc_templates.update')

  const refresh = useCallback(async () => {
    try {
      const data = await listDocumentTemplates()
      setTemplates(data.templates)
      setVersions(data.versions)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const fileTags = useMemo(() => analysis?.tags ?? [], [analysis])
  const analysisErrors = useMemo(
    () => (analysis?.issues ?? []).filter((issue) => issue.level === 'error').map((issue) => issue.message),
    [analysis]
  )

  // Assinatura do estado do editor; serve para saber se o rascunho salvo
  // corresponde exatamente ao que está na tela antes de publicar.
  const currentSignature = useMemo(() => {
    if (!editorState) return null
    return JSON.stringify({ doc: editorState.doc, bindings: editorState.bindings })
  }, [editorState])
  const hasSavedDraft = savedSignature !== null && savedSignature === currentSignature

  const handleEditorState = useCallback((state: VisualEditorState) => {
    setEditorState(state)
  }, [])

  function openInEditor(doc: EditorNode, bindings: Bindings) {
    setSavedSignature(null)
    setEditorState(null)
    setOpen((prev) => ({ doc, bindings, session: (prev?.session ?? 0) + 1 }))
  }

  async function openFile(selected: File) {
    setBusy('analyzing')
    setError('')
    setMessage('')
    try {
      const [result, extracted] = await Promise.all([
        analyzeTemplateFile(selected),
        extractTemplateFromDocx(selected),
      ])
      setFile(selected)
      setAnalysis(result)
      openInEditor(extracted.doc, extracted.bindings)
      setMessage(
        `${result.tags.length} etiqueta(s) detectada(s) no arquivo. Vincule cada uma a um campo do cadastro no editor abaixo.`
      )
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  async function handleSeed() {
    setBusy('seed')
    setError('')
    setMessage('')
    try {
      const { blob, fileName } = await downloadSeedTemplate(seedPreset, [])
      const seedFile = new File([blob], fileName, {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
      await openFile(seedFile)
    } catch (err) {
      setError(errorMessage(err))
      setBusy('')
    }
  }

  function handleBlank() {
    setFile(null)
    setAnalysis(null)
    setError('')
    setMessage(
      'Editor em branco: monte o texto e os campos e salve o conteúdo do editor como nova versão — não precisa de arquivo Word.'
    )
    openInEditor(blankTemplateDoc(), initialBindings(['clients.name']))
  }

  /** Abre a versão mais recente (rascunho ou publicada) sem reenviar o Word. */
  async function handleOpenCurrentVersion() {
    if (!templateId) {
      setError('Selecione o modelo antes de abrir a versão atual.')
      return
    }
    const candidates = versions
      .filter((version) => version.template_id === templateId && version.status !== 'retired')
      .sort((a, b) => b.version - a.version)
    const target = candidates.find((version) => version.status === 'draft') ?? candidates[0]
    if (!target) {
      setError('Este modelo ainda não tem versão salva. Envie um Word, comece de um modelo-semente ou do editor em branco.')
      return
    }
    setBusy('opening')
    setError('')
    setMessage('')
    try {
      const detail = await getTemplateVersion(templateId, target.id)
      const serverBindings = bindingsFromServer(detail.bindings)
      setFile(null)
      if (detail.editorContent) {
        setAnalysis(null)
        openInEditor(detail.editorContent as EditorNode, serverBindings)
        setMessage(
          `Versão ${detail.version.version} (${STATUS_LABEL[detail.version.status]}) aberta do conteúdo salvo no servidor. Editar e salvar cria uma nova versão rascunho.`
        )
      } else {
        const blob = await downloadTemplateVersionFile(templateId, target.id)
        const extracted = await extractTemplateFromDocx(blob)
        setAnalysis({
          success: true,
          tags: detail.tags,
          issues: [],
          stats: { bytes: blob.size, entries: 0, uncompressedBytes: blob.size },
        })
        openInEditor(extracted.doc, { ...extracted.bindings, ...serverBindings })
        setMessage(
          `Versão ${detail.version.version} (${STATUS_LABEL[detail.version.status]}) aberta relendo o arquivo Word salvo no Acervo, com os vínculos já gravados. Editar e salvar cria uma nova versão rascunho.`
        )
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const selectedTemplate = templates.find((template) => template.id === templateId) ?? null
  const selectedTemplateVersions = versions.filter((version) => version.template_id === templateId)
  const selectedArchived =
    selectedTemplateVersions.length > 0 &&
    selectedTemplateVersions.every((version) => version.status === 'retired')
  const selectedEverPublished = selectedTemplateVersions.some(
    (version) => version.status === 'published' || version.status === 'retired'
  )

  async function handleRemoveTemplate() {
    if (!selectedTemplate) return
    setBusy('removing')
    setError('')
    setMessage('')
    try {
      const result = await removeDocumentTemplate(selectedTemplate.id)
      setConfirmRemove(false)
      if (result.action === 'deleted') {
        setTemplateId('')
        setOpen(null)
        setEditorState(null)
      }
      setMessage(result.message)
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  /** Duplica o modelo selecionado (versão mais recente) para criar variação. */
  async function handleDuplicateTemplate() {
    const source = templates.find((template) => template.id === templateId)
    if (!source) {
      setError('Selecione o modelo que você quer duplicar.')
      return
    }
    const candidates = versions
      .filter((version) => version.template_id === templateId && version.status !== 'retired')
      .sort((a, b) => b.version - a.version)
    const target = candidates.find((version) => version.status === 'published') ?? candidates[0]
    if (!target) {
      setError('Este modelo ainda não tem versão salva para duplicar.')
      return
    }
    setBusy('duplicating')
    setError('')
    setMessage('')
    try {
      const detail = await getTemplateVersion(templateId, target.id)
      const serverBindings = bindingsFromServer(detail.bindings)
      let doc: EditorNode
      let bindings: Bindings
      if (detail.editorContent) {
        doc = detail.editorContent as EditorNode
        bindings = serverBindings
      } else {
        const blob = await downloadTemplateVersionFile(templateId, target.id)
        const extracted = await extractTemplateFromDocx(blob)
        doc = extracted.doc
        bindings = { ...extracted.bindings, ...serverBindings }
      }
      const result = await createDocumentTemplate({
        name: `Cópia de ${source.name}`.slice(0, 200),
        category: source.category,
        editorContent: doc,
        bindings: persistableBindings(bindings, detail.tags, doc),
      })
      setTemplateId(result.template.id)
      setFile(null)
      setAnalysis(null)
      openInEditor(doc, bindings)
      setMessage(
        `Modelo "${result.template.name}" criado a partir de "${source.name}" (versão ${target.version}), ` +
          'já aberto no editor como rascunho. Renomeie e ajuste a variação; o modelo original não foi alterado.'
      )
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  function currentBindings() {
    return persistableBindings(
      editorState?.bindings ?? open?.bindings ?? {},
      fileTags,
      editorState?.doc ?? open?.doc
    )
  }

  function reportSaved(result: SaveVersionResult, how: string) {
    setSavedSignature(currentSignature)
    const warnings = result.warnings?.length ? ` Atenção: ${result.warnings.join(' ')}` : ''
    setMessage(
      `Versão ${result.version.version} salva como rascunho (só você vê), ${how}. Confira a prévia “Como fica” e publique quando estiver pronto.${warnings}`
    )
  }

  async function handleSaveEditorContent() {
    if (!templateId) {
      setError('Selecione o modelo (ou crie um novo abaixo) antes de salvar.')
      return
    }
    if (!editorState) {
      setError('Abra o editor (arquivo, modelo-semente, versão atual ou em branco) antes de salvar.')
      return
    }
    setBusy('saving')
    setError('')
    setMessage('')
    try {
      const result = await saveTemplateVersionFromEditor(templateId, {
        editorContent: editorState.doc,
        bindings: currentBindings(),
      })
      reportSaved(result, 'com o conteúdo do editor')
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  async function handleSaveWordFile() {
    if (!templateId) {
      setError('Selecione o modelo antes de salvar a nova versão.')
      return
    }
    if (!file) {
      setError('Envie um arquivo Word para salvar preservando o arquivo original, ou salve o conteúdo do editor.')
      return
    }
    setBusy('saving')
    setError('')
    setMessage('')
    try {
      const result = await uploadTemplateVersion(templateId, {
        file,
        bindings: currentBindings(),
        editorContent: editorState?.doc,
      })
      reportSaved(result, 'preservando o arquivo Word enviado')
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  async function handleCreateTemplate() {
    if (!newName.trim()) {
      setError('Informe o nome do novo modelo.')
      return
    }
    setBusy('creating')
    setError('')
    setMessage('')
    try {
      const result = await createDocumentTemplate({
        name: newName.trim(),
        category: newCategory.trim() || null,
        ...(editorState
          ? { editorContent: editorState.doc, bindings: currentBindings() }
          : {}),
      })
      setTemplateId(result.template.id)
      setNewName('')
      setNewCategory('')
      if (result.version) {
        reportSaved(result, 'já com a primeira versão rascunho do conteúdo do editor')
      } else {
        setMessage(
          `Modelo "${result.template.name}" criado. Abra o editor (Word, modelo-semente ou em branco) e salve a primeira versão.`
        )
      }
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  function latestDraft(): DocumentVersionSummary | undefined {
    return versions
      .filter((version) => version.template_id === templateId && (version.status === 'draft' || version.status === 'review'))
      .sort((a, b) => b.version - a.version)[0]
  }

  async function handlePublish() {
    if (!templateId) {
      setError('Selecione o modelo.')
      return
    }
    const draft = latestDraft()
    if (!draft) {
      setError('Nenhum rascunho salvo para publicar. Salve a nova versão antes.')
      return
    }
    if (editorState) {
      const blocking = blockingItems(editorState.checklist).filter(
        (item) => !item.label.startsWith('Salve a nova versão')
      )
      if (blocking.length > 0) {
        setError(`Antes de publicar: ${blocking.map((item) => item.label).join(' · ')}`)
        return
      }
      if (!hasSavedDraft) {
        setError('Há alterações no editor ainda não salvas. Salve a nova versão antes de publicar, para publicar exatamente o que você conferiu.')
        return
      }
    }
    setBusy('publishing')
    setError('')
    setMessage('')
    try {
      await publishTemplateVersion(templateId, draft.id)
      setMessage(`Versão ${draft.version} publicada: já pode ser usada para gerar documentos. Editar cria nova versão, sem mexer nesta.`)
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  async function handleReview() {
    if (!templateId) {
      setError('Selecione o modelo.')
      return
    }
    const draft = versions
      .filter((version) => version.template_id === templateId && version.status === 'draft')
      .sort((a, b) => b.version - a.version)[0]
    if (!draft) {
      setError('Nenhum rascunho salvo para enviar à revisão. Salve a nova versão antes.')
      return
    }
    setBusy('reviewing')
    setError('')
    setMessage('')
    try {
      await submitTemplateVersionForReview(templateId, draft.id)
      setMessage(`Versão ${draft.version} enviada para revisão.`)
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
  const draftKey = `inovejuris-editor-draft:${templateId || 'sem-modelo'}:${file?.name ?? 'editor'}:${file?.size ?? 0}`

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-6">
          <div className="mb-3.5 sm:mb-5 flex items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-sm">
              <PenLine size={18} />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Modelos</p>
              <h2 className="text-lg font-bold text-slate-900">Criar ou editar modelo</h2>
              <p className="m-0 text-xs text-slate-500">
                Abra a versão atual, envie o Word ou comece do zero; vincule as etiquetas no editor visual, confira a prévia e publique.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className={LABEL}>Modelo</label>
              <input
                className={INPUT + ' mb-2 py-2 sm:text-xs'}
                placeholder="Filtrar modelos..."
                value={templateFilter}
                onChange={(event) => setTemplateFilter(event.target.value)}
              />
              <div className="flex flex-col gap-2 lg:flex-row">
                <select className={INPUT + ' min-w-0 lg:flex-1'} value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
                  <option value="">Selecione o modelo...</option>
                  {filteredTemplates.map((template) => (
                    <option key={template.id} value={template.id}>{template.name}{versions.some((v) => v.template_id === template.id) && versions.filter((v) => v.template_id === template.id).every((v) => v.status === 'retired') ? ' (arquivado)' : ''}</option>
                  ))}
                </select>
                <button type="button" className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`} disabled={!!busy || !templateId} onClick={handleOpenCurrentVersion}>
                  {busy === 'opening' ? <Loader2 size={15} className="animate-spin" /> : <PenLine size={15} />}
                  Abrir versão atual no editor
                </button>
                {canCreateTemplate && (
                <button type="button" className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`} disabled={!!busy || !templateId} onClick={handleDuplicateTemplate} title="Cria um modelo novo a partir deste, para fazer uma variação sem começar do zero">
                  {busy === 'duplicating' ? <Loader2 size={15} className="animate-spin" /> : <Copy size={15} />}
                  Duplicar modelo
                </button>
                )}
                {canDeleteTemplate && (
                  <button
                    type="button"
                    className={`${BTN_DANGER_SOFT} min-h-[44px] md:min-h-0`}
                    disabled={!!busy || !templateId || selectedArchived}
                    onClick={() => setConfirmRemove(true)}
                    title={
                      selectedArchived
                        ? 'Este modelo já está arquivado'
                        : selectedEverPublished
                          ? 'Arquiva o modelo: ele não gera mais documentos e o histórico é preservado'
                          : 'Apaga este rascunho nunca publicado'
                    }
                  >
                    {busy === 'removing' ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : selectedEverPublished ? (
                      <Archive size={15} />
                    ) : (
                      <Trash2 size={15} />
                    )}
                    {selectedArchived
                      ? 'Modelo arquivado'
                      : selectedEverPublished
                        ? 'Arquivar modelo'
                        : 'Apagar modelo'}
                  </button>
                )}
              </div>
              <p className="m-0 mt-1 text-[11px] text-slate-400">
                Editar um modelo publicado não altera a versão em uso: salvar cria uma nova versão em rascunho.
              </p>
            </div>

            {!canCreateTemplate && (
              <p className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                Você pode ver os modelos, mas não tem permissão para criar ou salvar novas versões.
              </p>
            )}
            {canCreateTemplate && (
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
              <label className={LABEL}>Modelo novo</label>
              <div className="flex flex-col gap-2 lg:flex-row">
                <input
                  className={INPUT + ' min-w-0 lg:flex-1'}
                  placeholder="Nome do modelo (ex.: Procuração previdenciária)"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                />
                <input
                  className={INPUT + ' min-w-0 lg:flex-1'}
                  placeholder="Categoria (opcional)"
                  value={newCategory}
                  onChange={(event) => setNewCategory(event.target.value)}
                />
                <button type="button" className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`} disabled={!!busy} onClick={handleCreateTemplate}>
                  {busy === 'creating' ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                  Criar modelo
                </button>
              </div>
              <p className="m-0 mt-2 text-[11px] leading-snug text-slate-500">
                Se o editor já estiver aberto, o modelo novo nasce com a primeira versão rascunho do conteúdo dele.
              </p>
            </div>
            )}

            {canCreateTemplate && (
            <div>
              <label className={LABEL}>Arquivo Word do modelo (.docx)</label>
              <input
                type="file"
                accept=".docx"
                onChange={(event) => {
                  const selected = event.target.files?.[0]
                  if (selected) void openFile(selected)
                }}
                className="w-full rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-3 text-sm text-slate-600 sm:text-xs file:mr-3 file:min-h-[44px] file:rounded-lg file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 md:file:min-h-0 file:text-xs file:font-bold file:text-white"
              />
              {file && <p className="m-0 mt-1 break-all text-[11px] text-slate-500">Arquivo aberto no editor: {file.name}</p>}
              {busy === 'analyzing' && (
                <p className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 size={13} className="animate-spin" /> Analisando no servidor e abrindo no editor...
                </p>
              )}
            </div>

            )}
            {analysis && analysis.issues.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                {analysis.issues.map((issue, index) => (
                  <li key={index}>{issue.level === 'error' ? 'Problema: ' : 'Aviso: '}{issue.message}</li>
                ))}
              </ul>
            )}

            {canCreateTemplate && (
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
              <label className={LABEL}>Não tem o arquivo ainda?</label>
              <div className="flex flex-col gap-2 lg:flex-row">
                <select className={INPUT + ' min-w-0 lg:flex-1'} value={seedPreset} onChange={(event) => setSeedPreset(event.target.value)}>
                  <option value="contrato-honorarios">Contrato de honorários</option>
                  <option value="procuracao-ad-judicia">Procuração ad judicia</option>
                </select>
                <button type="button" className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`} disabled={!!busy} onClick={handleSeed}>
                  {busy === 'seed' || busy === 'analyzing' ? <Loader2 size={15} className="animate-spin" /> : <Sprout size={15} />}
                  Começar de modelo-semente
                </button>
                <button type="button" className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`} disabled={!!busy} onClick={handleBlank}>
                  <PenLine size={15} /> Editor em branco
                </button>
              </div>
              <p className="m-0 mt-2 text-[11px] leading-snug text-slate-500">
                O modelo-semente já vem com as etiquetas principais. No editor em branco você monta o texto e salva
                direto o conteúdo do editor, sem precisar de arquivo Word.
              </p>
            </div>
            )}

            <div className="flex flex-wrap gap-2 max-sm:[&>button]:flex-1">
              {canCreateTemplate && (
              <button type="button" className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`} disabled={!!busy || !open} onClick={handleSaveEditorContent}>
                {busy === 'saving' ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                Salvar conteúdo do editor (rascunho)
              </button>
              )}
              {canCreateTemplate && file && (
                <button type="button" className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`} disabled={!!busy} onClick={handleSaveWordFile}>
                  <Upload size={15} /> Salvar arquivo Word enviado
                </button>
              )}
              {canUpdateTemplate && (
              <button type="button" className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`} disabled={!!busy} onClick={handleReview}>
                {busy === 'reviewing' ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                Enviar para revisão
              </button>
              )}
              {canUpdateTemplate && (
              <button type="button" className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`} disabled={!!busy} onClick={handlePublish}>
                {busy === 'publishing' ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />}
                Publicar
              </button>
              )}
            </div>
            <p className="m-0 text-[11px] leading-snug text-slate-400">
              “Salvar conteúdo do editor” grava texto, campos, texto fixo, “perguntar ao gerar” e o bloco de menor,
              com formatação simplificada. “Salvar arquivo Word enviado” preserva a formatação original do Word e
              grava os vínculos (campos inseridos só no editor não entram).
            </p>

            {message && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{message}</p>}
            {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center gap-3 border-b border-slate-100 p-3.5 sm:p-5">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[#e3eeff] text-[#2563eb]">
              <History size={18} />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Histórico</p>
              <h2 className="text-lg font-bold text-slate-900">Versões do modelo</h2>
              <p className="m-0 text-xs text-slate-500">Só a versão publicada gera documentos.</p>
            </div>
          </div>

          <div className="ij-tabbar flex max-w-full flex-nowrap gap-2 overflow-x-auto border-b border-slate-100 px-3.5 py-2.5 sm:flex-wrap sm:overflow-visible sm:px-4 sm:py-3">
            {(
              [
                ['all', 'Todas'],
                ['published', 'Publicadas'],
                ['draft', 'Rascunhos'],
                ['retired', 'Retiradas'],
              ] as const
            ).map(([status, label]) => (
              <button
                key={status}
                type="button"
                onClick={() => setVersionFilter(status)}
                className={
                  'inline-flex min-h-11 items-center rounded-full px-3 py-1.5 text-[11px] font-bold uppercase transition md:min-h-0 md:px-2.5 md:py-1 md:text-[10px] ' +
                  (versionFilter === status ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500 hover:text-slate-700')
                }
              >
                {label}
              </button>
            ))}
          </div>

          <div className="divide-y divide-slate-100">
            {selectedVersions.length === 0 && (
              <p className="p-3.5 sm:p-5 text-sm text-slate-500">Selecione um modelo para ver as versões.</p>
            )}
            {selectedVersions.map((version) => (
              <div key={version.id} className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-bold text-slate-600">
                  v{version.version}
                </span>
                <div className="min-w-0 flex-1">
                  <strong className="block break-words text-sm text-slate-800">{STATUS_LABEL[version.status]}</strong>
                  <small className="block truncate font-mono text-[10px] text-slate-400">
                    {version.sha256 ? `${version.sha256.slice(0, 10)}...` : 'sem hash'} ·{' '}
                    {new Date(version.created_at).toLocaleDateString('pt-BR')}
                  </small>
                </div>
                <span
                  className={
                    'ml-auto shrink-0 rounded-full px-2.5 py-1 text-[9px] font-bold uppercase ' +
                    (version.status === 'published'
                      ? 'bg-emerald-50 text-emerald-700'
                      : version.status === 'draft'
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-slate-100 text-slate-500')
                  }
                >
                  {version.status === 'published' ? 'Em uso' : STATUS_LABEL[version.status]}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {confirmRemove && selectedTemplate && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" role="dialog" aria-modal="true">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-[#e3e8f2] bg-white p-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl sm:p-6">
            <div className="mb-3 flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-rose-50 text-rose-600">
                {selectedEverPublished ? <Archive size={18} /> : <Trash2 size={18} />}
              </div>
              <div>
                <h3 className="break-words text-base font-bold text-slate-900">
                  {selectedEverPublished ? 'Arquivar' : 'Apagar'} o modelo “{selectedTemplate.name}”?
                </h3>
                <p className="m-0 mt-1 text-sm leading-snug text-slate-500">
                  {selectedEverPublished
                    ? 'Ele sai da geração de documentos, mas nada é apagado: versões, documentos já gerados e arquivos do Acervo continuam guardados para o histórico.'
                    : 'Este modelo é rascunho, nunca foi publicado e não gerou documento. Apagar remove o modelo e suas versões de rascunho de forma definitiva.'}
                </p>
              </div>
            </div>
            <div className="mt-4 sm:mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0 flex-1 sm:flex-none'} disabled={!!busy} onClick={() => setConfirmRemove(false)}>
                <X size={15} /> Cancelar
              </button>
              <button type="button" className={BTN_DANGER + ' min-h-[44px] md:min-h-0 flex-1 sm:flex-none'} disabled={!!busy} onClick={handleRemoveTemplate}>
                {busy === 'removing' ? <Loader2 size={15} className="animate-spin" /> : selectedEverPublished ? <Archive size={15} /> : <Trash2 size={15} />}
                {selectedEverPublished ? 'Arquivar modelo' : 'Apagar definitivamente'}
              </button>
            </div>
          </div>
        </div>
      )}

      {open && (
        <VisualTemplateEditor
          key={`${open.session}-${draftKey}`}
          initialDoc={open.doc}
          initialBindings={open.bindings}
          fileTags={fileTags}
          analysisErrors={analysisErrors}
          hasSavedDraft={hasSavedDraft}
          draftKey={draftKey}
          onStateChange={handleEditorState}
        />
      )}
    </div>
  )
}
