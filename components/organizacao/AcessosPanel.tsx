'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, History, Lock, Search, ShieldCheck, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  AREAS,
  FRASE_NIVEL,
  MINOR_SLUG,
  PRESETS,
  ROTULO_NIVEL_ACESSO,
  aplicarCadeado,
  aplicarCadeadoCofre,
  aplicarNivel,
  estadoCadeadoCofre,
  alvoDoPreset,
  cadeadosDe,
  diffAcesso,
  nivelDaArea,
  perfilBancoDoPreset,
  previaMenu,
  resumoFrase,
  traduzirSlug,
  type Nivel,
} from '@/lib/organizacao/acessos-logic'
import { codigoDaArea } from '@/lib/cofre/logic'

export type AcessoMember = {
  user_id: number
  name: string
  email: string
  profile: string | null
  role_id: number | null
  role_key: string
  keys: string[]
  overrides: Array<{ key: string; allow: boolean }>
}
export type AcessoCompany = { id: string; name: string; is_demo: boolean }
export type AcessoProfile = { id: number; name: string; environment: string; keys: string[] }

type Resultado = {
  user_id: number
  ok: boolean
  restaurado?: boolean
  erro?: string
  ganha?: number
  perde?: number
}
type HistoricoItem = {
  action: string
  performed_by: number | null
  created_at: string
  new_data: Record<string, unknown> | null
}

async function postJson(url: string, body: Record<string, unknown>) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data?.error || 'Falha na operação.')
  return data
}
const unified = (action: string, payload: Record<string, unknown> = {}) =>
  postJson('/api/organization/unified', { action, ...payload })

const NIVEIS: Nivel[] = ['none', 'read', 'operate']

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return '?'
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase()
  return `${partes[0][0]}${partes[partes.length - 1][0]}`.toUpperCase()
}

