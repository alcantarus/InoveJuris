'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertTriangle, Ban, Briefcase, CheckCircle2, Pencil, Plus, RefreshCw, Search, X,
} from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { SETTINGS_INPUT, SETTINGS_LABEL } from '@/components/settings/SettingsForm'
import { isAuthorizedSuperadmin } from '@/lib/multiarea'
import { BTN_ICON, BTN_PRIMARY, BTN_SECONDARY } from '@/lib/button-styles'

type Item = {
  id: string
  code: string
  name: string
  description: string | null
  state: 'active' | 'inactive'
  display_order: number
  deactivated_at: string | null
  deactivation_reason: string | null
}

const ESTADO_VAZIO = { name: '', code: '', description: '', display_order: '0' }

async function api<T = any>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch('/api/multiarea/catalogo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha na operação.')
  return data as T
}

export function AreasAtuacaoTab() {
  const { user } = useAuth()
  const podeEditar = isAuthorizedSuperadmin(user)

  const [itens, setItens] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [salvando, setSalvando] = useState(false)

  const [modal, setModal] = useState<null | { modo: 'criar' } | { modo: 'editar'; item: Item }>(null)
  const [form, setForm] = useState({ ...ESTADO_VAZIO })
  const [desativando, setDesativando] = useState<Item | null>(null)
  const [motivo, setMotivo] = useState('')

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro('')
    try {
      const data = await api<{ items: Item[] }>({ action: 'list', limit: 200 })
      setItens(data.items || [])
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar as áreas de atuação.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void carregar() }, [carregar])

  const filtrados = useMemo(() => {
    const t = busca.trim().toLowerCase()
    if (!t) return itens
    return itens.filter(
      (i) => i.name.toLowerCase().includes(t) || i.code.toLowerCase().includes(t)
    )
  }, [itens, busca])

  function abrirCriar() {
    setForm({ ...ESTADO_VAZIO })
    setModal({ modo: 'criar' })
  }

  function abrirEditar(item: Item) {
    setForm({
      name: item.name,
      code: item.code,
      description: item.description || '',
      display_order: String(item.display_order),
    })
    setModal({ modo: 'editar', item })
  }

  async function salvar() {
    if (!modal) return
    setSalvando(true)
    try {
      if (modal.modo === 'criar') {
        await api({
          action: 'create',
          code: form.code,
          name: form.name,
          description: form.description,
          display_order: Number(form.display_order) || 0,
        })
        toast.success('Área de atuação criada.')
      } else {
        await api({
          action: 'update',
          catalog_id: modal.item.id,
          name: form.name,
          description: form.description,
          display_order: Number(form.display_order) || 0,
        })
        toast.success('Área de atuação atualizada.')
      }
      setModal(null)
      await carregar()
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível salvar.')
    } finally {
      setSalvando(false)
    }
  }

  async function confirmarDesativacao() {
    if (!desativando) return
    setSalvando(true)
    try {
      await api({ action: 'deactivate', catalog_id: desativando.id, reason: motivo })
      toast.success('Área desativada. O histórico foi preservado.')
      setDesativando(null)
      setMotivo('')
      await carregar()
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível desativar.')
    } finally {
      setSalvando(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-slate-500" role="status" aria-live="polite">
        <span className="mr-3 h-5 w-5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
        Carregando áreas de atuação...
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Briefcase className="h-5 w-5 text-blue-600" /> Áreas de Atuação
          </h2>
          <p className="text-sm text-slate-500">
            Cadastro central das áreas jurídicas. Desativar preserva o histórico e impede novas habilitações.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void carregar()} className={BTN_SECONDARY} aria-label="Atualizar lista">
            <RefreshCw className="mr-1 h-4 w-4" /> Atualizar
          </button>
          {podeEditar && (
            <button type="button" onClick={abrirCriar} className={BTN_PRIMARY}>
              <Plus className="mr-1 h-4 w-4" /> Nova área
            </button>
          )}
        </div>
      </div>

      {!podeEditar && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          Você pode consultar o catálogo. Criar, editar ou desativar é restrito aos superadministradores autorizados.
        </div>
      )}

      {erro && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">
            <div className="font-semibold">Não foi possível carregar</div>
            <div className="text-xs">{erro}</div>
          </div>
          <button type="button" onClick={() => void carregar()} className="text-xs font-bold underline">Tentar de novo</button>
        </div>
      )}

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por nome ou código..."
          aria-label="Buscar áreas de atuação"
          className={SETTINGS_INPUT + ' pl-9'}
        />
      </div>

      {filtrados.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <Briefcase className="mx-auto mb-2 h-8 w-8 text-slate-300" />
          <div className="text-sm font-semibold text-slate-700">Nenhuma área encontrada</div>
          <div className="text-xs text-slate-500">
            {busca ? 'Ajuste a busca.' : podeEditar ? 'Cadastre a primeira área de atuação.' : 'O catálogo está vazio.'}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#e3e8f2] bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Área</th>
                <th className="px-4 py-3 text-left">Código</th>
                <th className="px-4 py-3 text-left">Descrição</th>
                <th className="px-4 py-3 text-center">Ordem</th>
                <th className="px-4 py-3 text-center">Estado</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map((item) => (
                <tr key={item.id} className="border-t border-slate-100 hover:bg-[#f6faff]">
                  <td className="px-4 py-3 font-semibold text-slate-800">{item.name}</td>
                  <td className="px-4 py-3"><code className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{item.code}</code></td>
                  <td className="max-w-[280px] truncate px-4 py-3 text-xs text-slate-500" title={item.description || ''}>{item.description || '—'}</td>
                  <td className="px-4 py-3 text-center text-xs text-slate-600">{item.display_order}</td>
                  <td className="px-4 py-3 text-center">
                    {item.state === 'active' ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" /> Ativa
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500" title={item.deactivation_reason || ''}>
                        <Ban className="h-3 w-3" /> Inativa
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      {podeEditar && (
                        <>
                          <button type="button" onClick={() => abrirEditar(item)} className={BTN_ICON} title="Editar nome, descrição e ordem" aria-label={`Editar ${item.name}`}>
                            <Pencil className="h-4 w-4" />
                          </button>
                          {item.state === 'active' && (
                            <button type="button" onClick={() => { setDesativando(item); setMotivo('') }} className={BTN_ICON} title="Desativar área" aria-label={`Desativar ${item.name}`}>
                              <Ban className="h-4 w-4" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="modal-area-titulo">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h3 id="modal-area-titulo" className="text-sm font-bold text-slate-900">
                {modal.modo === 'criar' ? 'Nova área de atuação' : 'Editar área de atuação'}
              </h3>
              <button type="button" onClick={() => setModal(null)} className={BTN_ICON} aria-label="Fechar"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-4 px-5 py-4">
              <div>
                <label className={SETTINGS_LABEL} htmlFor="area-nome">Nome exibido</label>
                <input id="area-nome" className={SETTINGS_INPUT} value={form.name} maxLength={80}
                  onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <label className={SETTINGS_LABEL} htmlFor="area-codigo">Código interno</label>
                <input id="area-codigo" className={SETTINGS_INPUT} value={form.code} maxLength={63}
                  disabled={modal.modo === 'editar'}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="ex.: direito_trabalho" />
                <p className="mt-1 text-[11px] text-slate-500">
                  {modal.modo === 'editar'
                    ? 'O código interno é imutável após a criação.'
                    : 'Minúsculas, números e _. Não pode ser alterado depois.'}
                </p>
              </div>
              <div>
                <label className={SETTINGS_LABEL} htmlFor="area-descricao">Descrição</label>
                <textarea id="area-descricao" className={SETTINGS_INPUT} rows={3} maxLength={500}
                  value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </div>
              <div>
                <label className={SETTINGS_LABEL} htmlFor="area-ordem">Ordem de exibição</label>
                <input id="area-ordem" type="number" min={0} max={9999} className={SETTINGS_INPUT}
                  value={form.display_order} onChange={(e) => setForm({ ...form, display_order: e.target.value })} />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
              <button type="button" className={BTN_SECONDARY} onClick={() => setModal(null)}>Cancelar</button>
              <button type="button" className={BTN_PRIMARY} disabled={salvando} onClick={() => void salvar()}>
                {salvando ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {desativando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="modal-desativar-titulo">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-xl">
            <div className="border-b border-slate-100 px-5 py-4">
              <h3 id="modal-desativar-titulo" className="text-sm font-bold text-slate-900">Desativar {desativando.name}?</h3>
            </div>
            <div className="space-y-3 px-5 py-4">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                A área deixará de poder ser habilitada em novas organizações. O histórico, os vínculos e os dados existentes são preservados.
              </div>
              <div>
                <label className={SETTINGS_LABEL} htmlFor="motivo-desativacao">Motivo (obrigatório)</label>
                <textarea id="motivo-desativacao" className={SETTINGS_INPUT} rows={3} maxLength={300}
                  value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Explique o motivo da desativação" />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
              <button type="button" className={BTN_SECONDARY} onClick={() => setDesativando(null)}>Cancelar</button>
              <button type="button" className={BTN_PRIMARY} disabled={salvando || motivo.trim().length < 5} onClick={() => void confirmarDesativacao()}>
                {salvando ? 'Desativando...' : 'Desativar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
