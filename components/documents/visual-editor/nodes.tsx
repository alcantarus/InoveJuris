'use client'

// Nós customizados do Editor Visual (Tiptap), sem dependência nova:
// - variableField: etiqueta de variável atômica e clicável. Clicar seleciona
//   a etiqueta inteira; Delete/Backspace exclui inteira; Ctrl+Z desfaz
//   (histórico do StarterKit). Formatação N/I/S + fonte/tamanho ficam nos
//   attrs da etiqueta (e/ou marks, quando aplicada a uma seleção maior).
// - representationBlock: bloco condicional "se menor" (átomo de bloco).
// - pageBreak / signatureBlock: átomos de bloco (quebra de página e
//   assinatura de cliente/advogado/responsável).
// - table > tableRow > tableCell (attrs.header): tabela simples editável.
// - textStyle: mark de fonte/tamanho do texto comum.
// - ParagraphFormat: alinhamento/espaçamento/recuo/preset de
//   parágrafo/título (extensões oficiais equivalentes não são dependência).
// - PageSettings: doc.attrs.page (margens/cabeçalho/rodapé/número, A4).

import React from 'react'
import { Extension, Mark, Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import {
  CONDITIONAL_MODEL_TEXT,
  CONDITIONAL_NODE,
  FIELD_NODE,
  PAGE_BREAK_NODE,
  SIGNATURE_NODE,
  SIGNER_LABELS,
  STYLE_PRESETS,
  type Signer,
  type StylePreset,
} from './editor-model'

export type FieldChipState = 'bound' | 'unbound' | 'fixed' | 'manual'

export interface FieldAttrs {
  tag: string
  label: string
  example: string
  state: FieldChipState
  bold: boolean
  italic: boolean
  underline: boolean
  fontFamily: string | null
  fontSizePt: number | null
}

const CHIP_STYLES: Record<FieldChipState, string> = {
  bound: 'border-blue-300 bg-blue-50 text-blue-800',
  unbound: 'border-rose-300 bg-rose-50 text-rose-700',
  fixed: 'border-violet-300 bg-violet-50 text-violet-800',
  manual: 'border-amber-300 bg-amber-50 text-amber-800',
}

function VariableFieldView({ node, selected, editor, getPos }: NodeViewProps) {
  const attrs = node.attrs as FieldAttrs
  const marks = new Set(node.marks.map((mark) => mark.type.name))
  const bold = attrs.bold || marks.has('bold')
  const italic = attrs.italic || marks.has('italic')
  const underline = attrs.underline || marks.has('underline')

  return (
    <NodeViewWrapper as="span" className="inline">
      <button
        type="button"
        contentEditable={false}
        title={
          attrs.state === 'unbound'
            ? `Etiqueta [[${attrs.tag}]] sem vínculo — clique para vincular`
            : `${attrs.label} — no documento fica: ${attrs.example}`
        }
        onClick={(event) => {
          event.preventDefault()
          const pos = typeof getPos === 'function' ? getPos() : undefined
          if (typeof pos === 'number') editor.commands.setNodeSelection(pos)
          editor.commands.focus()
        }}
        className={
          'mx-0.5 inline-flex max-w-full cursor-pointer items-baseline gap-1 rounded-md border px-2.5 py-1.5 align-baseline text-[0.92em] leading-snug transition lg:px-1.5 lg:py-px ' +
          CHIP_STYLES[attrs.state] +
          (selected ? ' ring-2 ring-blue-500 ring-offset-1' : ' hover:brightness-95')
        }
        style={{
          fontWeight: bold ? 700 : 600,
          fontStyle: italic ? 'italic' : 'normal',
          textDecoration: underline ? 'underline' : 'none',
          fontFamily: attrs.fontFamily ?? undefined,
          fontSize: attrs.fontSizePt ? `${attrs.fontSizePt}pt` : undefined,
        }}
      >
        <span className="ij-break min-w-0">{attrs.label}</span>
        {attrs.state === 'unbound' && <span aria-hidden="true">⚠</span>}
      </button>
    </NodeViewWrapper>
  )
}

function RepresentationBlockView({ selected, editor, getPos }: NodeViewProps) {
  return (
    <NodeViewWrapper
      className={
        'my-3 rounded-xl border-2 border-dashed px-3 py-3 sm:px-4 ' +
        (selected ? 'border-blue-500 bg-blue-50/60' : 'border-teal-300 bg-teal-50/60')
      }
    >
      <div className="flex flex-col items-start gap-3 sm:flex-row" contentEditable={false}>
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[10px] font-bold uppercase tracking-[0.12em] text-teal-700">
            Trecho condicional — menor de idade
          </p>
          <p className="m-0 mt-1 text-[13px] leading-relaxed text-slate-700">{CONDITIONAL_MODEL_TEXT}</p>
          <p className="m-0 mt-1 text-[11px] text-slate-500">
            Troque o cenário de exemplo acima para ver como fica. Na geração, quem decide é o cadastro do cliente.
          </p>
        </div>
        <button
          type="button"
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-500 hover:text-rose-600 lg:min-h-0 lg:px-2 lg:py-1"
          onClick={() => {
            const pos = typeof getPos === 'function' ? getPos() : undefined
            if (typeof pos === 'number') {
              editor.chain().focus().deleteRange({ from: pos, to: pos + 1 }).run()
            }
          }}
        >
          Remover trecho
        </button>
      </div>
    </NodeViewWrapper>
  )
}

const SIGNATURE_HINTS: Record<Signer, string> = {
  cliente: 'Nome e CPF do cliente entram aqui na geração.',
  advogado: 'Nome e OAB do advogado entram aqui na geração.',
  responsavel: 'Nome e CPF do responsável entram aqui na geração.',
}

function SignatureBlockView({ node, selected, editor, getPos }: NodeViewProps) {
  const signer = (node.attrs.signer as Signer) ?? 'cliente'
  return (
    <NodeViewWrapper
      className={
        'my-4 rounded-xl border px-3 py-3 sm:px-4 ' +
        (selected ? 'border-blue-500 bg-blue-50/60' : 'border-slate-200 bg-slate-50/70')
      }
    >
      <div contentEditable={false}>
        <div className="flex flex-wrap items-center gap-2">
          <p className="m-0 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
            Bloco de assinatura
          </p>
          <select
            aria-label="Quem assina"
            value={signer}
            onChange={(event) => {
              const pos = typeof getPos === 'function' ? getPos() : undefined
              if (typeof pos === 'number') {
                editor
                  .chain()
                  .setNodeSelection(pos)
                  .updateAttributes(SIGNATURE_NODE, { signer: event.target.value })
                  .run()
              }
            }}
            className="min-h-11 min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm font-bold text-slate-700 outline-none focus:border-blue-400 lg:min-h-0 lg:py-1 lg:text-[11px]"
          >
            {(Object.keys(SIGNER_LABELS) as Signer[]).map((key) => (
              <option key={key} value={key}>
                {SIGNER_LABELS[key]}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="ml-auto inline-flex min-h-11 shrink-0 items-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-500 hover:text-rose-600 lg:min-h-0 lg:px-2 lg:py-1"
            onClick={() => {
              const pos = typeof getPos === 'function' ? getPos() : undefined
              if (typeof pos === 'number') {
                editor.chain().focus().deleteRange({ from: pos, to: pos + 1 }).run()
              }
            }}
          >
            Remover
          </button>
        </div>
        <div className="mt-8 w-full max-w-sm sm:w-3/5">
          <div className="border-t border-slate-700" />
          <p className="m-0 mt-1.5 text-[12px] font-semibold text-slate-700">
            {SIGNER_LABELS[signer]}
          </p>
          <p className="m-0 text-[11px] text-slate-500">{SIGNATURE_HINTS[signer]}</p>
        </div>
      </div>
    </NodeViewWrapper>
  )
}

function PageBreakView({ selected, editor, getPos }: NodeViewProps) {
  return (
    <NodeViewWrapper className="my-3">
      <div
        contentEditable={false}
        className={
          'flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 sm:gap-3 lg:py-1.5 ' +
          (selected ? 'border-blue-500 bg-blue-50/60' : 'border-slate-300 bg-slate-50/70')
        }
      >
        <span className="h-px flex-1 bg-slate-300" aria-hidden="true" />
        <span className="min-w-0 break-words text-center text-[11px] font-bold uppercase tracking-[0.1em] text-slate-500">
          Quebra de página — continua na página seguinte
        </span>
        <span className="h-px flex-1 bg-slate-300" aria-hidden="true" />
        <button
          type="button"
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-500 hover:text-rose-600 lg:min-h-0 lg:px-2 lg:py-1"
          onClick={() => {
            const pos = typeof getPos === 'function' ? getPos() : undefined
            if (typeof pos === 'number') {
              editor.chain().focus().deleteRange({ from: pos, to: pos + 1 }).run()
            }
          }}
        >
          Remover
        </button>
      </div>
    </NodeViewWrapper>
  )
}

/** Alterna um attr de formatação da etiqueta selecionada. Retorna false se não houver etiqueta selecionada. */
function toggleFieldFormat(editor: NodeViewProps['editor'], attr: 'bold' | 'italic' | 'underline'): boolean {
  const selection = editor.state.selection as unknown as {
    node?: { type: { name: string }; attrs: Record<string, unknown> }
    from: number
  }
  if (selection.node?.type.name !== FIELD_NODE) return false
  return editor
    .chain()
    .focus()
    .setNodeSelection(selection.from)
    .updateAttributes(FIELD_NODE, { [attr]: !(selection.node.attrs[attr] === true) })
    .run()
}

export const VariableField = Node.create({
  name: FIELD_NODE,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      tag: { default: '' },
      label: { default: '' },
      example: { default: '' },
      state: { default: 'unbound' },
      bold: { default: false },
      italic: { default: false },
      underline: { default: false },
      fontFamily: { default: null },
      fontSizePt: { default: null },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-variable-field]',
        getAttrs: (element) => {
          const el = element as HTMLElement
          const fontSize = Number(el.getAttribute('data-font-size-pt'))
          return {
            tag: el.getAttribute('data-tag') ?? '',
            label: el.getAttribute('data-label') ?? '',
            example: el.getAttribute('data-example') ?? '',
            state: el.getAttribute('data-state') ?? 'unbound',
            bold: el.getAttribute('data-bold') === 'true',
            italic: el.getAttribute('data-italic') === 'true',
            underline: el.getAttribute('data-underline') === 'true',
            fontFamily: el.getAttribute('data-font-family') || null,
            fontSizePt: Number.isFinite(fontSize) && fontSize > 0 ? fontSize : null,
          }
        },
      },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    const attrs = node.attrs as FieldAttrs
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-variable-field': '',
        'data-tag': String(attrs.tag ?? ''),
        'data-label': String(attrs.label ?? ''),
        'data-example': String(attrs.example ?? ''),
        'data-state': String(attrs.state ?? 'unbound'),
        'data-bold': String(attrs.bold === true),
        'data-italic': String(attrs.italic === true),
        'data-underline': String(attrs.underline === true),
        ...(attrs.fontFamily ? { 'data-font-family': attrs.fontFamily } : {}),
        ...(attrs.fontSizePt ? { 'data-font-size-pt': String(attrs.fontSizePt) } : {}),
      }),
      `[[${String(attrs.tag ?? '')}]]`,
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(VariableFieldView)
  },

  addKeyboardShortcuts() {
    return {
      'Mod-b': ({ editor }) => toggleFieldFormat(editor, 'bold'),
      'Mod-i': ({ editor }) => toggleFieldFormat(editor, 'italic'),
      'Mod-u': ({ editor }) => toggleFieldFormat(editor, 'underline'),
      Escape: ({ editor }) => {
        const selection = editor.state.selection as unknown as {
          node?: { type: { name: string } }
          to: number
        }
        if (!selection.node) return false
        // Desseleciona a etiqueta e volta o cursor para o texto.
        return editor.chain().setTextSelection(selection.to).focus().run()
      },
    }
  },
})

