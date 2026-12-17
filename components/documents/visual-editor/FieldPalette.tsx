'use client'

// Paleta "Inserir campo": busca por nome comum/sinônimo (endereço, oab, cpf),
// categorias do catálogo oficial e valor de exemplo de cada campo — o usuário
// vê o que vai ficar no documento antes de inserir.

import React, { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { searchFields, type EditorField } from './field-catalog'
import { exampleContext, type ExampleScenario } from './editor-model'

interface FieldPaletteProps {
  scenario: ExampleScenario
  /** 'insert' insere no cursor; 'replace' troca o campo selecionado; 'bind' vincula a etiqueta pendente. */
  mode: 'insert' | 'replace' | 'bind'
  onPick: (field: EditorField) => void
  onInsertFixed: () => void
  onInsertManual: () => void
  onInsertConditional: () => void
}

const MODE_HINT: Record<FieldPaletteProps['mode'], string> = {
  insert: 'Clique num campo para inserir onde está o cursor.',
  replace: 'Clique num campo para trocar o campo selecionado.',
  bind: 'Clique num campo para vincular a etiqueta pendente.',
}

export function FieldPalette({
  scenario,
  mode,
  onPick,
  onInsertFixed,
  onInsertManual,
  onInsertConditional,
}: FieldPaletteProps) {
  const [query, setQuery] = useState('')
  const fields = useMemo(() => searchFields(query), [query])
  const context = useMemo(() => exampleContext(scenario), [scenario])

  const byCategory = useMemo(() => {
    const groups = new Map<string, EditorField[]>()
    for (const field of fields) {
      const list = groups.get(field.category) ?? []
      list.push(field)
      groups.set(field.category, list)
    }
    return [...groups.entries()]
  }, [fields])

  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <p className="m-0 text-[11px] leading-snug text-slate-500">{MODE_HINT[mode]}</p>

      <div className="relative mt-2">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar: endereço, oab, cpf, mãe..."
          aria-label="Buscar campo"
          className="min-h-11 w-full rounded-xl border border-[#e3e8f2] bg-white py-2.5 pl-9 pr-3 text-base sm:text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
        />
      </div>

      <div className="mt-3 grid grid-cols-1 gap-1.5">
        <button
          type="button"
          onClick={onInsertConditional}
          className="min-h-11 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2.5 text-left text-xs font-bold text-teal-800 transition hover:bg-teal-100"
        >
          Trecho condicional: se menor, responsável assina
          <span className="block font-normal text-teal-700">
            Qualificação e assinatura do responsável; some se o cliente for maior.
          </span>
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onInsertFixed}
            className="min-h-11 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-left text-xs font-bold text-violet-800 transition hover:bg-violet-100"
          >
            Texto fixo
            <span className="block font-normal text-violet-700">Sempre o mesmo texto.</span>
          </button>
          <button
            type="button"
            onClick={onInsertManual}
            className="min-h-11 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-left text-xs font-bold text-amber-800 transition hover:bg-amber-100"
          >
            Perguntar ao gerar
            <span className="block font-normal text-amber-700">Valor digitado na hora.</span>
          </button>
        </div>
        <p className="m-0 text-[10.5px] leading-snug text-slate-400">
          Texto fixo e perguntar ao gerar ficam no rascunho deste navegador: a rota atual de versões ainda não
          grava esse tipo de vínculo no servidor.
        </p>
      </div>

      <div className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        {byCategory.length === 0 && (
          <p className="text-sm text-slate-500">Nenhum campo encontrado para “{query}”.</p>
        )}
        {byCategory.map(([category, categoryFields]) => (
          <div key={category}>
            <p className="m-0 mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              {category}
            </p>
            <div className="grid grid-cols-1 gap-1 min-[420px]:grid-cols-2">
              {categoryFields.map((field) => (
                <button
                  key={field.sourceKey}
                  type="button"
                  onClick={() => onPick(field)}
                  className="min-h-11 w-full min-w-0 rounded-lg border border-slate-100 bg-white px-2.5 py-2 sm:px-3 sm:py-2.5 text-left transition hover:border-blue-300 hover:bg-blue-50/60"
                >
                  <span className="block break-words text-[13px] font-semibold text-slate-800">{field.label}</span>
                  <span className="block break-words text-[11px] text-slate-500">
                    No documento fica: {context[field.sourceKey] || field.example || '—'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
