'use client'

// Prévia ao vivo "Como fica": o modelo preenchido com o cliente de exemplo
// do cenário escolhido, na folha A4 com as margens/cabeçalho/rodapé/número
// de página do painel "Página". Pendência aparece como [FALTA: ...].

import React, { useMemo } from 'react'
import {
  buildPreview,
  pageSettingsFromDoc,
  type Bindings,
  type EditorNode,
  type ExampleScenario,
  type PageSettings,
  type PreviewBlock,
  type PreviewSegment,
} from './editor-model'

/** Escala da folha na tela: 1 cm ≈ 30 px (A4 ≈ 630 px de largura). */
const CM_PX = 30
const DEFAULT_FONT = '"Times New Roman", Times, serif'

function Segment({ segment }: { segment: PreviewSegment }) {
  const style: React.CSSProperties = {
    fontWeight: segment.bold ? 700 : undefined,
    fontStyle: segment.italic ? 'italic' : undefined,
    textDecoration: segment.underline ? 'underline' : undefined,
    fontFamily: segment.fontFamily,
    fontSize: segment.fontSizePt ? `${segment.fontSizePt}pt` : undefined,
    whiteSpace: segment.text.includes('\n') ? 'pre-wrap' : undefined,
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

function ParagraphBlock({ block, compact }: { block: PreviewBlock; compact?: boolean }) {
  const Tag = block.heading ? (`h${Math.min(block.heading, 3)}` as 'h1' | 'h2' | 'h3') : 'p'
  return (
    <Tag
      style={{
        textAlign: block.align,
        lineHeight: block.lineSpacing ?? 1.5,
        marginTop: block.spaceBeforePt != null ? `${block.spaceBeforePt}pt` : 0,
        marginBottom:
          block.spaceAfterPt != null ? `${block.spaceAfterPt}pt` : compact ? '2pt' : '6pt',
        textIndent: block.firstLineIndent ? `clamp(12px, 4vw, ${1.25 * CM_PX}px)` : undefined,
        marginLeft: block.indentLeftCm ? `clamp(0px, ${block.indentLeftCm * 8}vw, ${block.indentLeftCm * CM_PX}px)` : undefined,
        fontSize: block.heading ? (block.heading === 1 ? '14pt' : '13pt') : '12pt',
        fontWeight: block.heading ? 700 : undefined,
      }}
      className={
        'break-words text-slate-800 ' +
        (block.listItem ? 'pl-5 [text-indent:-1rem] before:content-["•_"]' : '')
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
}

function Block({ block }: { block: PreviewBlock }) {
  if (block.kind === 'table' && block.table) {
    return (
      <table className="my-3 w-full max-w-full border-collapse text-[11pt] text-slate-800 max-sm:table-fixed sm:text-[12pt]">
        <tbody>
          {block.table.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => {
                const CellTag = cell.header ? 'th' : 'td'
                return (
                  <CellTag
                    key={cellIndex}
                    className={
                      'ij-break border border-slate-400 px-1.5 py-1.5 align-top sm:px-2 ' +
                      (cell.header ? 'bg-slate-100 text-left font-bold' : '')
                    }
                  >
                    {cell.blocks.length === 0 ? (
                      <span className="text-slate-300">¶</span>
                    ) : (
                      cell.blocks.map((cellBlock, blockIndex) => (
                        <ParagraphBlock key={blockIndex} block={cellBlock} compact />
                      ))
                    )}
                  </CellTag>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    )
  }

  if (block.kind === 'signature' && block.signature) {
    const signature = block.signature
    return (
      <div className="mb-2 mt-10 w-full max-w-sm sm:w-3/5">
        <div className="border-t border-slate-800" />
        <p
          className={
            'm-0 mt-1.5 break-words text-[12pt] font-bold ' +
            (signature.missing ? 'text-rose-700' : 'text-slate-900')
          }
        >
          {signature.missing ? (
            <mark className="rounded bg-rose-100 px-1">{signature.name}</mark>
          ) : (
            signature.name
          )}
        </p>
        {signature.detail && <p className="ij-break m-0 text-[11pt] text-slate-700">{signature.detail}</p>}
        <p className="m-0 text-[10pt] uppercase tracking-wide text-slate-500">
          {signature.signerLabel}
        </p>
      </div>
    )
  }

  if (block.kind === 'pageBreak') return null

  return <ParagraphBlock block={block} />
}

function Sheet({
  page,
  pageNumber,
  blocks,
}: {
  page: PageSettings
  pageNumber: number
  blocks: PreviewBlock[]
}) {
  return (
    <div
      className="ij-break relative mx-auto min-h-[380px] w-full max-w-2xl rounded-md border border-slate-200 bg-white shadow-[0_18px_40px_-24px_rgba(15,23,42,.35)] sm:min-h-[560px]"
      style={{
        fontFamily: DEFAULT_FONT,
        // Mesma margem proporcional do editor: desktop = cm da página,
        // celular encolhe para a prévia continuar legível.
        paddingTop: `clamp(20px, 6vw, ${page.marginTopCm * CM_PX}px)`,
        paddingRight: `clamp(14px, 6vw, ${page.marginRightCm * CM_PX}px)`,
        paddingBottom: `clamp(20px, 6vw, ${page.marginBottomCm * CM_PX}px)`,
        paddingLeft: `clamp(14px, 6vw, ${page.marginLeftCm * CM_PX}px)`,
      }}
    >
      {page.headerText.trim() && (
        <p
          className="absolute inset-x-0 m-0 break-words px-4 text-center text-[10pt] text-slate-500"
          style={{ top: `clamp(6px, 3vw, ${Math.max(10, (page.marginTopCm * CM_PX) / 2 - 8)}px)` }}
        >
          {page.headerText}
        </p>
      )}
      {blocks.length === 0 ? (
        <p className="text-sm text-slate-400">Nada para mostrar ainda. Escreva o texto do modelo.</p>
      ) : (
        blocks.map((block, index) => <Block key={index} block={block} />)
      )}
      {(page.footerText.trim() || page.showPageNumber) && (
        <div
          className="absolute inset-x-0 break-words px-4 text-center text-[10pt] text-slate-500"
          style={{ bottom: `clamp(6px, 3vw, ${Math.max(10, (page.marginBottomCm * CM_PX) / 2 - 8)}px)` }}
        >
          {page.footerText.trim() && <p className="m-0">{page.footerText}</p>}
          {page.showPageNumber && <p className="m-0">{pageNumber}</p>}
        </div>
      )}
    </div>
  )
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
  const page = useMemo(() => pageSettingsFromDoc(doc), [doc])

  // Quebra de página separa folhas, cada uma com cabeçalho/rodapé/número.
  const sheets = useMemo(() => {
    const result: PreviewBlock[][] = [[]]
    for (const block of blocks) {
      if (block.kind === 'pageBreak') result.push([])
      else result[result.length - 1].push(block)
    }
    return result
  }, [blocks])

  return (
    <div>
      <div className="space-y-4 sm:space-y-5">
        {sheets.map((sheetBlocks, index) => (
          <Sheet key={index} page={page} pageNumber={index + 1} blocks={sheetBlocks} />
        ))}
      </div>
      <p className="mx-auto mt-4 max-w-2xl text-[10.5px] leading-snug text-slate-400">
        Prévia com cliente de exemplo (fictício), em folha A4 com as margens do painel “Página”. Os
        valores em azul vêm do cadastro; em vermelho, o que falta vincular ou preencher.
      </p>
    </div>
  )
}
