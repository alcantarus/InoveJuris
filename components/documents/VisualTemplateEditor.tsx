'use client'

// Editor Visual de modelos (mockup B aprovado): o texto do modelo com
// etiquetas de variável clicáveis, paleta "Inserir campo", prévia ao vivo
// "Como fica" com cliente de exemplo e checklist antes de publicar.
//
// Persistência: salvar o conteúdo do editor regenera o DOCX da versão no
// servidor (texto, formatação básica, campos, texto fixo, "perguntar ao
// gerar" e bloco condicional expandido nas etiquetas reais de
// representação). Salvar o arquivo Word enviado preserva o arquivo
// original e grava os vínculos. Texto fixo/"perguntar ao gerar" e o
// conteúdo do editor dependem do SQL opcional do editor; sem ele, o
// servidor avisa e esses itens ficam no rascunho deste navegador.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowLeftRight,
  Bold,
  Check,
  Copy,
  Heading1,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Trash2,
  TriangleAlert,
  Underline,
  Undo2,
} from 'lucide-react'
import { suggestBinding, type EditorField } from './visual-editor/field-catalog'
import {
  FIELD_NODE,
  SCENARIO_LABELS,
  buildChecklist,
  collectTags,
  countTagOccurrences,
  type Bindings,
  type ChecklistItem,
  type EditorNode,
  type ExampleScenario,
  type FieldBinding,
} from './visual-editor/editor-model'
import { chipAttrsFor, conditionalBlockNode, fieldNodeFor } from './visual-editor/docx-content'
import { RepresentationBlock, TextAlign, VariableField, type FieldAttrs } from './visual-editor/nodes'
import { FieldPalette } from './visual-editor/FieldPalette'
import { TemplatePreview } from './visual-editor/TemplatePreview'

export interface VisualEditorState {
  doc: EditorNode
  bindings: Bindings
  tags: string[]
  checklist: ChecklistItem[]
}

interface VisualTemplateEditorProps {
  initialDoc: EditorNode
  initialBindings: Bindings
  /** Etiquetas que existem no arquivo Word (análise do servidor). */
  fileTags: string[]
  analysisErrors?: string[]
  hasSavedDraft: boolean
  /** Chave do rascunho automático neste navegador. */
  draftKey: string
  onStateChange: (state: VisualEditorState) => void
}

interface StoredDraft {
  doc: EditorNode
  bindings: Bindings
  scenario: ExampleScenario
  savedAt: string
}

type PaletteMode = 'insert' | 'replace' | 'bind'

function selectedField(editor: Editor | null): { pos: number; to: number; attrs: FieldAttrs } | null {
  if (!editor) return null
  const selection = editor.state.selection as unknown as {
    node?: { type: { name: string }; attrs: FieldAttrs }
    from: number
    to: number
  }
  if (selection.node?.type.name !== FIELD_NODE) return null
  return { pos: selection.from, to: selection.to, attrs: selection.node.attrs }
}

function ToolbarButton({
  title,
  active,
  disabled,
  onClick,
  children,
}: {
  title: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active === true}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={
        'grid h-8 w-8 place-items-center rounded-lg text-sm transition disabled:opacity-35 ' +
        (active ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')
      }
    >
      {children}
    </button>
  )
}

