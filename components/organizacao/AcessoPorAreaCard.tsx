'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, Layers, Loader2, Save, ShieldCheck } from 'lucide-react'
import { BTN_PRIMARY } from '@/lib/button-styles'

type Area = {
  id: number
  name: string
  is_enabled: boolean
  catalog_code: string | null
  catalog_name: string | null
  catalog_state: string | null
}

type Resposta = {
  access_mode: 'all_enabled' | 'selected'
  granted_area_ids: number[]
  areas: Area[]
  environment: string
}

async function api<T = any>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch('/api/multiarea/acesso-usuario', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha na operação.')
  return data as T
}

/**
 * Acesso por area de um membro. A permissao por area NAO substitui as
 * permissoes de modulo (clients.read/clients.update etc.).
 */
export function AcessoPorAreaCard({ userId, nome, organizationId, organizationNome, activeOrganizationId }: {
  userId: number
  nome?: string
  organizationId: string
  organizationNome?: string
  activeOrganizationId: string | null
}) {
  const [podeEditar, setPodeEditar] = useState(false)

  const [modo, setModo] = useState<'all_enabled' | 'selected'>('selected')
  const [selecionadas, setSelecionadas] = useState<Set<number>>(new Set())
  const [areas, setAreas] = useState<Area[]>([])
  const [ambiente, setAmbiente] = useState('')
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    if (!userId || !organizationId || organizationId !== activeOrganizationId) return
    setLoading(true)
    setErro('')
    try {
      const data = await api<Resposta>({ action: 'get', user_id: userId, organization_id: organizationId })
      setModo(data.access_mode === 'all_enabled' ? 'all_enabled' : 'selected')
      setSelecionadas(new Set(data.granted_area_ids || []))
      setAreas(data.areas || [])
      setAmbiente(data.environment || '')
      setPodeEditar((data as any).can_manage === true)
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar o acesso por área.')
    } finally {
      setLoading(false)
    }
  }, [userId, organizationId, activeOrganizationId])

  useEffect(() => { void carregar() }, [carregar])

  const habilitadas = useMemo(() => areas.filter((a) => a.is_enabled), [areas])
  const desabilitadas = useMemo(() => areas.filter((a) => !a.is_enabled), [areas])

  function alternar(id: number) {
    setSelecionadas((atual) => {
      const novo = new Set(atual)
      if (novo.has(id)) novo.delete(id)
      else novo.add(id)
      return novo
    })
  }

  async function salvar() {
    if (organizationId !== activeOrganizationId) return
    setSalvando(true)
    try {
      await api({
        action: 'save',
        user_id: userId,
        organization_id: organizationId,
        access_mode: modo,
        law_area_ids: modo === 'selected' ? Array.from(selecionadas) : [],
      })
      toast.success('Acesso por área salvo.')
      await carregar()
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível salvar.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="rounded-2xl border border-[#e3e8f2] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Layers className="h-4 w-4 text-blue-600" /> Acesso por Área
          </h3>
          <p className="text-[11px] text-slate-500">
            {nome ? `${nome} · ` : ''}{ambiente === 'test' ? 'Homologação (test)' : ambiente === 'production' ? 'Produção (production)' : 'ambiente da sessão'}
          </p>
        </div>
        {podeEditar && organizationId === activeOrganizationId && (
          <button type="button" className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'} disabled={salvando || loading} onClick={() => void salvar()}>
            {salvando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
            {salvando ? 'Salvando...' : 'Salvar acesso'}
          </button>
        )}
      </div>

      <div className="space-y-4 px-4 py-4">
        <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2 text-[11px] text-blue-800">
          <ShieldCheck className="mr-1 inline h-3.5 w-3.5" />
          Acesso à área não substitui permissões de módulo (ex.: <code>clients.read</code>, <code>clients.update</code>).
        </div>

        {organizationId !== activeOrganizationId ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
            Esta ficha pertence à organização <b>{organizationNome || organizationId}</b>, mas a sua sessão está em outra organização.
            Entre na organização correspondente e abra a ficha novamente para configurar o acesso por área.
          </div>
        ) : loading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-slate-500" role="status"><Loader2 className="h-4 w-4 animate-spin" /> Carregando acesso por área...</div>
        ) : erro ? (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1 break-words">{erro}</div>
            <button type="button" className="inline-flex min-h-[44px] items-center font-bold underline md:min-h-0" onClick={() => void carregar()}>Tentar de novo</button>
          </div>
        ) : (
          <>
            <fieldset className="space-y-2" disabled={!podeEditar}>
              <legend className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Modo de acesso</legend>
              <label className="flex min-h-[44px] cursor-pointer items-start gap-2 rounded-xl border border-slate-200 p-3 text-sm hover:bg-[#f6faff]">
                <input type="radio" name={`modo-${userId}`} className="mt-1 h-5 w-5 shrink-0" checked={modo === 'all_enabled'} onChange={() => setModo('all_enabled')} />
                <span>
                  <span className="block font-semibold text-slate-800">Todas as áreas habilitadas</span>
                  <span className="block text-[11px] text-slate-500">Inclui automaticamente áreas habilitadas no futuro. Grants individuais são dispensados.</span>
                </span>
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-start gap-2 rounded-xl border border-slate-200 p-3 text-sm hover:bg-[#f6faff]">
                <input type="radio" name={`modo-${userId}`} className="mt-1 h-5 w-5 shrink-0" checked={modo === 'selected'} onChange={() => setModo('selected')} />
                <span>
                  <span className="block font-semibold text-slate-800">Selecionar áreas</span>
                  <span className="block text-[11px] text-slate-500">Somente as áreas marcadas são concedidas. Pode ser nenhuma.</span>
                </span>
              </label>
            </fieldset>

            <div className={modo === 'all_enabled' ? 'opacity-50' : ''}>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Áreas habilitadas ({habilitadas.length})</span>
                {modo === 'selected' && podeEditar && habilitadas.length > 0 && (
                  <button type="button" className="inline-flex min-h-[44px] items-center text-[11px] font-bold text-blue-700 underline md:min-h-0"
                    onClick={() => setSelecionadas(new Set(habilitadas.map((a) => a.id)))}>
                    Marcar todas
                  </button>
                )}
              </div>
              {habilitadas.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhuma área habilitada nesta organização/ambiente.</p>
              ) : (
                <ul className="space-y-1">
                  {habilitadas.map((a) => (
                    <li key={a.id}>
                      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm md:min-h-0 hover:bg-[#f6faff]">
                        <input type="checkbox" checked={selecionadas.has(a.id)} disabled={modo === 'all_enabled' || !podeEditar}
                          onChange={() => alternar(a.id)} />
                        <span className="min-w-0 break-words font-medium text-slate-700">{a.name}</span>
                        {a.catalog_code && <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{a.catalog_code}</code>}
                        {a.catalog_state !== 'active' && (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">catálogo inativo</span>
                        )}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {desabilitadas.length > 0 && (
              <div>
                <span className="mb-2 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Históricas / desabilitadas ({desabilitadas.length})</span>
                <ul className="space-y-1">
                  {desabilitadas.map((a) => (
                    <li key={a.id} className="flex min-h-[44px] flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-400 md:min-h-0">
                      <input type="checkbox" checked={selecionadas.has(a.id)} disabled readOnly aria-label={`${a.name} (desabilitada)`} />
                      <span>{a.name}</span>
                      <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">sem novo grant</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {!podeEditar && (
              <p className="text-[11px] text-slate-500">Somente administradores da organização podem alterar este acesso.</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
