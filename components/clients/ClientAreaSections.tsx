'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertTriangle, Check, ChevronDown, ChevronUp, Layers, Loader2, Lock, RefreshCw, Save, Settings2,
} from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { isAuthorizedSuperadmin } from '@/lib/multiarea'
import { BTN_PRIMARY, BTN_SECONDARY } from '@/lib/button-styles'
import { ClientAreaDefinitions } from './ClientAreaDefinitions'

type Campo = {
  definition_id: string
  field_key: string
  label: string
  value_type: string
  cardinality: string
  is_required: boolean
  options: string[]
  can_update: boolean
  values: any[]
}
type Secao = {
  law_area_id: number
  law_area_name: string
  catalog_code: string | null
  catalog_state: string | null
  profile_id: string | null
  can_manage_fields: boolean
  can_update_values: boolean
  fields: Campo[]
}
type Dados = {
  client: { id: number; name: string; environment: string; area_visibility_mode: string }
  can_update: boolean
  sections: Secao[]
}

async function api<T = any>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch('/api/clientes/areas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha na operação.')
  return data as T
}

function valoresIniciais(secoes: Secao[]): Record<string, any[]> {
  const mapa: Record<string, any[]> = {}
  for (const s of secoes) {
    for (const f of s.fields) mapa[f.definition_id] = f.values
  }
  return mapa
}

function vazio(v: any[] | undefined): boolean {
  return !v || v.length === 0 || v.every((x) => x === '' || x === null || (Array.isArray(x) && x.length === 0))
}

