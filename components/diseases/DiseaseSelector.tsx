'use client'

import React, { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { X, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { rpcScoped } from '@/lib/rpc-scope'

interface Disease {
  id: string
  cid_code: string
  description: string
}

interface DiseaseSelectorProps {
  selectedDiseases: Disease[]
  onDiseaseSelect: (disease: Disease) => void
  onDiseaseRemove: (diseaseId: string) => void
}

export function DiseaseSelector({ selectedDiseases, onDiseaseSelect, onDiseaseRemove }: DiseaseSelectorProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [suggestions, setSuggestions] = useState<Disease[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  useEffect(() => {
    if (searchTerm.length <= 1) {
      return
    }

    let cancelled = false
    const timer = setTimeout(async () => {
      const { data, error } = await rpcScoped(supabase, 'search_diseases',
        { p_term: searchTerm, p_limit: 5 },
        { p_environment: getAppEnv(), p_organization_id: getSessionOrganizationId() })
      if (!cancelled) {
        setSearchError(error ? (error.message || 'Erro ao buscar doenças.') : null)
        setSuggestions(data || [])
        setIsOpen(true)
      }
    }, 300)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [searchTerm])

  return (
    <div className="relative w-full">
      <div className="flex flex-wrap gap-2 mb-2">
        {selectedDiseases.map((disease) => (
          <span key={disease.id} className="flex max-w-full items-center gap-1 break-words bg-blue-100 text-blue-800 pl-2.5 pr-0.5 py-0.5 rounded-md text-sm md:py-1 md:pr-1">
            {disease.cid_code} - {disease.description}
            <button onClick={() => onDiseaseRemove(disease.id)} className="grid h-11 w-11 shrink-0 place-items-center rounded-md hover:text-blue-900 md:h-8 md:w-8" aria-label="Remover doença">
              <X size={14} />
            </button>
          </span>
        ))}
      </div>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
        <input
          type="text"
          className="min-h-[44px] w-full min-w-0 pl-10 pr-4 py-2 border border-slate-300 rounded-lg md:min-h-0 focus:ring-2 focus:ring-blue-500 outline-none"
          placeholder="Buscar doença por CID ou descrição..."
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value)
            if (e.target.value.length <= 1) {
              setSuggestions([])
              setIsOpen(false)
            }
          }}
        />
        {searchError && isOpen && (
          <div className="absolute z-10 w-full bg-white border border-red-200 rounded-lg shadow-lg mt-1 px-4 py-2 text-sm text-red-600">Não foi possível buscar: {searchError}</div>
        )}
        {isOpen && suggestions.length > 0 && (
          <ul className="absolute z-10 mt-1 max-h-[min(15rem,calc(100dvh-10rem))] w-full overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white shadow-lg">
            {suggestions.map((disease) => (
              <li
                key={disease.id}
                className="flex min-h-[44px] cursor-pointer items-center break-words px-4 py-2 text-sm hover:bg-slate-100"
                onClick={() => {
                  onDiseaseSelect(disease)
                  setSearchTerm('')
                  setIsOpen(false)
                }}
              >
                {disease.cid_code} - {disease.description}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