export const RepresentationBlock = Node.create({
  name: CONDITIONAL_NODE,
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  parseHTML() {
    return [{ tag: 'div[data-representation-block]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-representation-block': '' }), CONDITIONAL_MODEL_TEXT]
  },

  addNodeView() {
    return ReactNodeViewRenderer(RepresentationBlockView)
  },
})

export const PageBreak = Node.create({
  name: PAGE_BREAK_NODE,
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  parseHTML() {
    return [{ tag: 'div[data-page-break]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-page-break': '' }), 'Quebra de página']
  },

  addNodeView() {
    return ReactNodeViewRenderer(PageBreakView)
  },
})

export const SignatureBlock = Node.create({
  name: SIGNATURE_NODE,
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      signer: { default: 'cliente' },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-signature-block]',
        getAttrs: (element) => {
          const signer = (element as HTMLElement).getAttribute('data-signer')
          return { signer: signer === 'advogado' || signer === 'responsavel' ? signer : 'cliente' }
        },
      },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-signature-block': '',
        'data-signer': String(node.attrs.signer ?? 'cliente'),
      }),
      `Assinatura: ${SIGNER_LABELS[(node.attrs.signer as Signer) ?? 'cliente'] ?? 'Cliente'}`,
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(SignatureBlockView)
  },
})