export function VisualTemplateEditor({
  initialDoc,
  initialBindings,
  fileTags,
  analysisErrors,
  hasSavedDraft,
  draftKey,
  onStateChange,
}: VisualTemplateEditorProps) {
  const [doc, setDoc] = useState<EditorNode>(initialDoc)
  const [bindings, setBindings] = useState<Bindings>(initialBindings)
  const [scenario, setScenario] = useState<ExampleScenario>('maior')
  const [view, setView] = useState<'modelo' | 'como-fica'>('modelo')
  const [paletteMode, setPaletteMode] = useState<PaletteMode>('insert')
  const [bindTargetTag, setBindTargetTag] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [pendingRestore, setPendingRestore] = useState<StoredDraft | null>(null)
  const [, setTick] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const editorWrapRef = useRef<HTMLDivElement>(null)
  const firstRenderRef = useRef(true)

  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({ placeholder: 'Escreva o texto do modelo e insira campos pela paleta...' }),
      VariableField,
      RepresentationBlock,
      TextAlign,
    ],
    content: initialDoc as never,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class:
          'min-h-[420px] px-6 py-8 font-serif text-[15px] leading-relaxed text-slate-800 outline-none sm:px-9 sm:py-10 ' +
          '[&_h1]:mb-3 [&_h1]:text-center [&_h1]:text-xl [&_h1]:font-bold [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-bold ' +
          '[&_p]:mb-2.5 [&_ul]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:mb-2.5 [&_ol]:list-decimal [&_ol]:pl-6',
      },
    },
    onUpdate: ({ editor: current }) => setDoc(current.getJSON() as EditorNode),
    onSelectionUpdate: () => setTick((tick) => tick + 1),
    onTransaction: () => setTick((tick) => tick + 1),
  })

  const tags = useMemo(() => collectTags(doc), [doc])
  const occurrences = useMemo(() => countTagOccurrences(doc), [doc])
  const unboundTags = tags.filter((tag) => {
    const binding = bindings[tag]
    return !binding || binding.kind === 'unbound'
  })
  const checklist = useMemo(
    () => buildChecklist({ doc, bindings, fileTags, analysisErrors, hasSavedDraft }),
    [doc, bindings, fileTags, analysisErrors, hasSavedDraft]
  )
  const field = selectedField(editor)
  const selectedBinding = field ? bindings[field.attrs.tag] : undefined

  // Estado para o TemplateStudio (salvar versão / publicar com checklist).
  useEffect(() => {
    const timer = setTimeout(() => onStateChange({ doc, bindings, tags, checklist }), 250)
    return () => clearTimeout(timer)
  }, [doc, bindings, tags, checklist, onStateChange])

  // Rascunho automático neste navegador (debounce). Não é o servidor: a tela
  // diz isso, e salvar no servidor é o botão "Salvar nova versão".
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftKey)
      if (raw) {
        const stored = JSON.parse(raw) as StoredDraft
        if (stored && stored.doc && JSON.stringify(stored.doc) !== JSON.stringify(initialDoc)) {
          setPendingRestore(stored)
        }
      }
    } catch {
      // Rascunho ilegível é ignorado; o arquivo Word continua sendo a fonte.
    }
    // Só na abertura do editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey])

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false
      return
    }
    const timer = setTimeout(() => {
      const now = new Date()
      const draft: StoredDraft = { doc, bindings, scenario, savedAt: now.toISOString() }
      try {
        window.localStorage.setItem(draftKey, JSON.stringify(draft))
        setSavedAt(now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))
      } catch {
        setSavedAt(null)
      }
    }, 800)
    return () => clearTimeout(timer)
  }, [doc, bindings, scenario, draftKey])

  // Mantém o texto da etiqueta (rótulo, exemplo, estado) em dia com o vínculo
  // e com o cenário, sem entrar no histórico de desfazer.
  useEffect(() => {
    if (!editor) return
    const { state, view: editorView } = editor
    const tr = state.tr
    let changed = false
    state.doc.descendants((node, pos) => {
      if (node.type.name !== FIELD_NODE) return
      const attrs = node.attrs as FieldAttrs
      const next = chipAttrsFor(attrs.tag, bindings[attrs.tag], scenario, attrs)
      if (next.label !== attrs.label || next.example !== attrs.example || next.state !== attrs.state) {
        tr.setNodeMarkup(pos, undefined, { ...attrs, ...next, bold: attrs.bold, italic: attrs.italic, underline: attrs.underline }, node.marks)
        changed = true
      }
    })
    if (changed) {
      tr.setMeta('addToHistory', false)
      editorView.dispatch(tr)
    }
  }, [editor, bindings, scenario, doc])

  // Clique fora do editor desseleciona a etiqueta (Esc também, no nó).
  useEffect(() => {
    function onDocumentMouseDown(event: MouseEvent) {
      if (!editor || !containerRef.current) return
      if (containerRef.current.contains(event.target as globalThis.Node)) return
      const current = selectedField(editor)
      if (current) editor.commands.setTextSelection(current.to)
    }
    document.addEventListener('mousedown', onDocumentMouseDown)
    return () => document.removeEventListener('mousedown', onDocumentMouseDown)
  }, [editor])

  const bindTag = useCallback((tag: string, binding: FieldBinding) => {
    setBindings((prev) => ({ ...prev, [tag]: binding }))
  }, [])

  function insertNode(node: EditorNode) {
    if (!editor) return
    const current = selectedField(editor)
    const chain = editor.chain().focus()
    if (current) chain.setTextSelection(current.to)
    chain.insertContent(node as never).run()
  }

  function handlePickField(picked: EditorField) {
    if (!editor) return
    if (paletteMode === 'bind' && bindTargetTag) {
      bindTag(bindTargetTag, { kind: 'catalog', sourceKey: picked.sourceKey })
      setBindTargetTag(null)
      setPaletteMode('insert')
      return
    }
    if (paletteMode === 'replace' && field) {
      bindTag(picked.sourceKey, { kind: 'catalog', sourceKey: picked.sourceKey })
      editor
        .chain()
        .focus()
        .setNodeSelection(field.pos)
        .updateAttributes(FIELD_NODE, {
          ...chipAttrsFor(picked.sourceKey, { kind: 'catalog', sourceKey: picked.sourceKey }, scenario, field.attrs),
        })
        .run()
      setPaletteMode('insert')
      return
    }
    bindTag(picked.sourceKey, { kind: 'catalog', sourceKey: picked.sourceKey })
    insertNode(fieldNodeFor(picked.sourceKey, scenario))
  }

  function uniqueTag(prefix: string): string {
    let index = 1
    while (tags.includes(`${prefix}.${index}`) || bindings[`${prefix}.${index}`]) index++
    return `${prefix}.${index}`
  }

  function insertFixed() {
    const tag = uniqueTag('fixo')
    bindTag(tag, { kind: 'fixed', text: 'Texto fixo' })
    insertNode({
      type: FIELD_NODE,
      attrs: { ...chipAttrsFor(tag, { kind: 'fixed', text: 'Texto fixo' }, scenario) },
    })
  }

  function insertManual() {
    const tag = uniqueTag('manual')
    bindTag(tag, { kind: 'manual', label: 'Valor a perguntar' })
    insertNode({
      type: FIELD_NODE,
      attrs: { ...chipAttrsFor(tag, { kind: 'manual', label: 'Valor a perguntar' }, scenario) },
    })
  }

  function deleteSelectedField() {
    if (!editor || !field) return
    editor.chain().focus().deleteRange({ from: field.pos, to: field.to }).run()
    setPaletteMode('insert')
  }

  function duplicateSelectedField() {
    if (!editor || !field) return
    const node = editor.state.doc.nodeAt(field.pos)
    if (!node) return
    editor
      .chain()
      .focus()
      .setTextSelection(field.to)
      .insertContent(node.toJSON() as never)
      .run()
  }

  function toggleFormat(attr: 'bold' | 'italic' | 'underline') {
    if (!editor) return
    if (field) {
      editor
        .chain()
        .focus()
        .setNodeSelection(field.pos)
        .updateAttributes(FIELD_NODE, { [attr]: !field.attrs[attr] })
        .run()
      return
    }
    const chain = editor.chain().focus()
    if (attr === 'bold') chain.toggleBold().run()
    else if (attr === 'italic') chain.toggleItalic().run()
    else chain.toggleUnderline().run()
  }

  function formatActive(attr: 'bold' | 'italic' | 'underline'): boolean {
    if (!editor) return false
    if (field) return field.attrs[attr] === true
    return editor.isActive(attr)
  }

  function alignActive(align: string): boolean {
    if (!editor) return false
    if (align === 'left') return !editor.isActive({ textAlign: 'center' }) && !editor.isActive({ textAlign: 'right' }) && !editor.isActive({ textAlign: 'justify' })
    return editor.isActive({ textAlign: align })
  }

  // Posição da mini-toolbar flutuante sobre a etiqueta selecionada.
  let floatingStyle: React.CSSProperties | null = null
  if (editor && field && view === 'modelo' && editorWrapRef.current) {
    try {
      const coords = editor.view.coordsAtPos(field.pos)
      const wrap = editorWrapRef.current.getBoundingClientRect()
      floatingStyle = {
        left: Math.max(8, Math.min(coords.left - wrap.left, wrap.width - 230)),
        top: Math.max(8, coords.top - wrap.top - 44),
      }
    } catch {
      floatingStyle = null
    }
  }

  const suggestion = field && selectedBinding?.kind !== 'catalog' ? suggestBinding(field.attrs.tag) : null

  return (
    <div ref={containerRef} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Ciclo em linguagem de usuário */}
      <div className="grid grid-cols-1 gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3 text-[12px] leading-snug text-slate-600 sm:grid-cols-3">
        <p className="m-0"><strong className="text-slate-800">Rascunho</strong> — só você vê, pode editar à vontade.</p>
        <p className="m-0"><strong className="text-slate-800">Prévia “Como fica”</strong> — o modelo preenchido com cliente de exemplo.</p>
        <p className="m-0"><strong className="text-slate-800">Publicar</strong> — libera para gerar documentos. Editar depois cria nova versão.</p>
      </div>

      {/* Barra superior: visão, cenário, contadores, autosave */}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
        <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1" role="tablist" aria-label="Visão do modelo">
          {(
            [
              ['modelo', 'Modelo'],
              ['como-fica', 'Como fica'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={view === value}
              onClick={() => setView(value)}
              className={
                'rounded-lg px-3.5 py-1.5 text-xs font-bold transition ' +
                (view === value ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900')
              }
            >
              {label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
          Cliente de exemplo
          <select
            value={scenario}
            onChange={(event) => setScenario(event.target.value as ExampleScenario)}
            className="rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-400"
          >
            {(Object.keys(SCENARIO_LABELS) as ExampleScenario[]).map((key) => (
              <option key={key} value={key}>{SCENARIO_LABELS[key]}</option>
            ))}
          </select>
        </label>

        <span className="text-xs text-slate-500">
          {tags.length} campo(s) ·{' '}
          {unboundTags.length === 0 ? (
            <span className="font-semibold text-emerald-600">nenhuma pendência</span>
          ) : (
            <span className="font-semibold text-rose-600">{unboundTags.length} pendência(s)</span>
          )}
        </span>

        <span className="ml-auto text-[11px] text-slate-400" aria-live="polite">
          {savedAt
            ? `Rascunho salvo neste navegador às ${savedAt}`
            : 'Rascunho automático neste navegador'}
        </span>
      </div>

      {pendingRestore && (
        <div className="flex flex-wrap items-center gap-3 border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-800">
          <span>
            Há um rascunho automático deste modelo salvo neste navegador às{' '}
            {new Date(pendingRestore.savedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.
          </span>
          <button
            type="button"
            className="rounded-lg bg-amber-600 px-2.5 py-1 font-bold text-white"
            onClick={() => {
              editor?.commands.setContent(pendingRestore.doc as never)
              setBindings(pendingRestore.bindings)
              setScenario(pendingRestore.scenario)
              setDoc(pendingRestore.doc)
              setPendingRestore(null)
            }}
          >
            Restaurar rascunho
          </button>
          <button
            type="button"
            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-bold"
            onClick={() => {
              try { window.localStorage.removeItem(draftKey) } catch { /* sem rascunho */ }
              setPendingRestore(null)
            }}
          >
            Descartar
          </button>
        </div>
      )}

      {/* Toolbar de formatação */}
      {view === 'modelo' && (
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-4 py-2">
          <ToolbarButton title="Negrito (Ctrl+B)" active={formatActive('bold')} onClick={() => toggleFormat('bold')}>
            <Bold size={15} />
          </ToolbarButton>
          <ToolbarButton title="Itálico (Ctrl+I)" active={formatActive('italic')} onClick={() => toggleFormat('italic')}>
            <Italic size={15} />
          </ToolbarButton>
          <ToolbarButton title="Sublinhado (Ctrl+U)" active={formatActive('underline')} onClick={() => toggleFormat('underline')}>
            <Underline size={15} />
          </ToolbarButton>
          <span className="mx-1 h-6 w-px bg-slate-200" />
          <ToolbarButton title="Alinhar à esquerda" active={alignActive('left')} onClick={() => editor?.chain().focus().setTextAlign('left').run()}>
            <AlignLeft size={15} />
          </ToolbarButton>
          <ToolbarButton title="Centralizar" active={alignActive('center')} onClick={() => editor?.chain().focus().setTextAlign('center').run()}>
            <AlignCenter size={15} />
          </ToolbarButton>
          <ToolbarButton title="Alinhar à direita" active={alignActive('right')} onClick={() => editor?.chain().focus().setTextAlign('right').run()}>
            <AlignRight size={15} />
          </ToolbarButton>
          <ToolbarButton title="Justificar" active={alignActive('justify')} onClick={() => editor?.chain().focus().setTextAlign('justify').run()}>
            <AlignJustify size={15} />
          </ToolbarButton>
          <span className="mx-1 h-6 w-px bg-slate-200" />
          <ToolbarButton title="Título" active={editor?.isActive('heading', { level: 1 })} onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}>
            <Heading1 size={16} />
          </ToolbarButton>
          <ToolbarButton title="Subtítulo" active={editor?.isActive('heading', { level: 2 })} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}>
            <Heading2 size={16} />
          </ToolbarButton>
          <ToolbarButton title="Lista com marcadores" active={editor?.isActive('bulletList')} onClick={() => editor?.chain().focus().toggleBulletList().run()}>
            <List size={15} />
          </ToolbarButton>
          <ToolbarButton title="Lista numerada" active={editor?.isActive('orderedList')} onClick={() => editor?.chain().focus().toggleOrderedList().run()}>
            <ListOrdered size={15} />
          </ToolbarButton>
          <span className="mx-1 h-6 w-px bg-slate-200" />
          <ToolbarButton title="Desfazer (Ctrl+Z)" disabled={!editor?.can().undo()} onClick={() => editor?.chain().focus().undo().run()}>
            <Undo2 size={15} />
          </ToolbarButton>
          <ToolbarButton title="Refazer (Ctrl+Shift+Z)" disabled={!editor?.can().redo()} onClick={() => editor?.chain().focus().redo().run()}>
            <Redo2 size={15} />
          </ToolbarButton>
          <span className="ml-auto hidden text-[11px] text-slate-400 lg:block">
            Clique numa etiqueta para selecionar · Delete exclui · Esc desseleciona
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Documento / prévia */}
        <div className="min-w-0 bg-slate-50/70 p-4 sm:p-5">
          {view === 'modelo' ? (
            <div ref={editorWrapRef} className="relative mx-auto w-full max-w-2xl">
              {floatingStyle && field && (
                <div
                  className="absolute z-20 flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
                  style={floatingStyle}
                >
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={deleteSelectedField} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50">
                    <Trash2 size={13} /> Excluir
                  </button>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setPaletteMode('replace')} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100">
                    <ArrowLeftRight size={13} /> Trocar campo
                  </button>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={duplicateSelectedField} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100">
                    <Copy size={13} /> Duplicar
                  </button>
                </div>
              )}
              <div className="rounded-md border border-slate-200 bg-white shadow-[0_18px_40px_-24px_rgba(15,23,42,.35)]">
                <EditorContent editor={editor} />
              </div>
            </div>
          ) : (
            <TemplatePreview doc={doc} bindings={bindings} scenario={scenario} />
          )}

          {/* Etiqueta selecionada / pendências */}
          {field && (
            <div className="mx-auto mt-4 w-full max-w-2xl rounded-xl border border-blue-200 bg-blue-50/70 p-4">
              <p className="m-0 text-[10px] font-bold uppercase tracking-[0.12em] text-blue-500">Campo selecionado</p>
              <p className="m-0 mt-1 text-sm font-bold text-slate-800">
                {field.attrs.label}{' '}
                <code className="font-mono text-[11px] font-normal text-slate-500">[[{field.attrs.tag}]]</code>
                {occurrences[field.attrs.tag] > 1 && (
                  <span className="text-xs font-normal text-slate-500"> · aparece {occurrences[field.attrs.tag]}x no modelo</span>
                )}
              </p>

              {selectedBinding?.kind === 'catalog' && (
                <p className="m-0 mt-1 text-xs text-slate-600">
                  No documento fica: <strong>{field.attrs.example || '—'}</strong> (exemplo do cenário escolhido)
                </p>
              )}

              {(!selectedBinding || selectedBinding.kind === 'unbound') && (
                <div className="mt-2 space-y-2">
                  <p className="m-0 flex items-center gap-1.5 text-xs font-semibold text-rose-700">
                    <TriangleAlert size={14} /> Esta etiqueta ainda não está vinculada a um campo do cadastro e sairia em branco.
                  </p>
                  {suggestion && (
                    <button
                      type="button"
                      onClick={() => bindTag(field.attrs.tag, { kind: 'catalog', sourceKey: suggestion.field.sourceKey })}
                      className="flex w-full items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-left text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      <Check size={14} />
                      Vincular a “{suggestion.field.label}” ({suggestion.field.category}) — fica: {suggestion.field.example}
                    </button>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => { setBindTargetTag(field.attrs.tag); setPaletteMode('bind') }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700"
                    >
                      Buscar outro campo na paleta
                    </button>
                    <button
                      type="button"
                      onClick={() => bindTag(field.attrs.tag, { kind: 'fixed', text: 'Texto fixo' })}
                      className="rounded-lg border border-violet-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-violet-700"
                    >
                      É texto fixo
                    </button>
                    <button
                      type="button"
                      onClick={() => bindTag(field.attrs.tag, { kind: 'manual', label: field.attrs.tag })}
                      className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-amber-700"
                    >
                      Perguntar na hora de gerar
                    </button>
                  </div>
                </div>
              )}

              {selectedBinding?.kind === 'fixed' && (
                <label className="mt-2 block text-xs font-semibold text-slate-600">
                  Texto que sempre aparece
                  <input
                    value={selectedBinding.text}
                    onChange={(event) => bindTag(field.attrs.tag, { kind: 'fixed', text: event.target.value })}
                    className="mt-1 w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm outline-none focus:border-violet-400"
                  />
                  <span className="mt-1 block font-normal text-slate-400">
                    Grava ao salvar a versão (depende do SQL do editor; se não gravar, a tela avisa).
                  </span>
                </label>
              )}

              {selectedBinding?.kind === 'manual' && (
                <label className="mt-2 block text-xs font-semibold text-slate-600">
                  Pergunta feita na hora de gerar
                  <input
                    value={selectedBinding.label}
                    onChange={(event) => bindTag(field.attrs.tag, { kind: 'manual', label: event.target.value })}
                    className="mt-1 w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm outline-none focus:border-amber-400"
                  />
                  <span className="mt-1 block font-normal text-slate-400">
                    Grava ao salvar a versão (depende do SQL do editor; se não gravar, a tela avisa).
                  </span>
                </label>
              )}
            </div>
          )}

          {unboundTags.length > 0 && (
            <div className="mx-auto mt-4 w-full max-w-2xl rounded-xl border border-rose-200 bg-rose-50/70 p-4">
              <p className="m-0 text-xs font-bold text-rose-800">
                {unboundTags.length} etiqueta(s) sem vínculo — clique numa etiqueta no texto ou use a sugestão:
              </p>
              <ul className="m-0 mt-2 space-y-1.5 p-0">
                {unboundTags.map((tag) => {
                  const tagSuggestion = suggestBinding(tag)
                  return (
                    <li key={tag} className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                      <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rose-700">[[{tag}]]</code>
                      {tagSuggestion ? (
                        <button
                          type="button"
                          onClick={() => bindTag(tag, { kind: 'catalog', sourceKey: tagSuggestion.field.sourceKey })}
                          className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 font-bold text-emerald-800 hover:bg-emerald-100"
                        >
                          Vincular a {tagSuggestion.field.label}
                        </button>
                      ) : (
                        <span className="text-slate-500">sem sugestão automática</span>
                      )}
                      <button
                        type="button"
                        onClick={() => { setBindTargetTag(tag); setPaletteMode('bind') }}
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold text-slate-700"
                      >
                        Buscar na paleta
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Paleta + checklist */}
        <aside className="flex max-h-[860px] min-h-0 flex-col border-t border-slate-100 p-4 xl:border-l xl:border-t-0">
          <h3 className="m-0 text-sm font-bold text-slate-900">Inserir campo</h3>
          <div className="mt-2 flex min-h-0 flex-1 flex-col">
            <FieldPalette
              scenario={scenario}
              mode={paletteMode}
              onPick={handlePickField}
              onInsertFixed={insertFixed}
              onInsertManual={insertManual}
              onInsertConditional={() => insertNode(conditionalBlockNode())}
            />
          </div>

          <div className="mt-4 shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="m-0 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
              Antes de publicar
            </p>
            <ul className="m-0 mt-2 space-y-1.5 p-0">
              {checklist.map((item, index) => (
                <li key={index} className="flex gap-2 text-[12px] leading-snug">
                  {item.ok ? (
                    <Check size={14} className="mt-0.5 shrink-0 text-emerald-600" />
                  ) : (
                    <TriangleAlert
                      size={14}
                      className={'mt-0.5 shrink-0 ' + (item.severity === 'block' ? 'text-rose-600' : 'text-amber-500')}
                    />
                  )}
                  <span className={item.ok ? 'text-slate-600' : 'font-semibold text-slate-800'}>
                    {item.label}
                    {item.detail && <span className="block font-normal text-slate-500">{item.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <p className="m-0 mt-3 border-t border-slate-200 pt-2 text-[10.5px] leading-snug text-slate-400">
              O documento final é gerado do arquivo Word. Salvar a nova versão grava no servidor os vínculos das
              etiquetas que estão no arquivo; texto e formatação editados aqui ficam no rascunho deste navegador
              até existir rota para salvar o conteúdo do editor.
            </p>
          </div>
        </aside>
      </div>
    </div>
  )
}
