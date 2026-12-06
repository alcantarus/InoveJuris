'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Search, UserCheck } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { removeAccents } from '@/lib/utils'

export interface GuardianCandidate {
  id: number
  name: string
  document: string | null
  email?: string | null
}

interface GuardianPickerProps {
  excludeId?: number | null
  excludeIds?: Array<number | null | undefined>
  initialQuery?: string
  placeholder?: string
  onSelect: (candidate: GuardianCandidate) => void
}

/** Busca clientes do mesmo ambiente para vincular como responsável legal. */
export function GuardianPicker({
  excludeId,
  excludeIds,
  initialQuery = '',
  placeholder = 'Buscar por nome, CPF/CNPJ ou e-mail...',
  onSelect,
}: GuardianPickerProps) {
  const [query, setQuery] = useState(initialQuery)
  const [candidates, setCandidates] = useState<GuardianCandidate[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setQuery(initialQuery)
  }, [initialQuery])

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  // Carrega os clientes uma única vez e filtra localmente: assim a busca
  // funciona com CPF/CNPJ formatado ou apenas dígitos, e também por e-mail.
  useEffect(() => {
    if (!isSupabaseConfigured) return
    let cancelled = false

    async function loadCandidates() {
      setLoading(true)
      try {
        const { data, error } = await supabase
          .from('clients')
          .select('id, name, document, email')
          .eq('environment', getAppEnv())
          .order('name')
          .limit(1000)
        if (error) throw error
        if (!cancelled) setCandidates((data || []) as GuardianCandidate[])
      } catch (error) {
        if (!cancelled) setCandidates([])
        console.error('Erro ao carregar clientes para vínculo:', error)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadCandidates()
    return () => {
      cancelled = true
    }
  }, [])

  const excludedIds = useMemo(() => {
    const ids = new Set<number>()
    if (excludeId) ids.add(Number(excludeId))
    for (const id of excludeIds || []) {
      if (id) ids.add(Number(id))
    }
    return ids
  }, [excludeId, excludeIds])

  const results = useMemo(() => {
    const term = query.trim()
    if (term.length < 2) return []
    const normalized = removeAccents(term).toLowerCase()
    const digits = term.replace(/\D/g, '')

    return candidates
      .filter(candidate => {
        if (excludedIds.has(Number(candidate.id))) return false
        const name = removeAccents(candidate.name || '').toLowerCase()
        const email = removeAccents(candidate.email || '').toLowerCase()
        const document = candidate.document || ''
        const documentDigits = document.replace(/\D/g, '')
        return (
          name.includes(normalized) ||
          email.includes(normalized) ||
          document.toLowerCase().includes(normalized) ||
          (digits.length >= 2 && documentDigits.includes(digits))
        )
      })
      .slice(0, 20)
  }, [candidates, excludedIds, query])

  const term = query.trim()

  return (
    <div ref={wrapperRef} className="relative">
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={event => {
            setQuery(event.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          className="w-full rounded-xl border border-[#e3e8f2] bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
        />
        {loading && <Loader2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-blue-500" />}
      </div>

      {open && term.length >= 2 && (
        <div className="absolute z-30 left-0 right-0 mt-1 max-h-56 overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg">
          {results.length > 0 ? (
            results.map(client => (
              <button
                key={client.id}
                type="button"
                onClick={() => {
                  onSelect(client)
                  setOpen(false)
                  setQuery('')
                }}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-blue-50"
              >
                <UserCheck size={15} className="shrink-0 text-blue-500" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{client.name}</span>
                  {client.email && <span className="block truncate text-[11px] text-slate-400">{client.email}</span>}
                </span>
                {client.document && (
                  <span className="shrink-0 font-mono text-xs text-slate-400">{client.document}</span>
                )}
              </button>
            ))
          ) : (
            <div className="px-3 py-3 text-sm text-slate-500">
              {loading ? 'Carregando clientes...' : 'Nenhum cliente encontrado.'}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