export function AcessosPanel({
  companies,
  selectedCompany,
  onSelectCompany,
  members,
  profiles,
  onReload,
  initialMemberId,
  onSelectPerson,
}: {
  companies: AcessoCompany[]
  selectedCompany: string
  onSelectCompany: (id: string) => void
  members: AcessoMember[]
  profiles: AcessoProfile[]
  onReload: () => Promise<void>
  initialMemberId?: number | null
  onSelectPerson?: (userId: number) => void
}) {
  const empresa = companies.find((c) => c.id === selectedCompany) || null
  const environment: 'production' | 'test' = empresa?.is_demo ? 'test' : 'production'
  const [busca, setBusca] = useState('')
  const [membroId, setMembroId] = useState<number | null>(null)
  const membro = members.find((m) => m.user_id === membroId) || null
  const [presetId, setPresetId] = useState<string | null>(null)
  const [alvo, setAlvo] = useState<string[]>([])
  const [comparar, setComparar] = useState(false)
  const [varios, setVarios] = useState<number[]>([])
  const [conferindo, setConferindo] = useState<'um' | 'varios' | null>(null)
  const [aplicando, setAplicando] = useState(false)
  const [resultados, setResultados] = useState<Resultado[] | null>(null)
  const [historico, setHistorico] = useState<HistoricoItem[]>([])
  const [areasJuridicas, setAreasJuridicas] = useState<Array<{ id: number; nome: string; codigo: string }>>([])
  const [areasJuridicasErro, setAreasJuridicasErro] = useState(false)

  // Áreas jurídicas habilitadas na organização em foco: cada uma vira um
  // cadeado do cofre (vault.<codigo>.*). Ninguém ganha por perfil pronto.
  useEffect(() => {
    if (!selectedCompany) return
    let vivo = true
    postJson('/api/multiarea/organizacao-areas', { action: 'list', organization_id: selectedCompany })
      .then((res) => {
        if (!vivo) return
        const catalogo = new Map<string, any>((res.catalog || []).map((c: any) => [c.id, c]))
        setAreasJuridicas(
          (res.areas || [])
            .filter((a: any) => a.is_enabled)
            .map((a: any) => ({
              id: Number(a.id),
              nome: String(a.name),
              codigo: codigoDaArea(String(a.name), a.catalog_area_id ? catalogo.get(a.catalog_area_id)?.code : null),
            }))
        )
        setAreasJuridicasErro(false)
      })
      .catch(() => { if (vivo) setAreasJuridicasErro(true) })
    return () => { vivo = false }
  }, [selectedCompany])
  const [historicoIndisponivel, setHistoricoIndisponivel] = useState(false)

  const escolherPessoa = useCallback((m: AcessoMember) => {
    onSelectPerson?.(m.user_id)
    setMembroId(m.user_id)
    setPresetId(null)
    setResultados(null)
    // O alvo começa exatamente como o acesso efetivo de hoje (perfil +
    // exceções). Só o cadastro de menor sai, e isso aparece na conferência.
    setAlvo((m.keys || []).filter((k) => k !== MINOR_SLUG))
  }, [onSelectPerson])

  useEffect(() => {
    if (initialMemberId != null && initialMemberId !== membroId) {
      const m = members.find((x) => x.user_id === initialMemberId)
      if (m) escolherPessoa(m)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMemberId, members])

  useEffect(() => {
    if (membroId != null && !members.some((m) => m.user_id === membroId)) {
      setMembroId(null)
      setAlvo([])
      setPresetId(null)
    }
  }, [members, membroId])

  const carregarHistorico = useCallback(async () => {
    if (!selectedCompany) return
    try {
      const res = await unified('history', {
        organization_id: selectedCompany,
        environment,
      })
      setHistorico((res.historico || []) as HistoricoItem[])
      setHistoricoIndisponivel(Boolean(res.indisponivel))
    } catch {
      setHistorico([])
      setHistoricoIndisponivel(true)
    }
  }, [selectedCompany, environment])

  useEffect(() => {
    void carregarHistorico()
  }, [carregarHistorico])

  const preset = PRESETS.find((p) => p.id === presetId) || null
  const perfilBanco = preset ? perfilBancoDoPreset(preset, profiles, environment) : null
  const cadeados = useMemo(() => cadeadosDe(alvo), [alvo])
  const diff = useMemo(
    () => (membro ? diffAcesso(membro.keys || [], alvo) : { ganha: [], perde: [], mantem: 0 }),
    [membro, alvo]
  )
  const menu = useMemo(() => previaMenu(alvo), [alvo])
  const filtrados = members.filter(
    (m) =>
      !busca.trim() ||
      `${m.name} ${m.email}`.toLowerCase().includes(busca.trim().toLowerCase())
  )

  const aplicarPreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)
    if (!p || !membro) return
    setPresetId(id)
    setAlvo(alvoDoPreset(p, membro.keys || []))
  }

  const ajustarArea = (areaId: string, nivel: Nivel) => {
    const area = AREAS.find((a) => a.id === areaId)
    if (!area) return
    setAlvo((atual) => aplicarNivel(atual, area, nivel))
  }

  const alternarExcluir = (areaId: string, ligado: boolean) => {
    const area = AREAS.find((a) => a.id === areaId)
    if (!area) return
    if (
      ligado &&
      !window.confirm(
        `Liberar excluir em ${area.rotulo}? A pessoa vai poder apagar registros desta área. Isso só vale depois de aplicar e conferir.`
      )
    ) {
      return
    }
    setAlvo((atual) => aplicarNivel(atual, area, 'operate', ligado))
  }

  const alternarCadeado = (cadeado: 'valores' | 'comissoes' | 'excluir', ligado: boolean) => {
    const nomes = {
      valores: 'ver e mexer nos valores do escritório (contas a receber e fluxo de caixa)',
      comissoes: 'criar e editar indicadores e comissões',
      excluir: 'excluir registros nas áreas em que já pode mexer',
    }
    if (
      ligado &&
      !window.confirm(`Liberar ${nomes[cadeado]}? Confira o resumo antes de aplicar.`)
    ) {
      return
    }
    setAlvo((atual) => aplicarCadeado(atual, cadeado, ligado))
  }

  const alternarCofre = (codigo: string, nome: string, estado: 'off' | 'revelar' | 'mexer') => {
    if (estado !== 'off' && !window.confirm(
      estado === 'mexer'
        ? `Liberar o cofre de ${nome} para revelar E trocar segredos (ex.: Senha do Meu INSS)? Toda revelação fica registrada. Confira o resumo antes de aplicar.`
        : `Liberar revelar segredos do cofre de ${nome}? Toda revelação fica registrada. Confira o resumo antes de aplicar.`
    )) return
    setAlvo((atual) => aplicarCadeadoCofre(atual, codigo, estado))
  }

  const aplicar = async (modo: 'um' | 'varios') => {
    if (!empresa || !membro) return
    const userIds = modo === 'um' ? [membro.user_id] : varios
    if (userIds.length === 0) {
      toast.error('Marque ao menos uma pessoa para aplicar a vários.')
      return
    }
    setAplicando(true)
    try {
      const res = await unified('apply_access_many', {
        organization_id: empresa.id,
        environment,
        user_ids: userIds,
        target_keys: alvo,
        role_id: perfilBanco?.id ?? null,
        preset: presetId,
      })
      const lista = (res.resultados || []) as Resultado[]
      setResultados(lista)
      setConferindo(null)
      const ok = lista.filter((r) => r.ok).length
      if (ok === lista.length) {
        toast.success(
          lista.length === 1
            ? 'Acesso aplicado e conferido.'
            : `Acesso aplicado e conferido para ${ok} pessoas.`
        )
      } else {
        toast.error(
          `${ok} de ${lista.length} aplicadas. Veja o relatório pessoa a pessoa abaixo.`
        )
      }
      await onReload()
      await carregarHistorico()
      const atualizado = members.find((m) => m.user_id === membro.user_id)
      if (atualizado) setAlvo((atualizado.keys || []).filter((k) => k !== MINOR_SLUG))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível aplicar.')
    } finally {
      setAplicando(false)
    }
  }

  const nomeDe = (userId: number) =>
    members.find((m) => m.user_id === userId)?.name || `Pessoa ${userId}`

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-black tracking-tight text-slate-900">Acessos</h2>
          <p className="text-sm text-slate-500">
            Três passos: escolha a pessoa, comece por um perfil pronto e ajuste por área.
            Nada muda até você conferir e aplicar.
          </p>
        </div>
        <label className="block text-xs font-semibold text-slate-600">
          Organização
          <select
            value={selectedCompany}
            onChange={(e) => onSelectCompany(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm sm:w-72"
            aria-label="Organização dos acessos"
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.is_demo ? 'Homologação' : 'Produção'}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ol className="flex flex-wrap gap-1.5 text-[11px] font-bold">
        {['1 · Pessoa', '2 · Perfil pronto', '3 · Ajuste por área'].map((passo, i) => (
          <li
            key={passo}
            className={`rounded-full border px-3 py-1.5 ${
              (i === 0 && !membro) || (i > 0 && membro)
                ? 'border-blue-200 bg-blue-50 text-blue-700'
                : 'border-[#e3e8f2] bg-white text-slate-400'
            }`}
          >
            {passo}
          </li>
        ))}
        <li className="rounded-full border border-[#e3e8f2] bg-white px-3 py-1.5 text-slate-500">
          {empresa?.name || '—'} · {environment === 'test' ? 'Homologação' : 'Produção'}
        </li>
      </ol>

      <div className="grid gap-4 lg:grid-cols-[300px,minmax(0,1fr)]">
        <aside className="rounded-2xl border border-[#e3e8f2] bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <b className="text-sm text-slate-800">Pessoas desta organização</b>
            <span className="text-[10px] font-bold text-slate-400">{members.length}</span>
          </div>
          <div className="relative mt-2">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar pessoa…"
              aria-label="Buscar pessoa"
              className="w-full rounded-xl border border-[#e3e8f2] py-2 pl-8 pr-2 text-xs outline-none focus:border-blue-400"
            />
          </div>
          <ul className="mt-2 max-h-[460px] space-y-1 overflow-y-auto">
            {filtrados.map((m) => (
              <li key={m.user_id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => escolherPessoa(m)}
                  aria-current={membroId === m.user_id ? 'true' : undefined}
                  className={`flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                    membroId === m.user_id
                      ? 'bg-[#edf5ff] font-bold text-[#2563eb]'
                      : 'text-slate-600 hover:bg-[#f6faff]'
                  }`}
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-100 text-[10px] font-black text-blue-700">
                    {iniciais(m.name)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">{m.name}</span>
                    <span className="block truncate text-[10px] font-normal text-slate-400">
                      {m.profile || 'sem perfil definido'}
                    </span>
                  </span>
                </button>
                <label
                  className="flex shrink-0 items-center gap-1 text-[10px] font-semibold text-slate-400"
                  title="Marcar para aplicar o mesmo acesso a várias pessoas"
                >
                  <input
                    type="checkbox"
                    className="accent-blue-600"
                    checked={varios.includes(m.user_id)}
                    onChange={(e) =>
                      setVarios((prev) =>
                        e.target.checked ? [...prev, m.user_id] : prev.filter((x) => x !== m.user_id)
                      )
                    }
                    aria-label={`Aplicar também para ${m.name}`}
                  />
                  vários
                </label>
              </li>
            ))}
            {filtrados.length === 0 && (
              <li className="px-3 py-6 text-center text-xs text-slate-500">
                Nenhuma pessoa encontrada nesta organização.
              </li>
            )}
          </ul>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
            Marque “vários” para aplicar o mesmo acesso a mais pessoas de uma vez, com
            conferência antes e relatório depois.
          </p>
        </aside>

        <div className="min-w-0 space-y-3">
          {!membro ? (
            <div className="rounded-2xl border border-dashed border-[#e3e8f2] bg-white px-6 py-14 text-center text-sm text-slate-500">
              Escolha uma pessoa para ver o acesso dela hoje e ajustar por área.
            </div>
          ) : (
            <>
              <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-blue-100 text-[11px] font-black text-blue-700">
                      {iniciais(membro.name)}
                    </span>
                    <div className="min-w-0">
                      <div className="break-words text-sm font-black text-slate-900">{membro.name}</div>
                      <div className="break-all text-[11px] text-slate-500">
                        {membro.email} · perfil de hoje: {membro.profile || 'sem perfil definido'} ·{' '}
                        {empresa?.name} ({environment === 'test' ? 'homologação' : 'produção'})
                      </div>
                    </div>
                  </div>
                  <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700">
                    Passo 2 · perfil pronto
                  </span>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {PRESETS.map((p) => {
                    const banco = perfilBancoDoPreset(p, profiles, environment)
                    const ativo = presetId === p.id
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => aplicarPreset(p.id)}
                        aria-pressed={ativo}
                        className={`rounded-2xl border p-3 text-left transition-colors ${
                          ativo
                            ? 'border-blue-300 bg-blue-50'
                            : 'border-[#e3e8f2] bg-white hover:border-blue-200 hover:bg-[#f6faff]'
                        }`}
                      >
                        <span className="flex items-center justify-between gap-2 text-sm font-bold text-slate-900">
                          {p.rotulo}
                          {ativo && <Check size={15} className="text-blue-600" />}
                        </span>
                        <span className="mt-1 block text-[11px] leading-relaxed text-slate-500">
                          {p.descricao}
                        </span>
                        <span className="mt-2 block text-[10px] font-semibold text-slate-400">
                          {banco
                            ? `Usa o perfil “${banco.name}” desta ${environment === 'test' ? 'homologação' : 'produção'} como base.`
                            : 'Sem perfil com esse nome no sistema: mantém o perfil atual e ajusta pessoa a pessoa.'}
                        </span>
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    onClick={() => setComparar((v) => !v)}
                    aria-expanded={comparar}
                    className="rounded-2xl border border-dashed border-[#e3e8f2] bg-[#f9fbfe] p-3 text-left text-sm font-bold text-slate-700 hover:border-blue-200"
                  >
                    Comparar perfis prontos
                    <span className="mt-1 block text-[11px] font-normal leading-relaxed text-slate-500">
                      Veja lado a lado o que cada perfil vê e mexe, área por área.
                    </span>
                  </button>
                </div>

                {comparar && (
                  <div className="mt-3 overflow-x-auto rounded-2xl border border-[#e3e8f2]">
                    <table className="w-full min-w-[640px] text-xs">
                      <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="p-2.5">Área</th>
                          {PRESETS.map((p) => (
                            <th key={p.id} className="p-2.5">{p.rotulo}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {AREAS.map((area) => (
                          <tr key={area.id} className="border-t border-[#eef2f9]">
                            <td className="p-2.5 font-semibold text-slate-800">{area.rotulo}</td>
                            {PRESETS.map((p) => (
                              <td key={p.id} className="p-2.5 text-slate-600">
                                {ROTULO_NIVEL_ACESSO[p.niveis[area.id] || 'none']}
                                {p.excluir && p.niveis[area.id] === 'operate' ? ' + excluir' : ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                        <tr className="border-t border-[#eef2f9] bg-[#f9fbfe]">
                          <td className="p-2.5 font-semibold text-slate-800">Cadastro de menor</td>
                          {PRESETS.map((p) => (
                            <td key={p.id} className="p-2.5 text-slate-500">Desligado</td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black text-slate-900">Passo 3 · ajuste por área</h3>
                    <p className="text-[11px] text-slate-500">
                      Ajustar uma área só mexe nela. O resto do acesso continua exatamente como está.
                    </p>
                  </div>
                  <span className="rounded-full border border-[#e3e8f2] bg-[#f9fbfe] px-2.5 py-1 text-[11px] font-bold text-slate-600">
                    {diff.ganha.length} ganha · {diff.perde.length} perde
                  </span>
                </div>

                <div className="mt-3 space-y-2">
                  {AREAS.map((area) => {
                    const info = nivelDaArea(alvo, area)
                    return (
                      <div key={area.id} className="rounded-2xl border border-[#e3e8f2] p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <b className="text-sm text-slate-900">{area.rotulo}</b>
                              {info.nivel === 'personalizado' && (
                                <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                                  Personalizado — mantido como está
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                              {area.descricao}{' '}
                              {info.nivel === 'personalizado'
                                ? 'O acesso de hoje não cabe num nível só; ele não foi achatado. Escolher um nível aqui substitui só esta área, com conferência.'
                                : FRASE_NIVEL[info.nivel]}
                            </p>
                          </div>
                          <div
                            className="flex shrink-0 overflow-hidden rounded-xl border border-[#e3e8f2]"
                            role="group"
                            aria-label={`Nível em ${area.rotulo}`}
                          >
                            {NIVEIS.map((nivel) => (
                              <button
                                key={nivel}
                                type="button"
                                onClick={() => ajustarArea(area.id, nivel)}
                                aria-pressed={info.nivel === nivel}
                                className={`px-2.5 py-1.5 text-[11px] font-bold transition-colors sm:px-3 ${
                                  info.nivel === nivel
                                    ? nivel === 'none'
                                      ? 'bg-slate-600 text-white'
                                      : nivel === 'read'
                                        ? 'bg-sky-600 text-white'
                                        : 'bg-emerald-600 text-white'
                                    : 'bg-white text-slate-500 hover:bg-[#f6faff]'
                                }`}
                              >
                                {ROTULO_NIVEL_ACESSO[nivel]}
                              </button>
                            ))}
                          </div>
                        </div>

                        {area.subareas && (
                          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                            {area.subareas.map((sub) => (
                              <li
                                key={sub.id}
                                className="rounded-xl bg-[#f9fbfe] px-2.5 py-2 text-[11px] leading-relaxed text-slate-600"
                              >
                                <b className="text-slate-800">{sub.rotulo}:</b>{' '}
                                {sub.id === 'indicadores'
                                  ? cadeados.comissoes
                                    ? 'vê e mexe nas comissões (cadeado ligado)'
                                    : info.nivel === 'none'
                                      ? 'não vê'
                                      : 'só vê as comissões'
                                  : ROTULO_NIVEL_ACESSO[info.nivel]}
                                {sub.nota && <span className="block text-slate-400">{sub.nota}</span>}
                              </li>
                            ))}
                          </ul>
                        )}

                        {info.nivel === 'operate' && (
                          <label className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-slate-600">
                            <input
                              type="checkbox"
                              className="accent-red-600"
                              checked={info.excluir}
                              onChange={(e) => alternarExcluir(area.id, e.target.checked)}
                            />
                            <Lock size={12} className="text-slate-400" />
                            Pode excluir em {area.rotulo}
                            {info.excluirParcial && (
                              <span className="font-normal text-violet-600">
                                (hoje só parte das exclusões está ligada — personalizado)
                              </span>
                            )}
                          </label>
                        )}
                      </div>
                    )
                  })}
                </div>

                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
                  <b className="flex items-center gap-1.5 text-xs font-black text-amber-900">
                    <Lock size={13} /> Cadeados sensíveis
                  </b>
                  <div className="mt-2 grid gap-2 text-[11px] font-semibold text-slate-700 sm:grid-cols-2">
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-amber-600"
                        checked={cadeados.valores}
                        onChange={(e) => alternarCadeado('valores', e.target.checked)}
                      />
                      Valores do escritório
                      <span className="font-normal text-slate-500">
                        contas a receber e fluxo de caixa
                      </span>
                    </label>
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-amber-600"
                        checked={cadeados.comissoes}
                        onChange={(e) => alternarCadeado('comissoes', e.target.checked)}
                      />
                      Comissões de indicadores
                      <span className="font-normal text-slate-500">criar e editar comissões</span>
                    </label>
                    <label className="flex items-start gap-2 opacity-70">
                      <input type="checkbox" className="mt-0.5" checked={false} disabled />
                      Cadastro de menor
                      <span className="font-normal text-slate-500">
                        desligado para todo mundo até você definir quem pode ver
                      </span>
                    </label>
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-red-600"
                        checked={cadeados.excluirAlguma}
                        onChange={(e) => alternarCadeado('excluir', e.target.checked)}
                      />
                      Excluir registros
                      <span className="font-normal text-slate-500">
                        nas áreas em que já pode mexer, com confirmação
                      </span>
                    </label>
                  </div>
                  <div className="mt-3 border-t border-amber-200/70 pt-3">
                    <b className="flex items-center gap-1.5 text-xs font-black text-amber-900">
                      <Lock size={13} /> Cofre por área
                    </b>
                    <p className="mt-1 text-[11px] font-normal leading-relaxed text-amber-900/80">
                      Segredos guardados na ficha (ex.: Senha do Meu INSS no Previdenciário).
                      Ninguém ganha por perfil pronto nem por ver Parceiros: é pessoa a pessoa,
                      área a área. Sem o cadeado, o campo de cofre nem aparece para a pessoa.
                    </p>
                    {areasJuridicasErro ? (
                      <p className="mt-2 text-[11px] font-semibold text-amber-900">
                        Não foi possível carregar as áreas jurídicas desta organização.
                      </p>
                    ) : areasJuridicas.length === 0 ? (
                      <p className="mt-2 text-[11px] font-semibold text-amber-900">
                        Nenhuma área jurídica habilitada nesta organização/ambiente.
                      </p>
                    ) : (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        {areasJuridicas.map((area) => {
                          const estado = estadoCadeadoCofre(alvo, area.codigo)
                          return (
                            <label key={area.codigo} className="flex items-center justify-between gap-2 rounded-xl bg-white/70 px-2.5 py-2 text-[11px] font-semibold text-slate-700">
                              <span>Cofre {area.nome}</span>
                              <select
                                className="rounded-lg border border-[#e3e8f2] bg-white px-2 py-1 text-[11px] font-bold text-slate-600"
                                value={estado}
                                aria-label={`Cofre da área ${area.nome}`}
                                onChange={(e) => alternarCofre(area.codigo, area.nome, e.target.value as 'off' | 'revelar' | 'mexer')}
                              >
                                <option value="off">Trancado</option>
                                <option value="revelar">Pode revelar</option>
                                <option value="mexer">Revelar e trocar</option>
                              </select>
                            </label>
                          )
                        })}
                      </div>
                    )}
                  </div>
                  {(membro.keys || []).includes(MINOR_SLUG) && (
                    <p className="mt-2 text-[11px] font-semibold text-amber-900">
                      Hoje esta pessoa tem o cadastro de menor ligado. Ao aplicar, ele será
                      desligado — isso aparece na conferência, não acontece em silêncio.
                    </p>
                  )}
                </div>
              </section>

              <section className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4" aria-live="polite">
                <b className="flex items-center gap-1.5 text-sm font-black text-emerald-900">
                  <ShieldCheck size={15} /> Resumo ao vivo
                </b>
                <p className="mt-1 text-sm font-semibold leading-relaxed text-emerald-900">
                  {resumoFrase(alvo)}
                </p>
                <p className="mt-2 text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                  Prévia do menu da pessoa
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {menu.length === 0 && (
                    <span className="text-xs text-slate-500">Nenhum item de menu visível.</span>
                  )}
                  {menu.map((item) => (
                    <span
                      key={item}
                      className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800"
                    >
                      {item}
                    </span>
                  ))}
                </div>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setConferindo('um')}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-cyan-600"
                  >
                    <Check size={15} /> Conferir e aplicar para {membro.name.split(' ')[0]}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConferindo('varios')}
                    disabled={varios.length === 0}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-bold text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Users size={15} /> Aplicar a vários ({varios.length} marcada
                    {varios.length === 1 ? '' : 's'})
                  </button>
                </div>
              </section>

              {resultados && (
                <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4" aria-live="polite">
                  <b className="text-sm font-black text-slate-900">Relatório da aplicação</b>
                  <ul className="mt-2 space-y-1.5 text-xs">
                    {resultados.map((r) => (
                      <li
                        key={r.user_id}
                        className={`flex items-start gap-2 rounded-xl px-3 py-2 ${
                          r.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-900'
                        }`}
                      >
                        {r.ok ? <Check size={14} className="mt-0.5 shrink-0" /> : <X size={14} className="mt-0.5 shrink-0" />}
                        <span>
                          <b>{nomeDe(r.user_id)}:</b>{' '}
                          {r.ok
                            ? `aplicado e conferido (+${r.ganha ?? 0} ganha, −${r.perde ?? 0} perde).`
                            : `${r.erro || 'não aplicado.'} ${
                                r.restaurado
                                  ? 'O acesso anterior foi restaurado e conferido.'
                                  : 'Confira o acesso desta pessoa antes de tentar de novo.'
                              }`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}

          <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
            <b className="flex items-center gap-1.5 text-sm font-black text-slate-900">
              <History size={15} /> Histórico de mudanças
            </b>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {empresa?.name || 'Organização'} · {environment === 'test' ? 'homologação' : 'produção'}.
              Quem aplicou, para quem e o que mudou.
            </p>
            {historicoIndisponivel ? (
              <p className="mt-2 text-xs text-slate-500">
                O histórico ainda não está disponível nesta base. As mudanças continuam sendo
                registradas; quando a leitura estiver liberada, elas aparecem aqui.
              </p>
            ) : historico.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                Nenhuma mudança registrada ainda nesta organização e ambiente.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                {historico.slice(0, 12).map((h, i) => {
                  const meta = h.new_data || {}
                  const alvoId = Number(meta.user_id)
                  const ganha = Array.isArray(meta.ganha) ? meta.ganha.length : null
                  const perde = Array.isArray(meta.perde) ? meta.perde.length : null
                  return (
                    <li key={i} className="rounded-xl bg-[#f9fbfe] px-3 py-2">
                      <b className="text-slate-800">
                        {new Date(h.created_at).toLocaleString('pt-BR')}
                      </b>{' '}
                      · {h.action === 'access.apply' ? 'Acesso aplicado' : h.action}
                      {Number.isFinite(alvoId) && alvoId > 0 ? ` para ${nomeDe(alvoId)}` : ''}
                      {ganha != null && perde != null ? ` (+${ganha} ganha, −${perde} perde)` : ''}
                      {h.performed_by ? ` · por ${nomeDe(Number(h.performed_by))}` : ''}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {conferindo && membro && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Conferir antes de aplicar">
          <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-xl sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900">Conferir antes de aplicar</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  {conferindo === 'um'
                    ? `${membro.name} · ${empresa?.name} · ${environment === 'test' ? 'homologação' : 'produção'}`
                    : `${varios.length} pessoa(s) · ${empresa?.name} · ${environment === 'test' ? 'homologação' : 'produção'}. Cada pessoa é tudo-ou-nada: se uma falhar, o acesso anterior dela é restaurado e o relatório mostra.`}
                </p>
              </div>
              <button type="button" onClick={() => setConferindo(null)} aria-label="Fechar" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>

            <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">
              {resumoFrase(alvo)}
            </p>
            {perfilBanco && (
              <p className="mt-2 text-xs text-slate-600">
                Perfil base: <b>{perfilBanco.name}</b> ({environment === 'test' ? 'homologação' : 'produção'}),
                com os ajustes por área por cima.
              </p>
            )}
            {conferindo === 'varios' && (
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {varios.map((id) => {
                  const m = members.find((x) => x.user_id === id)
                  const d = m ? diffAcesso(m.keys || [], alvo) : { ganha: [], perde: [] }
                  return (
                    <li key={id} className="rounded-lg bg-[#f9fbfe] px-2.5 py-1.5">
                      <b className="text-slate-800">{nomeDe(id)}:</b> +{d.ganha.length} ganha, −
                      {d.perde.length} perde
                    </li>
                  )
                })}
              </ul>
            )}
            {conferindo === 'um' && (
              <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                <div className="rounded-xl bg-[#f9fbfe] p-2.5">
                  <b className="text-emerald-700">Passa a poder ({diff.ganha.length})</b>
                  <ul className="mt-1 space-y-0.5 text-slate-600">
                    {diff.ganha.slice(0, 12).map((s) => (
                      <li key={s}>{traduzirSlug(s)}</li>
                    ))}
                    {diff.ganha.length > 12 && <li>… e mais {diff.ganha.length - 12}</li>}
                    {diff.ganha.length === 0 && <li>Nada novo.</li>}
                  </ul>
                </div>
                <div className="rounded-xl bg-[#f9fbfe] p-2.5">
                  <b className="text-red-700">Deixa de poder ({diff.perde.length})</b>
                  <ul className="mt-1 space-y-0.5 text-slate-600">
                    {diff.perde.slice(0, 12).map((s) => (
                      <li key={s}>{traduzirSlug(s)}</li>
                    ))}
                    {diff.perde.length > 12 && <li>… e mais {diff.perde.length - 12}</li>}
                    {diff.perde.length === 0 && <li>Nada é retirado.</li>}
                  </ul>
                </div>
              </div>
            )}
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
              Depois de gravar, o sistema relê o acesso e confere. Se não bater, restaura o
              anterior e avisa. O cadastro de menor continua desligado.
            </p>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setConferindo(null)}
                className="rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-200"
              >
                Voltar e ajustar
              </button>
              <button
                type="button"
                disabled={aplicando}
                onClick={() => void aplicar(conferindo)}
                className="rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-cyan-600 disabled:opacity-50"
              >
                {aplicando ? 'Aplicando e conferindo…' : 'Aplicar agora'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