export function ClientAreaSections({ clientId }: { clientId: number }) {
  const { user } = useAuth()
  const podeExcluirDefinicao = isAuthorizedSuperadmin(user)

  const [dados, setDados] = useState<Dados | null>(null)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [valores, setValores] = useState<Record<string, any[]>>({})
  const [salvandoArea, setSalvandoArea] = useState<number | null>(null)
  const [gestaoAberta, setGestaoAberta] = useState<number | null>(null)

  const carregar = useCallback(async () => {
    if (!clientId) return
    setLoading(true)
    setErro('')
    try {
      const data = await api<Dados>({ action: 'sections', client_id: clientId })
      setDados(data)
      setValores(valoresIniciais(data.sections || []))
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar as áreas do cliente.')
      setDados(null)
    } finally {
      setLoading(false)
    }
  }, [clientId])

  useEffect(() => { void carregar() }, [carregar])

  const secoes = dados?.sections || []

  async function salvarArea(secao: Secao) {
    const editaveis = secao.fields.filter((f) => f.can_update)
    const faltando = editaveis.filter((f) => f.is_required && vazio(valores[f.definition_id]))
    if (faltando.length) {
      toast.error(`Preencha os campos obrigatórios: ${faltando.map((f) => f.label).join(', ')}`)
      return
    }
    // Valida número antes de enviar: o servidor recusa o lote inteiro e a
    // mensagem genérica não diz qual valor está errado.
    const invalidos: string[] = []
    for (const f of editaveis) {
      if ((f as any).value_type !== 'number') continue
      for (const v of (valores[f.definition_id] || [])) {
        const texto = String(v).trim()
        if (texto !== '' && !Number.isFinite(Number(texto.replace(',', '.')))) {
          invalidos.push(`${f.label}: "${texto}" não é um número`)
        }
      }
    }
    if (invalidos.length) {
      toast.error(`Corrija antes de salvar → ${invalidos.join(' · ')}. Se o valor tiver pontos ou hífen, mude o campo para Texto livre.`)
      return
    }
    setSalvandoArea(secao.law_area_id)
    try {
      await api({
        action: 'save_values',
        client_id: clientId,
        law_area_id: secao.law_area_id,
        fields: editaveis.map((f) => ({ field_definition_id: f.definition_id, values: valores[f.definition_id] || [] })),
      })
      toast.success(`Campos de ${secao.law_area_name} salvos.`)
      await carregar()
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível salvar os campos.')
    } finally {
      setSalvandoArea(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-slate-500" role="status" aria-live="polite">
        <Loader2 className="mr-3 h-5 w-5 animate-spin" /> Carregando áreas...
      </div>
    )
  }

  if (erro) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-3.5 sm:p-5 text-sm text-red-700" role="alert">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="flex-1">
          <div className="font-bold">Não foi possível carregar as áreas</div>
          <div className="text-xs">{erro}</div>
        </div>
        <button type="button" onClick={() => void carregar()} className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0`}>
          <RefreshCw className="mr-1 h-4 w-4" /> Tentar de novo
        </button>
      </div>
    )
  }

  if (!secoes.length) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 sm:px-6 py-6 sm:py-14 text-center">
        <Layers className="mx-auto mb-2 h-9 w-9 text-slate-300" />
        <div className="text-sm font-bold text-slate-700">Nenhuma área disponível</div>
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
          Você ainda não tem acesso a nenhuma área deste cliente, ou nenhuma área está habilitada nesta organização/ambiente.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
        <Layers className="h-4 w-4 text-blue-600" />
        <span>{secoes.length} área(s) visível(is) para você neste cliente.</span>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5">visibilidade: {dados?.client.area_visibility_mode}</span>
        <span className="w-full text-slate-400 sm:w-auto">Quem acessa cada área é definido em Organização → Acessos.</span>
      </div>

      {secoes.map((secao) => {
        const emEdicao = secao.can_update_values && secao.fields.some((f) => f.can_update)
        return (
          <section key={secao.law_area_id} className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-[#f9fbfe] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white">
                  <Layers className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="ij-break text-sm font-bold text-slate-900">{secao.law_area_name}</h3>
                  <div className="text-[10px] text-slate-500">
                    {secao.catalog_code || 'sem catálogo'}
                    {secao.catalog_state && secao.catalog_state !== 'active' ? ' · catálogo inativo' : ''}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {secao.can_update_values ? (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">edição permitida</span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                    <Lock className="h-3 w-3" /> somente leitura
                  </span>
                )}
                {secao.can_manage_fields && (
                  <button type="button" onClick={() => setGestaoAberta(gestaoAberta === secao.law_area_id ? null : secao.law_area_id)}
                    className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0`} aria-expanded={gestaoAberta === secao.law_area_id}>
                    <Settings2 className="mr-1 h-4 w-4" /> Gerenciar campos
                    {gestaoAberta === secao.law_area_id ? <ChevronUp className="ml-1 h-4 w-4" /> : <ChevronDown className="ml-1 h-4 w-4" />}
                  </button>
                )}
              </div>
            </header>

            <div className="space-y-4 px-4 py-4">
              {secao.fields.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhum campo ativo visível nesta área.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                  {secao.fields.map((campo) => (
                    <EditorCampo
                      key={campo.definition_id}
                      campo={campo}
                      valores={valores[campo.definition_id] || []}
                      podeEditar={secao.can_update_values && campo.can_update}
                      onChange={(v) => setValores((atual) => ({ ...atual, [campo.definition_id]: v }))}
                    />
                  ))}
                </div>
              )}

              {emEdicao && (
                <div className="flex flex-wrap justify-end border-t border-slate-100 pt-3 max-sm:[&>button]:w-full">
                  <button type="button" className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`} disabled={salvandoArea === secao.law_area_id}
                    onClick={() => void salvarArea(secao)}>
                    {salvandoArea === secao.law_area_id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
                    {salvandoArea === secao.law_area_id ? 'Salvando...' : 'Salvar campos desta área'}
                  </button>
                </div>
              )}

              {gestaoAberta === secao.law_area_id && secao.can_manage_fields && (
                <ClientAreaDefinitions
                  clientId={clientId}
                  lawAreaId={secao.law_area_id}
                  lawAreaName={secao.law_area_name}
                  podeExcluir={podeExcluirDefinicao}
                  onChanged={() => void carregar()}
                />
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function EditorCampo({ campo, valores, podeEditar, onChange }: {
  campo: Campo
  valores: any[]
  podeEditar: boolean
  onChange: (v: any[]) => void
}) {
  const id = `campo-${campo.definition_id}`
  const rotulo = (
    <label htmlFor={id} className="ij-break mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
      {campo.label}
      {campo.is_required && <span className="text-red-500" aria-label="obrigatório">*</span>}
      {!campo.can_update && <Lock className="h-3 w-3 text-slate-400" aria-label="somente leitura" />}
    </label>
  )
  const classe = 'min-h-[44px] md:min-h-0 w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:bg-slate-50'

  if (campo.value_type === 'boolean') {
    return (
      <div>
        {rotulo}
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-slate-700 md:min-h-0">
          <input id={id} type="checkbox" disabled={!podeEditar} checked={valores[0] === true}
            onChange={(e) => onChange(e.target.checked ? [true] : [false])} />
          Sim
        </label>
      </div>
    )
  }

  if (campo.value_type === 'option') {
    return (
      <div>
        {rotulo}
        <select id={id} className={classe} disabled={!podeEditar} value={valores[0] ?? ''}
          onChange={(e) => onChange(e.target.value ? [e.target.value] : [])}>
          <option value="">—</option>
          {(campo.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
    )
  }

  if (campo.value_type === 'multi_option') {
    const atuais: string[] = Array.isArray(valores[0]) ? valores[0] : []
    return (
      <div>
        {rotulo}
        <div className="flex flex-wrap gap-2" role="group" aria-label={campo.label}>
          {(campo.options || []).map((o) => (
            <label key={o} className="inline-flex min-h-[44px] max-w-full items-center gap-1 break-words rounded-full border border-[#e3e8f2] px-2.5 py-1 text-xs md:min-h-0">
              <input type="checkbox" disabled={!podeEditar} checked={atuais.includes(o)}
                onChange={(e) => {
                  const novo = e.target.checked ? [...atuais, o] : atuais.filter((x) => x !== o)
                  onChange(novo.length ? [novo] : [])
                }} />
              {o}
            </label>
          ))}
        </div>
      </div>
    )
  }

  if (campo.cardinality === 'multiple') {
    const lista = valores.length ? valores : ['']
    return (
      <div>
        {rotulo}
        <div className="space-y-2">
          {lista.map((v, i) => (
            <div key={i} className="flex items-center gap-2">
              <input id={i === 0 ? id : undefined} type={campo.value_type === 'number' ? 'number' : campo.value_type === 'date' ? 'date' : 'text'}
                className={classe} disabled={!podeEditar} value={v ?? ''}
                onChange={(e) => {
                  const copia = [...lista]
                  copia[i] = campo.value_type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value
                  onChange(copia)
                }} />
              {podeEditar && (
                <button type="button" className="inline-flex min-h-[44px] shrink-0 items-center px-2 text-xs font-bold text-red-600 md:min-h-0" aria-label="Remover valor"
                  onClick={() => onChange(lista.filter((_, j) => j !== i))}>remover</button>
              )}
            </div>
          ))}
          {podeEditar && (
            <button type="button" className="inline-flex min-h-[44px] items-center text-xs font-bold text-blue-700 md:min-h-0" onClick={() => onChange([...lista, ''])}>+ adicionar valor</button>
          )}
        </div>
      </div>
    )
  }

  const valor = valores[0] ?? ''
  return (
    <div>
      {rotulo}
      <input id={id} className={classe} disabled={!podeEditar}
        type={campo.value_type === 'number' ? 'number' : campo.value_type === 'date' ? 'date' : 'text'}
        value={valor}
        onChange={(e) => onChange(e.target.value === '' ? [] : [campo.value_type === 'number' ? Number(e.target.value) : e.target.value])} />
    </div>
  )
}
