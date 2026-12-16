'use client'

// Prévia ao vivo "Como fica": o modelo preenchido com o cliente de exemplo
// do cenário escolhido. Pendência aparece como [FALTA: ...] em destaque.

import React, { useMemo } from 'react'
import {
  buildPreview,
  type Bindings,
  type EditorNode,
  type ExampleScenario,
  type PreviewSegment,
} from './editor-model'

function Segment({ segment }: { segment: PreviewSegment }) {
  const style: React.CSSProperties = {
    fontWeight: segment.bold ? 700 : undefined,
    fontStyle: segment.italic ? 'italic' : undefined,
    textDecoration: segment.underline ? 'underline' : undefined,
  }
  if (segment.kind === 'missing') {
    return (
      <mark className="rounded bg-rose-100 px-1 font-semibold text-rose-700" style={style}>
        {segment.text}
      </mark>
    )
  }
  if (segment.kind === 'manual') {
    return (
      <mark className="rounded bg-amber-100 px-1 text-amber-800" style={style}>
        {segment.text}
      </mark>
    )
  }
  if (segment.kind === 'field') {
    return (
      <span className="rounded bg-blue-50 px-0.5 text-blue-900" style={style}>
        {segment.text}
      </span>
    )
  }
  return <span style={style}>{segment.text}</span>
}

export function TemplatePreview({
  doc,
  bindings,
  scenario,
}: {
  doc: EditorNode
  bindings: Bindings
  scenario: ExampleScenario
}) {
  const blocks = useMemo(() => buildPreview(doc, bindings, scenario), [doc, bindings, scenario])

  return (
    <div className="mx-auto min-h-[420px] w-full max-w-2xl rounded-md border border-slate-200 bg-white px-9 py-10 shadow-[0_18px_40px_-24px_rgba(15,23,42,.35)]">
      {blocks.length === 0 ? (
        <p className="text-sm text-slate-400">Nada para mostrar ainda. Escreva o texto do modelo.</p>
      ) : (
        blocks.map((block, index) => {
          const Tag = block.heading ? (`h${Math.min(block.heading, 3)}` as 'h1' | 'h2' | 'h3') : 'p'
          return (
            <Tag
              key={index}
              style={{ textAlign: block.align }}
              className={
                block.heading
                  ? 'mb-3 font-serif font-bold text-slate-900 ' + (block.heading === 1 ? 'text-lg' : 'text-base')
                  : 'mb-2.5 font-serif text-[13.5px] leading-relaxed text-slate-800' +
                    (block.listItem ? ' pl-5 [text-indent:-1rem] before:content-["•_"]' : '')
              }
            >
              {block.segments.length === 0 ? (
                <span className="text-slate-300">¶</span>
              ) : (
                block.segments.map((segment, segmentIndex) => (
                  <Segment key={segmentIndex} segment={segment} />
                ))
              )}
            </Tag>
          )
        })
      )}
      <p className="mt-8 border-t border-slate-100 pt-3 text-[10.5px] leading-snug text-slate-400">
        Prévia com cliente de exemplo (fictício). Os valores em azul vêm do cadastro; em vermelho, o que falta
        vincular ou preencher.
      </p>
    </div>
  )
}
