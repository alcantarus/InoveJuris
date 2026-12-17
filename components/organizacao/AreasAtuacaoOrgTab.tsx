'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertTriangle, Briefcase, Building2, CheckCircle2, FlaskConical, Power, PowerOff, RefreshCw,
} from 'lucide-react'
import { BTN_PRIMARY, BTN_SECONDARY } from '@/lib/button-styles'

type Area = { id: number; name: string; is_enabled: boolean; catalog_area_id: string | null }
type Catalogo = { id: string; code: string; name: string; state: 'active' | 'inactive'; display_order: number }

// O painel de áreas é renderizado uma vez por vez. A organização em foco é
// aplicada a todas as chamadas sem alterar cada ponto de uso.
let organizationContextId: string | undefined

async function api<T = any>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch('/api/multiarea/organizacao-areas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ ...body, organization_id: organizationContextId }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha na operação.')
  return data as T
}

export function AreasAtuacaoOrgTab({ organizationId }: { organizationId?: string }) {
  organizationContextId = organizationId
  const [podeEscrever, setPodeEscrever] = useState(false)

  const [areas, setAreas] = useState<Area[]>([])
  const [catalogo, setCatalogo] = useState<Catalogo[]>([])
  const [organizacao, setOrganizacao] = useState<{ id: string; name: string } | null>(null)
  const [ambiente, setAmbiente] = useState('')
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState<string | number | null>(null)

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro('')
    try {
      const data = await api({ action: 'list' })
      setAreas(data.areas || [])
      setCatalogo(data.catalog || [])
      setOrganizacao(data.organization || null)
      setAmbiente(data.environment || '')
      setPodeEscrever(data.can_manage === true)
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar as áreas da organização.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void carregar() }, [carregar])

  const porCatalogo = useMemo(() => new Map(areas.filter((a) => a.catalog_area_id).map((a) => [a.catalog_area_id!, a])), [areas])
  const habilitadas = useMemo(() => areas.filter((a) => a.is_enabled), [areas])
  const desabilitadas = useMemo(() => areas.filter((a) => !a.is_enabled), [areas])
  const disponiveis = useMemo(
    () => catalogo.filter((c) => c.state === 'active' && !porCatalogo.has(c.id)),
    [catalogo, porCatalogo]
  )
  const inativasSemVinculo = useMemo(
    () => catalogo.filter((c) => c.state === 'inactive' && !porCatalogo.has(c.id)),
    [catalogo, porCatalogo]
  )

  async function habilitar(item: Catalogo) {
    setOcupado(item.id)
    try {
      await api({ action: 'enable', catalog_id: item.id })
      toast.success(`Área "${item.name}" habilitada.`)
      await carregar()
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível habilitar.')
    } finally {
      setOcupado(null)
    }
  }

  async function desabilitar(area: Area) {
    if (!window.confirm(`Desabilitar "${area.name}" nesta organização/ambiente?\n\nOs dados, grants e histórico são preservados; novas escritas nessa área deixam de ser autorizadas.`)) return
    setOcupado(area.id)
    try {
      await api({ action: 'disable', law_area_id: area.id })
      toast.success(`Área "${area.name}" desabilitada.`)
      await carregar()
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível desabilitar.')
    } finally {
      setOcupado(null)
    }
  }

  function LinhaArea({ area, catalogoItem }: { area: Area; catalogoItem?: Catalogo }) {
    return (
      <li className="flex flex-col gap-2 border-t border-slate-100 px-4 py-3 first:border-t-0 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-words text-sm font-semibold text-slate-800">{area.name}</span>
            {catalogoItem && <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{catalogoItem.code}</code>}
            {!area.is_enabled && (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">histórica/desabilitada</span>
            )}
          </div>
          <div className="text-[11px] text-slate-500">
            {catalogoItem ? catalogoItem.name : 'Sem item de catálogo vinculado'}
          </div>
        </div>
        {podeEscrever && (
          <div className="flex shrink-0 flex-wrap gap-2 [&_button]:flex-1 sm:[&_button]:flex-none">
            {area.is_enabled ? (
              <button type="button" className={BTN_SECONDARY + ' min-h-[44px] md:min-h-0'} disabled={ocupado === area.id} onClick={() => void desabilitar(area)}>
                <PowerOff className="mr-1 h-4 w-4" /> Desabilitar
              </button>
            ) : catalogoItem?.state === 'active' ? (
              <button type="button" className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'} disabled={ocupado === area.id} onClick={() => void habilitar(catalogoItem)}>
                <Power className="mr-1 h-4 w-4" /> Reativar
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">catálogo inativo</span>
            )}
          </div>
        )}
      </li>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-6 sm:py-12 text-sm text-slate-500" role="status" aria-live="polite">
        <span className="mr-3 h-5 w-5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
        Carregando áreas da organização...
      </div>
    )
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Briefcase className="h-5 w-5 text-blue-600" /> Áreas de Atuação
          </h2>
          <p className="text-sm text-slate-500">
            Habilite ou desabilite áreas para esta organização. Desabilitar preserva dados e histórico.
          </p>
        </div>
        <button type="button" onClick={() => void carregar()} className={BTN_SECONDARY + ' min-h-[44px] md:min-h-0'} aria-label="Atualizar">
          <RefreshCw className="mr-1 h-4 w-4" /> Atualizar
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e3e8f2] bg-white px-4 py-3 text-sm">
        <span className="inline-flex min-w-0 items-center gap-2 break-words font-semibold text-slate-800">
          <Building2 className="h-4 w-4 text-slate-400" /> {organizacao?.name || organizacao?.id || 'Organização ativa'}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700">
          <FlaskConical className="h-3 w-3" /> {ambiente === 'test' ? 'Homologação (test)' : 'Produção (production)'}
        </span>
        <span className="text-[11px] text-slate-400">escopo derivado da sessão</span>
      </div>

      {erro && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1"><div className="font-semibold">Não foi possível carregar</div><div className="break-words text-xs">{erro}</div></div>
          <button type="button" onClick={() => void carregar()} className="inline-flex min-h-[44px] shrink-0 items-center text-xs font-bold underline md:min-h-0">Tentar de novo</button>
        </div>
      )}

      {!podeEscrever && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          Você pode consultar. Habilitar ou desabilitar exige permissão de administração de membros.
        </div>
      )}

      <section className="rounded-2xl border border-[#e3e8f2] bg-white">
        <header className="flex items-center justify-between px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Habilitadas ({habilitadas.length})
          </h3>
        </header>
        {habilitadas.length === 0 ? (
          <p className="border-t border-slate-100 px-4 py-4 sm:py-6 text-center text-xs text-slate-500">Nenhuma área habilitada.</p>
        ) : (
          <ul>{habilitadas.map((a) => <LinhaArea key={a.id} area={a} catalogoItem={catalogo.find((c) => c.id === a.catalog_area_id)} />)}</ul>
        )}
      </section>

      <section className="rounded-2xl border border-[#e3e8f2] bg-white">
        <header className="px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <PowerOff className="h-4 w-4 text-slate-500" /> Desabilitadas ({desabilitadas.length})
          </h3>
        </header>
        {desabilitadas.length === 0 ? (
          <p className="border-t border-slate-100 px-4 py-4 sm:py-6 text-center text-xs text-slate-500">Nenhuma área desabilitada.</p>
        ) : (
          <ul>{desabilitadas.map((a) => <LinhaArea key={a.id} area={a} catalogoItem={catalogo.find((c) => c.id === a.catalog_area_id)} />)}</ul>
        )}
      </section>

      <section className="rounded-2xl border border-[#e3e8f2] bg-white">
        <header className="px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <Power className="h-4 w-4 text-blue-600" /> Disponíveis no catálogo ({disponiveis.length})
          </h3>
        </header>
        {disponiveis.length === 0 ? (
          <p className="border-t border-slate-100 px-4 py-4 sm:py-6 text-center text-xs text-slate-500">Todas as áreas ativas do catálogo já estão habilitadas.</p>
        ) : (
          <ul>
            {disponiveis.map((item) => (
              <li key={item.id} className="flex flex-col gap-2 border-t border-slate-100 px-4 py-3 first:border-t-0 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="break-words text-sm font-semibold text-slate-800">{item.name}</div>
                  <code className="text-[10px] text-slate-500">{item.code}</code>
                </div>
                {podeEscrever && (
                  <button type="button" className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'} disabled={ocupado === item.id} onClick={() => void habilitar(item)}>
                    <Power className="mr-1 h-4 w-4" /> Habilitar
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {inativasSemVinculo.length > 0 && (
          <p className="border-t border-slate-100 px-4 py-3 text-[11px] text-slate-500">
            {inativasSemVinculo.length} item(ns) do catálogo inativo(s) não podem ser habilitados.
          </p>
        )}
      </section>
    </div>
  )
}
