'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Search, FileText, User, Briefcase, DollarSign, Loader2, Scale } from 'lucide-react'
import { motion, AnimatePresence } from 'motion/react'
import { supabase } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { rpcScoped } from '@/lib/rpc-scope'

export function GlobalSearch() {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setIsOpen(prev => !prev)
      }
      if (e.key === 'Escape') {
        setIsOpen(false)
      }
    }
    const handleOpen = () => setIsOpen(true)
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('open-global-search', handleOpen)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('open-global-search', handleOpen)
    }
  }, [])

  useEffect(() => {
    if (query.length < 3) return

    const fetchResults = async () => {
      setLoading(true)
      try {
        // Buscar todos os resultados usando o RPC accent-insensitive
        const { data, error } = await rpcScoped(supabase, 'search_all', {
          p_term: query,
          p_environment: getAppEnv()
        }, { p_organization_id: getSessionOrganizationId() })
        
        if (error) throw error
        
        setResults(data || [])
      } catch (error) {
        console.error('Error fetching search results:', error)
      } finally {
        setLoading(false)
      }
    }

    const timer = setTimeout(fetchResults, 300)
    return () => clearTimeout(timer)
  }, [query])

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-start justify-center pt-20"
          onClick={() => setIsOpen(false)}
        >
          <motion.div 
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center px-4 border-b border-slate-100">
              <Search className="text-slate-400" size={20} />
              <input 
                autoFocus
                type="text"
                className="w-full px-4 py-4 outline-none text-slate-900 placeholder:text-slate-400"
                placeholder="Buscar clientes, processos..."
                value={query}
                onChange={e => {
                  const val = e.target.value
                  setQuery(val)
                  if (val.length < 3) {
                    setResults([])
                  }
                }}
              />
              {loading && <Loader2 className="animate-spin text-blue-600" size={20} />}
            </div>
            <div className="p-2 max-h-96 overflow-y-auto">
              {results.length === 0 && query.length >= 3 && !loading && (
                <div className="px-3 py-3 text-sm text-slate-500 text-center">Nenhum resultado encontrado.</div>
              )}
              {results.map((result, index) => (
                <button 
                  key={index}
                  onClick={() => {
                    router.push(result.link)
                    setIsOpen(false)
                    setQuery('')
                    setResults([])
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-[#edf5ff]"
                >
                  {result.type === 'client' ? (
                    <User size={18} className="text-blue-500" />
                  ) : result.type === 'process' ? (
                    <Scale size={18} className="text-emerald-500" />
                  ) : (
                    <DollarSign size={18} className="text-amber-500" />
                  )}
                  <span className="text-slate-700">{result.title}</span>
                  {result.role_label && (
                    <span className="ml-auto shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{result.role_label}</span>
                  )}
                </button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
