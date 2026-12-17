'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { HeartHandshake, Inbox, Loader2, Search } from 'lucide-react'
import { isSupabaseConfigured } from '@/lib/supabase'
import { searchPeople } from '@/lib/clients'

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

const formatDocument = (value?: string | null) => {
  const digits = String(value || '').replace(/\D/g, '')
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (digits.length === 14) return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return value || ''
}
const initials = (name: string) =>
  name.trim().split(/\s+/).map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?'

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

  // Parceiros F1/F6: busca no servidor (sem carregar 1.000 cadastros com
  // CPF/e-mail). Qualquer pessoa serve, exceto parte contrária/testemunha.
  useEffect(() => {
    if (!isSupabaseConfigured) return
    const term = query.trim()
    if (term.length < 2) { setCandidates([]); return }
    let cancelled = false
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const people = await searchPeople(term, {
          roles: ['cliente', 'responsavel', 'indicador', 'fornecedor'],
          limit: 20,
        })
        if (!cancelled) {
          setCandidates(people.map(person => ({
            id: person.id,
            name: person.name,
            document: person.document,
          })))
        }
      } catch (error) {
        if (!cancelled) setCandidates([])
        console.error('Erro ao buscar responsáveis:', error)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 300)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [query])

  const excludedIds = useMemo(() => {
    const ids = new Set<number>()
    if (excludeId) ids.add(Number(excludeId))
    for (const id of excludeIds || []) {
      if (id) ids.add(Number(id))
    }
    return ids
  }, [excludeId, excludeIds])

  const results = useMemo(
    () => candidates.filter(candidate => !excludedIds.has(Number(candidate.id))).slice(0, 20),
    [candidates, excludedIds],
  )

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
          className="min-h-[44px] w-full rounded-xl border border-[#e3e8f2] bg-white py-2.5 pl-9 pr-3 text-sm md:min-h-0 text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
        />
        {loading && <Loader2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-blue-500" />}
      </div>

      {open && term.length >= 2 && (
        <div className="syn-scroll absolute left-0 right-0 z-30 mt-2 max-h-64 overflow-auto rounded-[18px] border border-[#e3e8f2] bg-white p-1.5 shadow-[0_18px_40px_rgba(20,35,70,.16)]">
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
                className="flex min-h-[44px] w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm text-slate-700 transition hover:bg-[#f6faff]"
              >
                <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-500 to-blue-600 text-xs font-extrabold text-white">
                  {initials(client.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-extrabold text-slate-800">{client.name}</span>
                  <span className="block truncate text-[11px] font-medium text-slate-400">
                    {[formatDocument(client.document), client.email].filter(Boolean).join(' · ') || 'Sem documento/e-mail'}
                  </span>
                </span>
                <span className="syn-pill hidden shrink-0 border border-violet-200 bg-violet-50 text-violet-700 min-[420px]:inline-flex">
                  <HeartHandshake size={12} /> Vincular
                </span>
              </button>
            ))
          ) : (
            <div className="flex flex-col items-center gap-2 px-4 py-4 sm:py-6 text-center">
              <span className="grid h-10 w-10 place-items-center rounded-full border border-dashed border-[#c9d8ee] bg-[#f6faff] text-blue-500">
                {loading ? <Loader2 size={17} className="animate-spin" /> : <Inbox size={17} />}
              </span>
              <p className="text-sm font-bold text-slate-700">
                {loading ? 'Buscando pessoas…' : 'Nenhuma pessoa encontrada'}
              </p>
              {!loading && (
                <p className="max-w-xs text-xs leading-relaxed text-slate-500">
                  Confira o nome ou documento — ou cadastre o responsável no formulário rápido.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
