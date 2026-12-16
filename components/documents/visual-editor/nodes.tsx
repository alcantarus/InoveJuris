'use client'

// Nós customizados do Editor Visual (Tiptap):
// - variableField: etiqueta de variável atômica e clicável. Clicar seleciona
//   a etiqueta inteira; Delete/Backspace exclui inteira; Ctrl+Z desfaz
//   (histórico do StarterKit). Formatação N/I/S fica nos attrs da etiqueta
//   (e/ou marks, quando aplicada a uma seleção maior) e reflete na prévia.
// - representationBlock: bloco condicional "se menor" (átomo de bloco).
// - TextAlign: alinhamento de parágrafo/título (a extensão oficial
//   @tiptap/extension-text-align não é dependência do projeto).

import React from 'react'
import { Extension, Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { CONDITIONAL_MODEL_TEXT, CONDITIONAL_NODE, FIELD_NODE } from './editor-model'

export type FieldChipState = 'bound' | 'unbound' | 'fixed' | 'manual'

export interface FieldAttrs {
  tag: string
  label: string
  example: string
  state: FieldChipState
  bold: boolean
  italic: boolean
  underline: boolean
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
          'mx-0.5 inline-flex max-w-full cursor-pointer items-baseline gap-1 rounded-md border px-1.5 py-px align-baseline text-[0.92em] leading-snug transition ' +
          CHIP_STYLES[attrs.state] +
          (selected ? ' ring-2 ring-blue-500 ring-offset-1' : ' hover:brightness-95')
        }
        style={{
          fontWeight: bold ? 700 : 600,
          fontStyle: italic ? 'italic' : 'normal',
          textDecoration: underline ? 'underline' : 'none',
        }}
      >
        <span className="truncate">{attrs.label}</span>
        {attrs.state === 'unbound' && <span aria-hidden="true">⚠</span>}
      </button>
    </NodeViewWrapper>
  )
}

function RepresentationBlockView({ selected, editor, getPos }: NodeViewProps) {
  return (
    <NodeViewWrapper
      className={
        'my-3 rounded-xl border-2 border-dashed px-4 py-3 ' +
        (selected ? 'border-blue-500 bg-blue-50/60' : 'border-teal-300 bg-teal-50/60')
      }
    >
      <div className="flex items-start gap-3" contentEditable={false}>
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
          className="shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-500 hover:text-rose-600"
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
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-variable-field]' }]
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-variable-field': '',
        'data-tag': String(node.attrs.tag ?? ''),
      }),
      `[[${String(node.attrs.tag ?? '')}]]`,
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

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    textAlign: {
      setTextAlign: (align: 'left' | 'center' | 'right' | 'justify') => ReturnType
    }
  }
}

/** Alinhamento de parágrafo/título sem depender de pacote extra. */
export const TextAlign = Extension.create({
  name: 'textAlign',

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
        },
      },
    ]
  },

  addCommands() {
    return {
      setTextAlign:
        (align) =>
        ({ commands }) =>
          commands.updateAttributes('paragraph', { textAlign: align }) ||
          commands.updateAttributes('heading', { textAlign: align }),
    }
  },
})
