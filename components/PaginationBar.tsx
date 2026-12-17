'use client'
import React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PAGE_SIZE, totalPages } from '@/lib/pagination'

// Barra de paginação no padrão Synapse existente (cartão branco, borda
// suave, botões arredondados) — sem desenho novo, responsiva.
export function PaginationBar({ page, total, pageSize = PAGE_SIZE, onPage }: {
  page: number; total: number; pageSize?: number; onPage: (page: number) => void
}) {
  const pages = totalPages(total, pageSize)
  if (total <= pageSize) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  const btn = 'inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[#e3e8f2] bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-blue-300 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-9'
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-[#e3e8f2] bg-white px-4 py-3 text-center shadow-sm sm:justify-between sm:text-left">
      <p className="text-xs font-medium text-slate-500">
        Mostrando <b className="text-slate-800">{from}–{to}</b> de <b className="text-slate-800">{total}</b> registros
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft size={14} /> Anterior
        </button>
        <span className="text-xs font-bold text-slate-600">Página {page} de {pages}</span>
        <button type="button" className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Próxima <ChevronRight size={14} />
        </button>
      </div>
    </div>
  )
}
