'use client'

import React, { useEffect, useState } from 'react'
import PizZip from 'pizzip'
import { Download, FileText, X } from 'lucide-react'
import { BTN_PRIMARY } from '@/lib/button-styles'

export interface PreviewFile {
  blob: Blob
  fileName: string
}

interface Run {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
}

interface Block {
  align: 'left' | 'center' | 'right' | 'justify'
  runs: Run[]
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

/** Converte o corpo do DOCX em blocos formatados (sem imagens/cabecalhos). */
export function parseDocxXml(xml: string): Block[] {
  const blocks: Block[] = []
  const paragraphs = xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? []

  for (const paragraph of paragraphs) {
    const alignMatch = paragraph.match(/<w:jc w:val="(left|center|right|both|justify)"/)
    const align = alignMatch
      ? alignMatch[1] === 'both'
        ? 'justify'
        : (alignMatch[1] as Block['align'])
      : 'left'

    const runs: Run[] = []
    const runMatches = paragraph.match(/<w:r[ >][\s\S]*?<\/w:r>/g) ?? []

    for (const run of runMatches) {
      const text = [...run.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)]
        .map((match) => decodeXml(match[1]))
        .join('')
      if (!text) continue

      runs.push({
        text,
        bold: /<w:b\s*\/>|<w:b [^>]*\/>/.test(run),
        italic: /<w:i\s*\/>|<w:i [^>]*\/>/.test(run),
        underline: /<w:u [^>]*\/>/.test(run),
      })
    }

    if (runs.length > 0) blocks.push({ align, runs })
  }

  return blocks
}

/** Destaca pendências ([FALTA: ...] e etiquetas [[...]] não preenchidas) na prévia. */
function highlightPending(text: string): React.ReactNode {
  const parts = text.split(/(\[FALTA:[^\]]*\]|\[\[[^\]]+\]\])/g)
  if (parts.length === 1) return text
  return parts.map((part, index) =>
    /^\[FALTA:/.test(part) || /^\[\[/.test(part) ? (
      <mark key={index} className="rounded bg-rose-100 px-1 font-semibold text-rose-700">{part}</mark>
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    )
  )
}

export function DocumentPreviewModal({
  file,
  onClose,
  missingTags,
}: {
  file: PreviewFile | null
  onClose: () => void
  /** Etiquetas que ficaram sem valor na geração (X-Missing-Tags). */
  missingTags?: string[]
}) {
  const [blocks, setBlocks] = useState<Block[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setBlocks([])
    setError('')
    if (!file) return

    file.blob
      .arrayBuffer()
      .then((buffer) => {
        const xml = new PizZip(buffer).file('word/document.xml')?.asText()
        if (!xml) throw new Error('Conteudo do documento nao encontrado.')
        if (alive) setBlocks(parseDocxXml(xml))
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'Falha ao ler o documento.')
      })

    return () => { alive = false }
  }, [file])

  if (!file) return null

  function download() {
    if (!file) return
    const url = URL.createObjectURL(file.blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = file.fileName
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Previa do documento">
      <div className="absolute inset-0 bg-slate-900/45 backdrop-blur-sm" onClick={onClose} />

      <div className="relative flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl sm:max-h-[90dvh] sm:rounded-2xl border border-white/40 bg-slate-50 shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[#e3eeff] text-[#2563eb]">
            <FileText size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="m-0 text-sm font-bold text-slate-900">Previa do documento</h3>
            <p className="m-0 truncate text-[11px] text-slate-500">{file.fileName}</p>
          </div>
          <button type="button" onClick={onClose} className="ml-auto grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 md:h-10 md:w-10" title="Fechar">
            <X size={17} />
          </button>
        </div>

        {missingTags && missingTags.length > 0 && (
          <p className="m-0 break-words border-b border-rose-200 bg-rose-50 px-4 py-2.5 sm:px-5 text-xs font-semibold text-rose-700">
            Documento gerado, mas sem valor para: {missingTags.join(', ')}. Confira o cadastro antes de assinar.
          </p>
        )}

        <div className="flex-1 overflow-auto p-3 sm:p-5">
          <div className="mx-auto min-h-[320px] w-full max-w-2xl break-words rounded-md border border-slate-200 bg-white ij-break px-4 py-5 sm:min-h-[420px] sm:px-9 sm:py-10 shadow-[0_18px_40px_-24px_rgba(15,23,42,.35)]">
            {error ? (
              <p className="text-sm text-rose-600">{error}</p>
            ) : blocks.length === 0 ? (
              <p className="text-sm text-slate-400">Lendo o documento...</p>
            ) : (
              blocks.map((block, index) => (
                <p
                  key={index}
                  style={{ textAlign: block.align }}
                  className="mb-2.5 font-serif text-[13px] leading-relaxed text-slate-800"
                >
                  {block.runs.map((run, runIndex) => {
                    const highlighted = highlightPending(run.text)
                    const content = run.bold ? <strong>{highlighted}</strong> : highlighted
                    const withItalic = run.italic ? <em>{content}</em> : content
                    return run.underline ? <u key={runIndex}>{withItalic}</u> : <React.Fragment key={runIndex}>{withItalic}</React.Fragment>
                  })}
                </p>
              ))
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-5 sm:py-3">
          <p className="m-0 w-full text-[10.5px] leading-snug text-slate-500 sm:mr-auto sm:w-auto sm:max-w-[420px]">
            Previa do conteudo. Layout de pagina, imagens e cabecalhos sao preservados apenas no DOCX final.
          </p>
          <button type="button" onClick={onClose} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 sm:min-h-0 sm:flex-none">
            Fechar
          </button>
          <button type="button" onClick={download} className={BTN_PRIMARY + ' min-h-11 flex-1 text-xs sm:min-h-0 sm:flex-none'}>
            <Download size={14} /> Baixar DOCX
          </button>
        </div>
      </div>
    </div>
  )
}