export const Table = Node.create({
  name: 'table',
  group: 'block',
  content: 'tableRow+',
  isolating: true,

  parseHTML() {
    return [{ tag: 'table' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['table', mergeAttributes(HTMLAttributes), ['tbody', 0]]
  },
})

export const TableRow = Node.create({
  name: 'tableRow',
  content: 'tableCell+',

  parseHTML() {
    return [{ tag: 'tr' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['tr', mergeAttributes(HTMLAttributes), 0]
  },
})

export const TableCell = Node.create({
  name: 'tableCell',
  content: 'paragraph+',
  isolating: true,

  addAttributes() {
    return {
      header: { default: false },
    }
  },

  parseHTML() {
    return [
      { tag: 'th', getAttrs: () => ({ header: true }) },
      { tag: 'td', getAttrs: () => ({ header: false }) },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    return [node.attrs.header ? 'th' : 'td', mergeAttributes(HTMLAttributes), 0]
  },
})

/** Fonte/tamanho do texto comum: mark textStyle { fontFamily, fontSizePt }. */
export const TextStyle = Mark.create({
  name: 'textStyle',

  addAttributes() {
    return {
      fontFamily: {
        default: null,
        parseHTML: (element) => element.style.fontFamily?.replace(/["']/g, '') || null,
        renderHTML: (attributes) =>
          attributes.fontFamily ? { style: `font-family: ${attributes.fontFamily}` } : {},
      },
      fontSizePt: {
        default: null,
        parseHTML: (element) => {
          const size = element.style.fontSize
          if (!size) return null
          const value = parseFloat(size)
          if (!Number.isFinite(value)) return null
          // Clipboard interno grava em pt; HTML externo pode vir em px.
          return Math.round((size.endsWith('px') ? value * 0.75 : value) * 10) / 10
        },
        renderHTML: (attributes) =>
          attributes.fontSizePt ? { style: `font-size: ${attributes.fontSizePt}pt` } : {},
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span', getAttrs: (element) => (element.style.fontFamily || element.style.fontSize ? {} : false) }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0]
  },
})

export interface ParagraphFormatAttrs {
  textAlign?: 'left' | 'center' | 'right' | 'justify' | null
  lineSpacing?: number | null
  spaceBeforePt?: number | null
  spaceAfterPt?: number | null
  firstLineIndent?: boolean
  stylePreset?: StylePreset | null
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    textAlign: {
      setTextAlign: (align: 'left' | 'center' | 'right' | 'justify') => ReturnType
    }
    paragraphFormat: {
      setParagraphFormat: (attrs: ParagraphFormatAttrs) => ReturnType
    }
  }
}

function parsePt(value: string): number | null {
  if (!value) return null
  const parsed = parseFloat(value)
  if (!Number.isFinite(parsed)) return null
  return Math.round((value.endsWith('px') ? parsed * 0.75 : parsed) * 10) / 10
}

/**
 * Formato de parágrafo/título sem pacote extra: alinhamento, espaçamento
 * entre linhas, espaço antes/depois (pt), recuo de primeira linha e
 * stylePreset. O recuo esquerdo da citação é derivado do preset.
 */
export const ParagraphFormat = Extension.create({
  name: 'paragraphFormat',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element) => element.style.textAlign || null,
            renderHTML: (attributes) =>
              attributes.textAlign ? { style: `text-align: ${attributes.textAlign}` } : {},
          },
          lineSpacing: {
            default: null,
            parseHTML: (element) => {
              const value = parseFloat(element.style.lineHeight)
              return Number.isFinite(value) && value > 0 ? value : null
            },
            renderHTML: (attributes) =>
              attributes.lineSpacing ? { style: `line-height: ${attributes.lineSpacing}` } : {},
          },
          spaceBeforePt: {
            default: null,
            parseHTML: (element) => parsePt(element.style.marginTop),
            renderHTML: (attributes) =>
              attributes.spaceBeforePt != null
                ? { style: `margin-top: ${attributes.spaceBeforePt}pt` }
                : {},
          },
          spaceAfterPt: {
            default: null,
            parseHTML: (element) => parsePt(element.style.marginBottom),
            renderHTML: (attributes) =>
              attributes.spaceAfterPt != null
                ? { style: `margin-bottom: ${attributes.spaceAfterPt}pt` }
                : {},
          },
          firstLineIndent: {
            default: false,
            parseHTML: (element) => parseFloat(element.style.textIndent) > 0,
            renderHTML: (attributes) =>
              attributes.firstLineIndent ? { style: 'text-indent: 1.25cm' } : {},
          },
          stylePreset: {
            default: null,
            parseHTML: (element) => {
              const preset = element.getAttribute('data-style-preset')
              return preset && preset in STYLE_PRESETS ? preset : null
            },
            renderHTML: (attributes) => {
              if (!attributes.stylePreset) return {}
              const indent = STYLE_PRESETS[attributes.stylePreset as StylePreset]?.indentLeftCm ?? 0
              return {
                'data-style-preset': attributes.stylePreset,
                ...(indent ? { style: `margin-left: ${indent}cm` } : {}),
              }
            },
          },
        },
      },
    ]
  },

  addCommands() {
    return {
      setTextAlign:
        (align) =>
        ({ commands }) => {
          const paragraph = commands.updateAttributes('paragraph', { textAlign: align })
          const heading = commands.updateAttributes('heading', { textAlign: align })
          return paragraph || heading
        },
      setParagraphFormat:
        (attrs) =>
        ({ commands }) => {
          const paragraph = commands.updateAttributes('paragraph', attrs)
          const heading = commands.updateAttributes('heading', attrs)
          return paragraph || heading
        },
    }
  },
})

/** Compatibilidade: o alinhamento agora faz parte do ParagraphFormat. */
export const TextAlign = ParagraphFormat

/** doc.attrs.page: margens/cabeçalho/rodapé/número de página (A4 fixo). */
export const PageSettingsExtension = Extension.create({
  name: 'pageSettings',

  addGlobalAttributes() {
    return [
      {
        types: ['doc'],
        attributes: {
          page: {
            default: null,
            rendered: false,
          },
        },
      },
    ]
  },
})
