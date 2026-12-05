'use client'

import { useEffect } from 'react'

/**
 * Camada visual SYNAPSE: adiciona o glyph colorido padrao aos botoes de acao
 * de todo o sistema (paginas e modais), sem alterar comportamento, texto ou
 * handlers. Botoes que ja possuem icone proprio nao sao alterados.
 */

type GlyphRule = {
  match: RegExp
  glyph: string
  color: string
  bg: string
}

const RULES: GlyphRule[] = [
  { match: /^(novo|nova|adicionar novo|cadastrar)\b/i, glyph: '+', color: '#7c5cff', bg: '#f2eeff' },
  { match: /^(salvar|criar contrato|confirmar|aplicar)\b/i, glyph: '✓', color: '#16a34a', bg: '#eaf8ef' },
  { match: /^(cancelar|fechar|voltar)\b/i, glyph: '✕', color: '#64748b', bg: '#f1f5f9' },
  { match: /^(imprimir)\b/i, glyph: '⎙', color: '#475569', bg: '#f1f5f9' },
  { match: /^(exportar)\b/i, glyph: '↗', color: '#7c5cff', bg: '#f3f0ff' },
  { match: /^(excluir|remover|deletar)\b/i, glyph: '✕', color: '#ef4444', bg: '#fff0f2' },
  { match: /^(alterar|editar)\b/i, glyph: '✎', color: '#3b82f6', bg: '#e8efff' },
  { match: /^(receber|baixar t[íi]tulo)\b/i, glyph: '$', color: '#16a34a', bg: '#eaf8ef' },
  { match: /^(estornar)\b/i, glyph: '↶', color: '#d97706', bg: '#fff7e6' },
  { match: /^(prorrogar)\b/i, glyph: '◷', color: '#d97706', bg: '#fff7e6' },
  { match: /^(concluir)\b/i, glyph: '✓', color: '#16a34a', bg: '#eaf8ef' },
  { match: /^(triar)\b/i, glyph: '▣', color: '#2563eb', bg: '#edf5ff' },
  { match: /^(sincronizar)\b/i, glyph: '⟳', color: '#0891b2', bg: '#ecfbff' },
  { match: /^(filtrar)\b/i, glyph: '⚑', color: '#64748b', bg: '#f1f5f9' },
  { match: /^(buscar)\b/i, glyph: '⌕', color: '#64748b', bg: '#f1f5f9' },
  { match: /^(gerar)\b/i, glyph: '▤', color: '#7c5cff', bg: '#f3f0ff' },
  { match: /^(solicitar)\b/i, glyph: '➤', color: '#0891b2', bg: '#eafbff' },
]

const GLYPH_ATTR = 'data-synapse-glyph'

function decorate(el: HTMLElement) {
  const text = (el.textContent || '').trim()
  if (!text || text.length > 40) return
  if (el.querySelector(`[${GLYPH_ATTR}]`)) return
  if (el.querySelector('svg, img, i[class*="lucide"]')) return

  const rule = RULES.find((r) => r.match.test(text))
  if (!rule) return

  const glyph = document.createElement('span')
  glyph.setAttribute(GLYPH_ATTR, '')
  glyph.setAttribute('aria-hidden', 'true')
  glyph.textContent = rule.glyph
  glyph.style.cssText = [
    'display:inline-grid',
    'place-items:center',
    'width:18px',
    'height:18px',
    'flex:0 0 18px',
    'border-radius:6px',
    'font-size:11px',
    'font-weight:800',
    'line-height:1',
    `background:${rule.bg}`,
    `color:${rule.color}`,
    'margin-right:2px',
  ].join(';')

  el.insertBefore(glyph, el.firstChild)
}

function sweep() {
  const roots: ParentNode[] = [document]
  roots.forEach((root) => {
    root.querySelectorAll<HTMLElement>('button, [role="button"]').forEach((el) => {
      // Nao decora elementos do menu lateral nem icon-only.
      if (el.closest('aside')) return
      if (!(el.textContent || '').trim()) return
      decorate(el)
    })
  })
}

export function SynapseGlyphs() {
  useEffect(() => {
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        sweep()
      })
    }
    schedule()
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  return null
}
