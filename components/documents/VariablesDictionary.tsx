'use client'

// Catálogo de campos dos modelos — substitui o dicionário antigo de 56
// variáveis (lib/document-variables.ts), que prometia campos que o motor
// não entregava. A fonte agora é o catálogo oficial do motor (72 variáveis)
// + responsável/representação, a mesma do Editor Visual. No editor, o campo
// é inserido pela paleta "Inserir campo"; aqui é só consulta/cópia da
// etiqueta para quem ainda monta o modelo no Word.

import React, { useMemo, useState } from 'react'
import { Search, Copy, Check, BookOpen } from 'lucide-react'
import { Drawer } from '@/components/ui/Drawer'
import { BTN_ICON } from '@/lib/button-styles'
import { searchFields } from './visual-editor/field-catalog'

interface VariablesDictionaryProps {
  isOpen: boolean
  onClose: () => void
}

export function VariablesDictionary({ isOpen, onClose }: VariablesDictionaryProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [copiedTag, setCopiedTag] = useState<string | null>(null)

  const fields = useMemo(() => searchFields(searchTerm), [searchTerm])
  const byCategory = useMemo(() => {
    const groups = new Map<string, typeof fields>()
    for (const field of fields) {
      const list = groups.get(field.category) ?? []
      list.push(field)
      groups.set(field.category, list)
    }
    return [...groups.entries()]
  }, [fields])

  const handleCopy = (sourceKey: string) => {
    navigator.clipboard.writeText(`[[${sourceKey}]]`)
    setCopiedTag(sourceKey)
    setTimeout(() => setCopiedTag(null), 2000)
  }

  return (
    <Drawer isOpen={isOpen} onClose={onClose} title="Campos dos modelos" width="w-full max-w-md md:max-w-lg">
      <div className="space-y-4 sm:space-y-6 pb-20">
        <div className="flex gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-800">
          <BookOpen className="mt-0.5 shrink-0" size={18} />
          <div>
            <p className="mb-1 font-medium">Como usar:</p>
            <p className="m-0 opacity-90">
              No Editor Visual, insira o campo pela paleta “Inserir campo” — sem decorar etiqueta. Se for montar
              no Word, copie a etiqueta abaixo (ex.: <code>{'[[clients.name]]'}</code>) e cole no documento; ao
              enviar o arquivo, o editor vincula sozinho.
            </p>
          </div>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            type="text"
            placeholder="Buscar campo (ex: endereço, oab, cpf, mãe...)"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            className="w-full rounded-xl border border-[#e3e8f2] bg-white py-3 pl-10 pr-4 text-base sm:text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
          />
        </div>

        {byCategory.length === 0 ? (
          <div className="py-6 sm:py-12 text-center text-slate-500">
            <p>Nenhum campo encontrado para “{searchTerm}”</p>
          </div>
        ) : (
          byCategory.map(([category, categoryFields]) => (
            <div key={category} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <p className="m-0 border-b border-slate-100 bg-slate-50 px-4 py-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                {category}
              </p>
              <div className="divide-y divide-slate-100">
                {categoryFields.map((field) => (
                  <div key={field.sourceKey} className="group flex items-start justify-between gap-3 p-3 hover:bg-slate-50 sm:gap-4 sm:p-4">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <span className="ij-break font-medium text-slate-900">{field.label}</span>
                        <code className="break-all rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-600">
                          {`[[${field.sourceKey}]]`}
                        </code>
                      </div>
                      <p className="ij-break m-0 text-xs text-slate-500">No documento fica: {field.example}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(field.sourceKey)}
                      className={
                        BTN_ICON +
                        ' grid min-h-11 min-w-11 shrink-0 place-items-center' +
                        (copiedTag === field.sourceKey
                          ? ' bg-emerald-100 text-emerald-700'
                          : ' opacity-100 focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100')
                      }
                      title="Copiar etiqueta"
                    >
                      {copiedTag === field.sourceKey ? <Check size={16} /> : <Copy size={16} />}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </Drawer>
  )
}
