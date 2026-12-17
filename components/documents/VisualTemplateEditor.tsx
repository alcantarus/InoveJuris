'use client'

// Editor Visual de modelos (mockup B aprovado): o texto do modelo com
// etiquetas de variável clicáveis, paleta "Inserir campo", prévia ao vivo
// "Como fica" com cliente de exemplo e checklist antes de publicar.
//
// Persistência: salvar o conteúdo do editor regenera o DOCX da versão no
// servidor (texto, fonte/tamanho/espaçamento/estilos, página A4 com
// margens/cabeçalho/rodapé/número, tabela, bloco de assinatura, quebra de
// página, campos, texto fixo, "perguntar ao gerar" e bloco condicional
// expandido nas etiquetas reais de representação). Salvar o arquivo Word
// enviado preserva o arquivo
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
  FilePlus2,
  Heading1,
  Heading2,
  IndentIncrease,
  Italic,
  Keyboard,
  List,
  ListOrdered,
  PenLine,
  Redo2,
  Replace,
  Search,
  Table2,
  Trash2,
  TriangleAlert,
  Underline,
  Undo2,
} from 'lucide-react'
import { suggestBinding, type EditorField } from './visual-editor/field-catalog'
import {
  FIELD_NODE,
  FONT_FAMILIES,
  FONT_SIZES_PT,
  MARGIN_PRESETS,
  SCENARIO_LABELS,
  SIGNER_LABELS,
  STYLE_PRESETS,
  buildChecklist,
  cleanPastedHtml,
  collectTags,
  countTagOccurrences,
  countTextOccurrences,
  countWords,
  createPageBreakNode,
  createSignatureBlockNode,
  createTableNode,
  findOccurrencesInText,
  marginPresetFor,
  pageSettingsFromDoc,
  withPageSettings,
  type Bindings,
  type ChecklistItem,
  type EditorNode,
  type ExampleScenario,
  type FieldBinding,
  type MarginPreset,
  type PageSettings,
  type Signer,
  type StylePreset,
} from './visual-editor/editor-model'
import { chipAttrsFor, conditionalBlockNode, fieldNodeFor } from './visual-editor/docx-content'
import {
  PageBreak,
  PageSettingsExtension,
  ParagraphFormat,
  RepresentationBlock,
  SignatureBlock,
  Table,
  TableCell,
  TableRow,
  TextStyle,
  VariableField,
  type FieldAttrs,
} from './visual-editor/nodes'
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
        'grid h-11 w-11 place-items-center rounded-lg text-sm transition disabled:opacity-35 lg:h-8 lg:w-8 ' +
        (active ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')
      }
    >
      {children}
    </button>
  )
}

/** Escala da folha na tela: 1 cm ≈ 30 px (mesma da prévia). */
const CM_PX = 30

const SELECT_CLASS =
  'min-h-11 max-w-full min-w-0 rounded-lg border border-[#e3e8f2] bg-white px-2 py-2 text-base text-slate-800 outline-none focus:border-blue-400 lg:min-h-0 lg:py-1.5 lg:text-xs'
const PANEL_INPUT_CLASS =
  'min-h-[44px] md:min-h-0 w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-base text-slate-800 outline-none focus:border-blue-400 sm:text-sm'

/** Valor de margem em cm, aceitando vírgula decimal sem perder a digitação. */
function MarginInput({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number) => void
}) {
  const [text, setText] = useState(String(value).replace('.', ','))
  useEffect(() => {
    const parsed = Number(text.replace(',', '.'))
    if (!Number.isFinite(parsed) || Math.abs(parsed - value) > 0.001) {
      setText(String(value).replace('.', ','))
    }
    // Só sincroniza quando o valor muda por fora (preset/restaurar rascunho).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <label className="block text-[11px] font-semibold text-slate-600">
      {label} (cm)
      <input
        value={text}
        inputMode="decimal"
        aria-label={`Margem ${label.toLowerCase()} em centímetros`}
        onChange={(event) => {
          setText(event.target.value)
          const parsed = Number(event.target.value.replace(',', '.'))
          if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 6) onChange(parsed)
        }}
        className={PANEL_INPUT_CLASS + ' mt-1'}
      />
    </label>
  )
}

/** Attrs do parágrafo/título onde está o cursor (ou a etiqueta selecionada). */
function currentBlockAttrs(editor: Editor | null): Record<string, unknown> {
  if (!editor) return {}
  const { $from } = editor.state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth)
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      return node.attrs as Record<string, unknown>
    }
  }
  return {}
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
  // doc.attrs.page sempre presente (contrato): documento antigo sem página
  // ganha o padrão aqui e o rascunho local já grava com página.
  const [normalizedInitialDoc] = useState<EditorNode>(() => withPageSettings(initialDoc))
  const [doc, setDoc] = useState<EditorNode>(normalizedInitialDoc)
  const [bindings, setBindings] = useState<Bindings>(initialBindings)
  const [scenario, setScenario] = useState<ExampleScenario>('maior')
  const [view, setView] = useState<'modelo' | 'como-fica'>('modelo')
  const [paletteMode, setPaletteMode] = useState<PaletteMode>('insert')
  const [bindTargetTag, setBindTargetTag] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [pendingRestore, setPendingRestore] = useState<StoredDraft | null>(null)
  const [openPanel, setOpenPanel] = useState<'pagina' | 'localizar' | 'atalhos' | null>(null)
  const [signerChoice, setSignerChoice] = useState<Signer>('cliente')
  const [findQuery, setFindQuery] = useState('')
  const [replaceQuery, setReplaceQuery] = useState('')
  const [replaceMessage, setReplaceMessage] = useState<string | null>(null)
  const [, setTick] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const editorWrapRef = useRef<HTMLDivElement>(null)
  const findInputRef = useRef<HTMLInputElement>(null)
  const firstRenderRef = useRef(true)

  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({ placeholder: 'Escreva o texto do modelo e insira campos pela paleta...' }),
      VariableField,
      RepresentationBlock,
      PageBreak,
      SignatureBlock,
      Table,
      TableRow,
      TableCell,
      TextStyle,
      ParagraphFormat,
      PageSettingsExtension,
    ],
    content: normalizedInitialDoc as never,
    immediatelyRender: false,
    editorProps: {
      // Colar do Word sem sujeira: limpa style/class/mso preservando
      // negrito/itálico/listas/tabelas (colagem interna passa intacta).
      transformPastedHTML: (html) => cleanPastedHtml(html),
      attributes: {
        class:
          'min-h-[320px] break-words text-[12pt] leading-[1.5] text-slate-800 outline-none sm:min-h-[420px] [&_img]:h-auto [&_img]:max-w-full ' +
          '[&_h1]:text-[14pt] [&_h1]:font-bold [&_h2]:text-[13pt] [&_h2]:font-bold ' +
          '[&_p]:mb-1.5 [&_ul]:mb-1.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:mb-1.5 [&_ol]:list-decimal [&_ol]:pl-6 ' +
          '[&_table]:my-3 [&_table]:w-full [&_table]:max-w-full [&_table]:border-collapse max-sm:[&_table]:table-fixed ' +
          '[&_td]:border [&_td]:border-slate-400 [&_td]:px-1.5 [&_td]:py-1.5 [&_td]:align-top [&_td]:[overflow-wrap:anywhere] sm:[&_td]:px-2 ' +
          '[&_th]:border [&_th]:border-slate-400 [&_th]:bg-slate-100 [&_th]:px-1.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:align-top [&_th]:break-words sm:[&_th]:px-2',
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
  const page = useMemo(() => pageSettingsFromDoc(doc), [doc])
  const wordCount = useMemo(() => countWords(doc), [doc])
  const findCount = useMemo(() => countTextOccurrences(doc, findQuery), [doc, findQuery])
  const blockAttrs = currentBlockAttrs(editor)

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
        if (stored && stored.doc && JSON.stringify(withPageSettings(stored.doc)) !== JSON.stringify(normalizedInitialDoc)) {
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

  function updatePage(partial: Partial<PageSettings>) {
    const next: PageSettings = { ...page, ...partial }
    if (editor) {
      const tr = editor.state.tr as unknown as {
        setDocAttribute: (key: string, value: unknown) => unknown
      }
      tr.setDocAttribute('page', next)
      editor.view.dispatch(tr as never)
    }
    setDoc((prev) => withPageSettings(prev, next))
  }

  function currentTextStyle(): { fontFamily: string | null; fontSizePt: number | null } {
    if (field) return { fontFamily: field.attrs.fontFamily ?? null, fontSizePt: field.attrs.fontSizePt ?? null }
    if (!editor) return { fontFamily: null, fontSizePt: null }
    const attrs = editor.getAttributes('textStyle') as Record<string, unknown>
    return {
      fontFamily: typeof attrs.fontFamily === 'string' ? attrs.fontFamily : null,
      fontSizePt: typeof attrs.fontSizePt === 'number' ? attrs.fontSizePt : null,
    }
  }

  /** Fonte/tamanho: etiqueta selecionada recebe nos attrs; texto, na mark textStyle. */
  function applyTextStyle(partial: { fontFamily?: string | null; fontSizePt?: number | null }) {
    if (!editor) return
    if (field) {
      editor
        .chain()
        .focus()
        .setNodeSelection(field.pos)
        .updateAttributes(FIELD_NODE, partial)
        .run()
      return
    }
    const compact = (attrs: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(attrs).filter(([, value]) => value != null))
    const { from, to, empty } = editor.state.selection
    if (empty) {
      const next = compact({ ...currentTextStyle(), ...partial })
      if (Object.keys(next).length === 0) editor.chain().focus().unsetMark('textStyle').run()
      else editor.chain().focus().setMark('textStyle', next).run()
      return
    }
    const markType = editor.state.schema.marks.textStyle
    const tr = editor.state.tr
    editor.state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.isText) {
        const existing = node.marks.find((mark) => mark.type === markType)
        const merged = compact({ ...(existing?.attrs ?? {}), ...partial })
        const start = Math.max(pos, from)
        const end = Math.min(pos + node.nodeSize, to)
        if (Object.keys(merged).length === 0) tr.removeMark(start, end, markType)
        else tr.addMark(start, end, markType.create(merged))
      } else if (node.type.name === FIELD_NODE) {
        // Etiqueta dentro da seleção: fonte/tamanho vão nos attrs dela.
        tr.setNodeMarkup(
          pos,
          undefined,
          { ...node.attrs, ...partial },
          node.marks.filter((mark) => mark.type !== markType)
        )
        return false
      }
      return true
    })
    editor.view.dispatch(tr)
    editor.commands.focus()
  }

  /** Estilo de um clique no(s) parágrafo(s) da seleção (ver STYLE_PRESETS). */
  function applyStylePreset(preset: StylePreset) {
    if (!editor) return
    const def = STYLE_PRESETS[preset]
    const { from, to } = editor.state.selection
    const schema = editor.state.schema
    const tr = editor.state.tr
    const blocks: Array<{
      pos: number
      node: (typeof editor.state.doc.content.content)[number]
      parentName: string
    }> = []
    editor.state.doc.descendants((node, pos, parent) => {
      if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return true
      const intersects =
        from === to
          ? pos < from && from < pos + node.nodeSize
          : pos < to && pos + node.nodeSize > from
      if (intersects) blocks.push({ pos, node, parentName: parent?.type.name ?? '' })
      return false
    })
    if (blocks.length === 0) return

    for (const { pos, node, parentName } of blocks) {
      // Célula de tabela e item de lista só aceitam parágrafo: mantém o tipo.
      const targetType =
        parentName === 'tableCell' || parentName === 'listItem' ? 'paragraph' : def.nodeType
      tr.setNodeMarkup(pos, schema.nodes[targetType], {
        ...def.paragraph,
        ...(targetType === 'heading' ? { level: 1 } : {}),
      })
      node.descendants((child, offset) => {
        const childPos = pos + 1 + offset
        if (child.isText) {
          const end = childPos + child.nodeSize
          for (const [markName, enabled] of [
            ['bold', def.inline.bold],
            ['italic', def.inline.italic],
          ] as const) {
            const markType = schema.marks[markName]
            if (!markType) continue
            if (enabled) tr.addMark(childPos, end, markType.create())
            else tr.removeMark(childPos, end, markType)
          }
          const textStyle = schema.marks.textStyle
          const existing = child.marks.find((mark) => mark.type === textStyle)
          tr.addMark(
            childPos,
            end,
            textStyle.create({ ...(existing?.attrs ?? {}), fontSizePt: def.inline.fontSizePt })
          )
        } else if (child.type.name === FIELD_NODE) {
          tr.setNodeMarkup(
            childPos,
            undefined,
            {
              ...child.attrs,
              bold: def.inline.bold,
              italic: def.inline.italic,
              fontSizePt: def.inline.fontSizePt,
            },
            child.marks.filter(
              (mark) => !['bold', 'italic', 'textStyle'].includes(mark.type.name)
            )
          )
          return false
        }
        return true
      })
    }
    editor.view.dispatch(tr)
    editor.commands.focus()
  }

  function findMatchPositions(): Array<{ from: number; to: number }> {
    if (!editor || !findQuery.trim()) return []
    const matches: Array<{ from: number; to: number }> = []
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text) {
        for (const occurrence of findOccurrencesInText(node.text, findQuery)) {
          matches.push({ from: pos + occurrence.index, to: pos + occurrence.index + occurrence.length })
        }
      }
      return true
    })
    return matches
  }

  function findNext() {
    if (!editor) return
    const matches = findMatchPositions()
    if (matches.length === 0) return
    const current = editor.state.selection.from
    const next = matches.find((match) => match.from > current) ?? matches[0]
    editor.chain().focus().setTextSelection(next).scrollIntoView().run()
  }

  function replaceAll() {
    if (!editor) return
    if (replaceQuery.includes('[[')) {
      setReplaceMessage('O texto de substituição não pode conter etiqueta [[...]] — insira o campo pela paleta.')
      return
    }
    const matches = findMatchPositions()
    if (matches.length === 0) return
    const tr = editor.state.tr
    for (const match of [...matches].reverse()) {
      tr.insertText(replaceQuery, match.from, match.to)
    }
    editor.view.dispatch(tr)
    setReplaceMessage(`${matches.length} ocorrência(s) substituída(s). Ctrl+Z desfaz.`)
  }

  function openFind() {
    setView('modelo')
    setOpenPanel('localizar')
    window.setTimeout(() => {
      findInputRef.current?.focus()
      findInputRef.current?.select()
    }, 50)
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
    <div
      ref={containerRef}
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
          event.preventDefault()
          openFind()
        }
      }}
    >
      {/* Ciclo em linguagem de usuário */}
      <div className="grid grid-cols-1 gap-1.5 border-b border-slate-100 bg-slate-50 px-3.5 py-2.5 sm:gap-2 sm:px-5 sm:py-3 text-[12px] leading-snug text-slate-600 sm:grid-cols-3">
        <p className="m-0"><strong className="text-slate-800">Rascunho</strong> — só você vê, pode editar à vontade.</p>
        <p className="m-0"><strong className="text-slate-800">Prévia “Como fica”</strong> — o modelo preenchido com cliente de exemplo.</p>
        <p className="m-0"><strong className="text-slate-800">Publicar</strong> — libera para gerar documentos. Editar depois cria nova versão.</p>
      </div>

      {/* Barra superior: visão, cenário, contadores, autosave */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3.5 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
        <div className="flex w-full rounded-xl border border-slate-200 bg-slate-50 p-1 sm:w-auto" role="tablist" aria-label="Visão do modelo">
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
                'min-h-11 flex-1 rounded-lg px-3.5 py-2 text-xs font-bold transition sm:flex-none lg:min-h-0 lg:py-1.5 ' +
                (view === value ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900')
              }
            >
              {label}
            </button>
          ))}
        </div>

        <label className="flex w-full flex-wrap items-center gap-2 text-xs font-semibold text-slate-600 sm:w-auto">
          Cliente de exemplo
          <select
            value={scenario}
            onChange={(event) => setScenario(event.target.value as ExampleScenario)}
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-base text-slate-800 outline-none focus:border-blue-400 sm:flex-none lg:min-h-0 lg:text-xs"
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

        <span className="text-xs text-slate-500" aria-live="polite">
          {wordCount.words} palavra(s) · {wordCount.characters} caractere(s)
        </span>

        <span className="w-full text-[11px] text-slate-400 sm:ml-auto sm:w-auto" aria-live="polite">
          {savedAt
            ? `Rascunho salvo neste navegador às ${savedAt}`
            : 'Rascunho automático neste navegador'}
        </span>
      </div>

      {pendingRestore && (
        <div className="flex flex-wrap items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2.5 sm:px-5 text-xs text-amber-800">
          <span>
            Há um rascunho automático deste modelo salvo neste navegador às{' '}
            {new Date(pendingRestore.savedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.
          </span>
          <button
            type="button"
            className="inline-flex min-h-11 items-center rounded-lg bg-amber-600 px-3 py-2 font-bold text-white lg:min-h-0 lg:py-1"
            onClick={() => {
              const restored = withPageSettings(pendingRestore.doc)
              editor?.commands.setContent(restored as never)
              setBindings(pendingRestore.bindings)
              setScenario(pendingRestore.scenario)
              setDoc(restored)
              setPendingRestore(null)
            }}
          >
            Restaurar rascunho
          </button>
          <button
            type="button"
            className="inline-flex min-h-11 items-center rounded-lg border border-amber-300 bg-white px-3 py-2 font-bold lg:min-h-0 lg:py-1"
            onClick={() => {
              try { window.localStorage.removeItem(draftKey) } catch { /* sem rascunho */ }
              setPendingRestore(null)
            }}
          >
            Descartar
          </button>
        </div>
      )}

      {/* Toolbar de formatação + inserir + painéis */}
      <div className="border-b border-slate-100 px-3 py-2 sm:px-4">
        {view === 'modelo' && (
          <>
            <div className="ij-tabbar -mx-1 flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0" aria-label="Formatação">
              <select
                aria-label="Fonte"
                title="Fonte do texto ou da etiqueta selecionada"
                value={currentTextStyle().fontFamily ?? ''}
                onChange={(event) =>
                  applyTextStyle({ fontFamily: event.target.value || null })
                }
                className={SELECT_CLASS + ' w-36 shrink-0 sm:w-auto sm:max-w-[150px]'}
                style={{ fontFamily: currentTextStyle().fontFamily ?? undefined }}
              >
                <option value="">Fonte padrão</option>
                {FONT_FAMILIES.map((family) => (
                  <option key={family} value={family} style={{ fontFamily: family }}>
                    {family}
                  </option>
                ))}
              </select>
              <select
                aria-label="Tamanho da fonte"
                title="Tamanho do texto ou da etiqueta selecionada"
                value={currentTextStyle().fontSizePt ?? ''}
                onChange={(event) =>
                  applyTextStyle({
                    fontSizePt: event.target.value ? Number(event.target.value) : null,
                  })
                }
                className={SELECT_CLASS + ' w-28 shrink-0 sm:w-auto sm:flex-none'}
              >
                <option value="">Tamanho</option>
                {FONT_SIZES_PT.map((size) => (
                  <option key={size} value={size}>
                    {size} pt
                  </option>
                ))}
              </select>
              <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
              <ToolbarButton title="Negrito (Ctrl+B)" active={formatActive('bold')} onClick={() => toggleFormat('bold')}>
                <Bold size={15} />
              </ToolbarButton>
              <ToolbarButton title="Itálico (Ctrl+I)" active={formatActive('italic')} onClick={() => toggleFormat('italic')}>
                <Italic size={15} />
              </ToolbarButton>
              <ToolbarButton title="Sublinhado (Ctrl+U)" active={formatActive('underline')} onClick={() => toggleFormat('underline')}>
                <Underline size={15} />
              </ToolbarButton>
              <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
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
              <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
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
              <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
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

            <div className="mt-2 ij-tabbar -mx-1 flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0" aria-label="Estilo e inserir">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Estilo</span>
              {(Object.keys(STYLE_PRESETS) as StylePreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  title={`${STYLE_PRESETS[preset].label}: ${STYLE_PRESETS[preset].description}`}
                  aria-pressed={blockAttrs.stylePreset === preset}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyStylePreset(preset)}
                  className={
                    'rounded-lg border min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 transition ' +
                    (blockAttrs.stylePreset === preset
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')
                  }
                >
                  {STYLE_PRESETS[preset].label}
                </button>
              ))}
              <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
              <select
                aria-label="Espaçamento entre linhas"
                title="Espaçamento entre linhas do parágrafo"
                value={typeof blockAttrs.lineSpacing === 'number' ? blockAttrs.lineSpacing : ''}
                onChange={(event) =>
                  editor?.commands.setParagraphFormat({
                    lineSpacing: event.target.value ? Number(event.target.value) : null,
                  })
                }
                className={SELECT_CLASS + ' max-w-full min-w-0'}
              >
                <option value="">Linhas: padrão</option>
                <option value={1}>Linhas: simples</option>
                <option value={1.5}>Linhas: 1,5</option>
                <option value={2}>Linhas: duplo</option>
              </select>
              {(
                [
                  ['spaceBeforePt', 'Espaço antes'],
                  ['spaceAfterPt', 'Espaço depois'],
                ] as const
              ).map(([attr, label]) => (
                <select
                  key={attr}
                  aria-label={label}
                  title={`${label} do parágrafo`}
                  value={typeof blockAttrs[attr] === 'number' ? (blockAttrs[attr] as number) : ''}
                  onChange={(event) =>
                    editor?.commands.setParagraphFormat({
                      [attr]: event.target.value === '' ? null : Number(event.target.value),
                    })
                  }
                  className={SELECT_CLASS}
                >
                  <option value="">{label.replace('Espaço ', '')}: padrão</option>
                  {[0, 3, 6, 12, 18, 24].map((value) => (
                    <option key={value} value={value}>
                      {label.replace('Espaço ', '')}: {value} pt
                    </option>
                  ))}
                  {typeof blockAttrs[attr] === 'number' &&
                    ![0, 3, 6, 12, 18, 24].includes(blockAttrs[attr] as number) && (
                      <option value={blockAttrs[attr] as number}>
                        {label.replace('Espaço ', '')}: {blockAttrs[attr] as number} pt
                      </option>
                    )}
                </select>
              ))}
              <button
                type="button"
                title="Recuo de primeira linha do parágrafo"
                aria-pressed={blockAttrs.firstLineIndent === true}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() =>
                  editor
                    ?.chain()
                    .focus()
                    .setParagraphFormat({ firstLineIndent: blockAttrs.firstLineIndent !== true })
                    .run()
                }
                className={
                  'flex items-center gap-1.5 rounded-lg border min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 transition ' +
                  (blockAttrs.firstLineIndent === true
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')
                }
              >
                <IndentIncrease size={13} /> Recuo 1ª linha
              </button>
              <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Inserir</span>
              <button
                type="button"
                title="Tabela simples 3×3 com cabeçalho — clique nas células para escrever e inserir campos"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insertNode(createTableNode(3, 3, true))}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 text-slate-700 hover:bg-slate-50"
              >
                <Table2 size={13} /> Tabela 3×3
              </button>
              <span className="flex max-w-full flex-nowrap items-center gap-1 sm:flex-wrap">
                <select
                  aria-label="Quem assina"
                  value={signerChoice}
                  onChange={(event) => setSignerChoice(event.target.value as Signer)}
                  className={SELECT_CLASS}
                >
                  {(Object.keys(SIGNER_LABELS) as Signer[]).map((signer) => (
                    <option key={signer} value={signer}>
                      {SIGNER_LABELS[signer]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  title="Bloco de assinatura com linha, nome e CPF/OAB do cadastro"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insertNode(createSignatureBlockNode(signerChoice))}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 text-slate-700 hover:bg-slate-50"
                >
                  <PenLine size={13} /> Assinatura
                </button>
              </span>
              <button
                type="button"
                title="O texto continua na página seguinte"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insertNode(createPageBreakNode())}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 text-slate-700 hover:bg-slate-50"
              >
                <FilePlus2 size={13} /> Quebra de página
              </button>
            </div>
          </>
        )}

        <div className={'ij-tabbar -mx-1 flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 ' + (view === 'modelo' ? 'mt-2' : '')}>
          {(
            [
              ['pagina', 'Página', FilePlus2],
              ['localizar', 'Localizar e substituir', Search],
              ['atalhos', 'Atalhos', Keyboard],
            ] as const
          ).map(([panel, label, Icon]) => (
            <button
              key={panel}
              type="button"
              aria-pressed={openPanel === panel}
              onClick={() => {
                if (panel === 'localizar' && openPanel !== 'localizar') openFind()
                else setOpenPanel(openPanel === panel ? null : panel)
              }}
              className={
                'flex items-center gap-1.5 rounded-lg border min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 transition ' +
                (openPanel === panel
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')
              }
            >
              <Icon size={13} /> {label}
            </button>
          ))}
          <span className="text-[11px] text-slate-400">
            Folha A4 · margens, cabeçalho e rodapé valem para o documento gerado
          </span>
        </div>

        {openPanel === 'pagina' && (
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-700">Margens</span>
              {(Object.keys(MARGIN_PRESETS) as MarginPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={marginPresetFor(page) === preset}
                  onClick={() => updatePage(MARGIN_PRESETS[preset].margins)}
                  className={
                    'rounded-lg border min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 transition ' +
                    (marginPresetFor(page) === preset
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')
                  }
                >
                  {MARGIN_PRESETS[preset].label}
                </button>
              ))}
              {marginPresetFor(page) === null && (
                <span className="text-[11px] text-slate-500">Personalizada</span>
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MarginInput label="Superior" value={page.marginTopCm} onChange={(value) => updatePage({ marginTopCm: value })} />
              <MarginInput label="Inferior" value={page.marginBottomCm} onChange={(value) => updatePage({ marginBottomCm: value })} />
              <MarginInput label="Esquerda" value={page.marginLeftCm} onChange={(value) => updatePage({ marginLeftCm: value })} />
              <MarginInput label="Direita" value={page.marginRightCm} onChange={(value) => updatePage({ marginRightCm: value })} />
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-[11px] font-semibold text-slate-600">
                Cabeçalho (repete em todas as páginas)
                <input
                  value={page.headerText}
                  onChange={(event) => updatePage({ headerText: event.target.value })}
                  placeholder="Ex.: Nome do escritório"
                  className={PANEL_INPUT_CLASS + ' mt-1'}
                />
              </label>
              <label className="block text-[11px] font-semibold text-slate-600">
                Rodapé (repete em todas as páginas)
                <input
                  value={page.footerText}
                  onChange={(event) => updatePage({ footerText: event.target.value })}
                  placeholder="Ex.: Endereço e telefone do escritório"
                  className={PANEL_INPUT_CLASS + ' mt-1'}
                />
              </label>
            </div>
            <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 md:min-h-0">
              <input
                type="checkbox"
                checked={page.showPageNumber}
                onChange={(event) => updatePage({ showPageNumber: event.target.checked })}
                className="h-5 w-5 shrink-0 accent-blue-600 sm:h-4 sm:w-4"
              />
              Mostrar número de página no rodapé
            </label>
            <p className="m-0 mt-2 text-[11px] text-slate-500">
              Veja o resultado na prévia “Como fica”. A página é sempre A4.
            </p>
          </div>
        )}

        {openPanel === 'localizar' && view === 'modelo' && (
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-[11px] font-semibold text-slate-600">
                Localizar
                <input
                  ref={findInputRef}
                  value={findQuery}
                  onChange={(event) => {
                    setFindQuery(event.target.value)
                    setReplaceMessage(null)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      findNext()
                    } else if (event.key === 'Escape') {
                      setOpenPanel(null)
                      editor?.commands.focus()
                    }
                  }}
                  placeholder="Texto para procurar no modelo"
                  className={PANEL_INPUT_CLASS + ' mt-1'}
                />
              </label>
              <label className="block text-[11px] font-semibold text-slate-600">
                Substituir por
                <input
                  value={replaceQuery}
                  onChange={(event) => {
                    setReplaceQuery(event.target.value)
                    setReplaceMessage(null)
                  }}
                  placeholder="Novo texto (pode ficar vazio para apagar)"
                  className={PANEL_INPUT_CLASS + ' mt-1'}
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-600" aria-live="polite">
                {findQuery.trim()
                  ? findCount === 0
                    ? 'Nenhuma ocorrência no texto do modelo.'
                    : `${findCount} ocorrência(s) no texto do modelo.`
                  : 'Digite o texto para localizar.'}
              </span>
              <button
                type="button"
                disabled={findCount === 0}
                onClick={findNext}
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 text-slate-700 disabled:opacity-40"
              >
                <Search size={13} /> Ir para a próxima
              </button>
              <button
                type="button"
                disabled={findCount === 0}
                onClick={replaceAll}
                className="flex items-center gap-1.5 rounded-lg bg-blue-600 min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 text-white disabled:opacity-40"
              >
                <Replace size={13} /> Substituir tudo
              </button>
              {replaceMessage && <span className="text-xs font-semibold text-slate-700">{replaceMessage}</span>}
            </div>
            <p className="m-0 mt-2 text-[11px] text-slate-500">
              Só o texto comum é localizado e substituído — as etiquetas (campos do cadastro) nunca são alteradas.
            </p>
          </div>
        )}

        {openPanel === 'atalhos' && (
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
            <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1.5 sm:gap-x-6 text-xs text-slate-700 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ['Ctrl+B / Ctrl+I / Ctrl+U', 'Negrito, itálico e sublinhado (texto ou etiqueta)'],
                ['Ctrl+Z / Ctrl+Shift+Z', 'Desfazer e refazer'],
                ['Ctrl+F', 'Localizar e substituir'],
                ['Delete / Backspace', 'Excluir a etiqueta ou bloco selecionado'],
                ['Esc', 'Desselecionar a etiqueta e voltar ao texto'],
                ['Clique na etiqueta', 'Selecionar o campo para vincular ou formatar'],
              ].map(([keys, description]) => (
                <div key={keys} className="flex min-w-0 items-baseline gap-2">
                  <dt>
                    <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-700">
                      {keys}
                    </kbd>
                  </dt>
                  <dd className="m-0 min-w-0">{description}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>

      <div className="grid min-w-0 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Documento / prévia */}
        <div className="min-w-0 bg-slate-50/70 p-3 sm:p-5">
          {view === 'modelo' ? (
            <div ref={editorWrapRef} className="relative mx-auto w-full max-w-2xl">
              {floatingStyle && field && (
                <div
                  className="absolute z-20 flex max-w-[calc(100%-16px)] flex-wrap items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
                  style={floatingStyle}
                >
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={deleteSelectedField} className="flex min-h-11 items-center gap-1 rounded-lg px-2 py-2 text-[11px] font-bold text-rose-600 hover:bg-rose-50 lg:min-h-0 lg:py-1.5">
                    <Trash2 size={13} /> Excluir
                  </button>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setPaletteMode('replace')} className="flex min-h-11 items-center gap-1 rounded-lg px-2 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-100 lg:min-h-0 lg:py-1.5">
                    <ArrowLeftRight size={13} /> Trocar campo
                  </button>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={duplicateSelectedField} className="flex min-h-11 items-center gap-1 rounded-lg px-2 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-100 lg:min-h-0 lg:py-1.5">
                    <Copy size={13} /> Duplicar
                  </button>
                </div>
              )}
              <div
                className="relative rounded-md border border-slate-200 bg-white shadow-[0_18px_40px_-24px_rgba(15,23,42,.35)]"
                style={{
                  fontFamily: '"Times New Roman", Times, serif',
                  // Margem proporcional à tela: no desktop vale o cm da
                  // página; no celular encolhe para o texto continuar
                  // editável (a margem do documento gerado não muda).
                  paddingTop: `clamp(20px, 6vw, ${page.marginTopCm * CM_PX}px)`,
                  paddingRight: `clamp(14px, 6vw, ${page.marginRightCm * CM_PX}px)`,
                  paddingBottom: `clamp(20px, 6vw, ${page.marginBottomCm * CM_PX}px)`,
                  paddingLeft: `clamp(14px, 6vw, ${page.marginLeftCm * CM_PX}px)`,
                }}
              >
                {page.headerText.trim() && (
                  <p
                    className="pointer-events-none absolute inset-x-0 m-0 break-words px-4 text-center text-[10pt] text-slate-400"
                    style={{ top: `clamp(6px, 3vw, ${Math.max(10, (page.marginTopCm * CM_PX) / 2 - 8)}px)` }}
                  >
                    {page.headerText}
                  </p>
                )}
                <EditorContent editor={editor} />
                {(page.footerText.trim() || page.showPageNumber) && (
                  <div
                    className="pointer-events-none absolute inset-x-0 break-words px-4 text-center text-[10pt] text-slate-400"
                    style={{ bottom: `clamp(6px, 3vw, ${Math.max(10, (page.marginBottomCm * CM_PX) / 2 - 8)}px)` }}
                  >
                    {page.footerText.trim() && <p className="m-0">{page.footerText}</p>}
                    {page.showPageNumber && <p className="m-0">1</p>}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <TemplatePreview doc={doc} bindings={bindings} scenario={scenario} />
          )}

          {/* Etiqueta selecionada / pendências */}
          {field && (
            <div className="mx-auto mt-4 w-full max-w-2xl rounded-xl border border-blue-200 bg-blue-50/70 p-3 sm:p-4">
              <p className="m-0 text-[10px] font-bold uppercase tracking-[0.12em] text-blue-500">Campo selecionado</p>
              <p className="ij-break m-0 mt-1 text-sm font-bold text-slate-800">
                {field.attrs.label}{' '}
                <code className="break-all font-mono text-[11px] font-normal text-slate-500">[[{field.attrs.tag}]]</code>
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
                      className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-left text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      <Check size={14} />
                      Vincular a “{suggestion.field.label}” ({suggestion.field.category}) — fica: {suggestion.field.example}
                    </button>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => { setBindTargetTag(field.attrs.tag); setPaletteMode('bind') }}
                      className="rounded-lg border border-slate-300 bg-white min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 text-slate-700"
                    >
                      Buscar outro campo na paleta
                    </button>
                    <button
                      type="button"
                      onClick={() => bindTag(field.attrs.tag, { kind: 'fixed', text: 'Texto fixo' })}
                      className="rounded-lg border border-violet-300 bg-white min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 text-violet-700"
                    >
                      É texto fixo
                    </button>
                    <button
                      type="button"
                      onClick={() => bindTag(field.attrs.tag, { kind: 'manual', label: field.attrs.tag })}
                      className="rounded-lg border border-amber-300 bg-white min-h-11 px-2.5 py-2 text-[11px] font-bold lg:min-h-0 lg:py-1.5 text-amber-700"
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
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-base outline-none focus:border-violet-400 md:min-h-0 sm:text-sm"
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
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-base outline-none focus:border-amber-400 md:min-h-0 sm:text-sm"
                  />
                  <span className="mt-1 block font-normal text-slate-400">
                    Grava ao salvar a versão (depende do SQL do editor; se não gravar, a tela avisa).
                  </span>
                </label>
              )}
            </div>
          )}

          {unboundTags.length > 0 && (
            <div className="mx-auto mt-4 w-full max-w-2xl rounded-xl border border-rose-200 bg-rose-50/70 p-3 sm:p-4">
              <p className="m-0 text-xs font-bold text-rose-800">
                {unboundTags.length} etiqueta(s) sem vínculo — clique numa etiqueta no texto ou use a sugestão:
              </p>
              <ul className="m-0 mt-2 space-y-1.5 p-0">
                {unboundTags.map((tag) => {
                  const tagSuggestion = suggestBinding(tag)
                  return (
                    <li key={tag} className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                      <code className="break-all rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rose-700">[[{tag}]]</code>
                      {tagSuggestion ? (
                        <button
                          type="button"
                          onClick={() => bindTag(tag, { kind: 'catalog', sourceKey: tagSuggestion.field.sourceKey })}
                          className="inline-flex min-h-11 md:min-h-9 items-center rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-bold text-emerald-800 hover:bg-emerald-100"
                        >
                          Vincular a {tagSuggestion.field.label}
                        </button>
                      ) : (
                        <span className="text-slate-500">sem sugestão automática</span>
                      )}
                      <button
                        type="button"
                        onClick={() => { setBindTargetTag(tag); setPaletteMode('bind') }}
                        className="inline-flex min-h-11 md:min-h-9 items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-slate-700"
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
        <aside className="flex min-h-0 min-w-0 flex-col border-t border-slate-100 p-3 sm:p-4 xl:max-h-[860px] xl:border-l xl:border-t-0">
          <h3 className="m-0 text-sm font-bold text-slate-900">Inserir campo</h3>
          <div className="mt-2 flex max-h-[480px] min-h-0 flex-1 flex-col xl:max-h-none">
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
                  <span className={`ij-break min-w-0 ${item.ok ? 'text-slate-600' : 'font-semibold text-slate-800'}`}>
                    {item.label}
                    {item.detail && <span className="block font-normal text-slate-500">{item.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <p className="m-0 mt-3 border-t border-slate-200 pt-2 text-[10.5px] leading-snug text-slate-400">
              Salvar o conteúdo do editor grava texto, formatação, página, tabela e assinatura na nova versão;
              salvar o arquivo Word enviado preserva o arquivo original e grava os vínculos das etiquetas.
              O rascunho automático fica neste navegador até você salvar.
            </p>
          </div>
        </aside>
      </div>
    </div>
  )
}
