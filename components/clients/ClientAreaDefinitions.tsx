'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertTriangle, CheckCircle2, Loader2, Pencil, Plus, RefreshCw, ShieldAlert, Trash2, X,
} from 'lucide-react'
import { BTN_ICON, BTN_PRIMARY, BTN_SECONDARY } from '@/lib/button-styles'

type Definicao = {
  id: string
  field_key: string
  label: string
  value_type: string
  cardinality: string
  is_required: boolean
  group_key: string | null
  options: string[]
  validation: Record<string, unknown>
  searchable: boolean
  search_mode: string | null
  sensitivity: string
  can_read: boolean
  can_update: boolean
  state: 'draft' | 'active' | 'retired'
  version: number
  retired_at: string | null
  retirement_reason: string | null
}

const FORM_VAZIO = {
  label: '', field_key: '', value_type: 'text', cardinality: 'single', is_required: false,
  optionsText: '', searchable: false, search_mode: '', sensitivity: 'ordinary',
  can_read: true, can_update: true,
}

/** Código interno sugerido a partir do nome: sem acento, minúsculo, [a-z0-9_]. */
function slugifyCampo(raw: string): string {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 63)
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

const TIPOS_CAMPO = [
  { valor: 'text', rotulo: 'Texto livre', ajuda: 'Nomes, observações e qualquer texto corrido.' },
  { valor: 'number', rotulo: 'Número', ajuda: 'Valores numéricos, como quantias ou contagens.' },
  { valor: 'date', rotulo: 'Data', ajuda: 'Uma data (dia/mês/ano).' },
  { valor: 'boolean', rotulo: 'Sim ou Não', ajuda: 'Uma marcação de verdadeiro/falso.' },
  { valor: 'option', rotulo: 'Uma opção da lista', ajuda: 'Escolha de apenas uma opção entre as cadastradas.' },
  { valor: 'multi_option', rotulo: 'Várias opções da lista', ajuda: 'Permite marcar mais de uma opção.' },
]
const CARDINALIDADES = [
  { valor: 'single', rotulo: 'Um valor só', ajuda: 'O campo guarda apenas um valor.' },
  { valor: 'multiple', rotulo: 'Vários valores', ajuda: 'Permite uma lista de valores no mesmo campo.' },
]
const SENSIBILIDADES = [
  { valor: 'ordinary', rotulo: 'Comum', ajuda: 'Informação geral, sem dado pessoal.' },
  { valor: 'personal', rotulo: 'Dado pessoal', ajuda: 'Nome, e-mail, telefone ou documento (LGPD).' },
  { valor: 'sensitive', rotulo: 'Dado sensível', ajuda: 'Saúde, biometria, religião ou origem (LGPD, art. 11).' },
  { valor: 'financial', rotulo: 'Financeiro', ajuda: 'Valores, contas e pagamentos.' },
]
const MODOS_BUSCA = [
  { valor: '', rotulo: 'Contém (padrão)', ajuda: 'Encontra o termo em qualquer parte do texto.' },
  { valor: 'exact', rotulo: 'Igual ao termo', ajuda: 'Só encontra quando o valor é exatamente o termo.' },
  { valor: 'prefix', rotulo: 'Começa com o termo', ajuda: 'Encontra valores que começam com o termo.' },
  { valor: 'contains', rotulo: 'Contém o termo', ajuda: 'Encontra o termo em qualquer parte do texto.' },
]
function ajudaDe(lista: Array<{ valor: string; ajuda: string }>, valor: string): string {
  return lista.find((x) => x.valor === valor)?.ajuda || ''
}

export function ClientAreaDefinitions({ clientId, lawAreaId, lawAreaName, podeExcluir, onChanged }: {
  clientId: number
  lawAreaId: number
  lawAreaName: string
  podeExcluir: boolean
  onChanged?: () => void
}) {
  const [itens, setItens] = useState<Definicao[]>([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [form, setForm] = useState({ ...FORM_VAZIO })
  const [editando, setEditando] = useState<Definicao | null>(null)
  const [formAberto, setFormAberto] = useState(false)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [retirando, setRetirando] = useState<Definicao | null>(null)
  const [motivo, setMotivo] = useState('')
  const [dependencias, setDependencias] = useState<{ item: Definicao; dados: any } | null>(null)

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro('')
    try {
      const data = await api<{ items: Definicao[] }>({ action: 'definitions', client_id: clientId, law_area_id: lawAreaId })
      setItens(data.items || [])
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar as definições.')
    } finally {
      setLoading(false)
    }
  }, [clientId, lawAreaId])

  useEffect(() => { void carregar() }, [carregar])

  function abrirNovo() {
    setEditando(null)
    setForm({ ...FORM_VAZIO })
    setFormAberto(true)
  }

  function abrirEdicao(item: Definicao) {
    setEditando(item)
    setForm({
      label: item.label, field_key: item.field_key, value_type: item.value_type,
      cardinality: item.cardinality, is_required: item.is_required,
      optionsText: (item.options || []).join(', '), searchable: item.searchable,
      search_mode: item.search_mode || '', sensitivity: item.sensitivity,
      can_read: item.can_read, can_update: item.can_update,
    })
    setFormAberto(true)
  }

  async function salvar() {
    setOcupado('form')
    try {
      await api({
        action: 'definition_save',
        definition_id: editando?.id ?? null,
        law_area_id: lawAreaId,
        field_key: form.field_key,
        label: form.label,
        value_type: form.value_type,
        cardinality: form.cardinality,
        is_required: form.is_required,
        options: ['option', 'multi_option'].includes(form.value_type)
          ? form.optionsText.split(',').map((x) => x.trim()).filter(Boolean)
          : [],
        searchable: form.searchable,
        search_mode: form.searchable ? (form.search_mode || 'contains') : null,
        sensitivity: form.sensitivity,
        can_read: form.can_read,
        can_update: form.can_update,
      })
      toast.success(editando ? 'Definição atualizada.' : 'Definição criada como rascunho.')
      setFormAberto(false)
      setEditando(null)
      await carregar()
      onChanged?.()
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível salvar a definição.')
    } finally {
      setOcupado(null)
    }
  }

  async function ativar(item: Definicao) {
    if (!window.confirm(`Ativar o campo "${item.label}"? Ele passa a aparecer para preenchimento na área ${lawAreaName}.`)) return
    setOcupado(item.id)
    try {
      await api({ action: 'definition_activate', definition_id: item.id })
      toast.success('Campo ativado.')
      await carregar()
      onChanged?.()
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível ativar.')
    } finally {
      setOcupado(null)
    }
  }

  async function confirmarRetirada() {
    if (!retirando) return
    setOcupado(retirando.id)
    try {
      await api({ action: 'definition_retire', definition_id: retirando.id, reason: motivo })
      toast.success('Campo retirado. Valores históricos preservados.')
      setRetirando(null)
      setMotivo('')
      await carregar()
      onChanged?.()
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível retirar.')
    } finally {
      setOcupado(null)
    }
  }

  async function verDependencias(item: Definicao) {
    setOcupado(item.id)
    try {
      const dados = await api({ action: 'definition_dependencies', definition_id: item.id })
      setDependencias({ item, dados })
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível verificar as dependências.')
    } finally {
      setOcupado(null)
    }
  }

  async function excluir(item: Definicao) {
    if (!window.confirm(`Excluir DEFINITIVAMENTE o campo "${item.label}"? Só é permitido sem valores, grupos ou auditoria.`)) return
    setOcupado(item.id)
    try {
      await api({ action: 'definition_delete', definition_id: item.id })
      toast.success('Definição excluída definitivamente.')
      setDependencias(null)
      await carregar()
      onChanged?.()
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível excluir.')
    } finally {
      setOcupado(null)
    }
  }

  return (
    <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="ij-break min-w-0 text-xs font-bold text-blue-900">
          Gestão de campos personalizados · {lawAreaName}
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto max-sm:[&>button]:flex-1">
          <button type="button" className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0`} onClick={() => void carregar()} aria-label="Atualizar definições">
            <RefreshCw className="mr-1 h-3.5 w-3.5" /> Atualizar
          </button>
          <button type="button" className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`} onClick={abrirNovo}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Novo campo
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-xs text-slate-500" role="status"><Loader2 className="h-4 w-4 animate-spin" /> Carregando definições...</div>
      ) : erro ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700" role="alert">
          <AlertTriangle className="h-4 w-4" /> {erro}
          <button type="button" className="ml-auto inline-flex min-h-[44px] shrink-0 items-center font-bold underline md:min-h-0" onClick={() => void carregar()}>Tentar de novo</button>
        </div>
      ) : itens.length === 0 ? (
        <p className="py-3 text-xs text-slate-500">Nenhum campo personalizado nesta área. Crie o primeiro.</p>
      ) : (
        <ul className="space-y-1">
          {itens.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 break-words text-sm font-semibold text-slate-800">{item.label}</span>
                  <code className="ij-break max-w-full rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{item.field_key}</code>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-500">{item.value_type} · {item.cardinality}</span>
                  {item.state === 'active' && <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700"><CheckCircle2 className="h-3 w-3" /> ativo</span>}
                  {item.state === 'draft' && <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">rascunho</span>}
                  {item.state === 'retired' && <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500" title={item.retirement_reason || ''}>retirado</span>}
                </div>
                <div className="text-[10px] text-slate-400">v{item.version}{item.searchable ? ' · pesquisável (' + item.search_mode + ')' : ''} · {item.sensitivity}</div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1">
                {item.state === 'draft' && (
                  <button type="button" className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`} title="Ativar" aria-label={`Ativar ${item.label}`} disabled={ocupado === item.id} onClick={() => void ativar(item)}>
                    <CheckCircle2 className="h-4 w-4" />
                  </button>
                )}
                {item.state !== 'retired' && (
                  <>
                    <button type="button" className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`} title="Editar" aria-label={`Editar ${item.label}`} onClick={() => abrirEdicao(item)}>
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button type="button" className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`} title="Retirar (preserva histórico)" aria-label={`Retirar ${item.label}`} onClick={() => { setRetirando(item); setMotivo('') }}>
                      <X className="h-4 w-4" />
                    </button>
                  </>
                )}
                {podeExcluir && (
                  <button type="button" className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`} title="Ver dependências / excluir" aria-label={`Dependências de ${item.label}`} disabled={ocupado === item.id} onClick={() => void verDependencias(item)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {formAberto && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="form-campo-titulo">
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5 sm:py-4">
              <h4 id="form-campo-titulo" className="ij-break min-w-0 text-sm font-bold text-slate-900">{editando ? 'Editar campo' : 'Novo campo personalizado'} · {lawAreaName}</h4>
              <button type="button" className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`} onClick={() => setFormAberto(false)} aria-label="Fechar"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid gap-3 px-3.5 py-3.5 sm:gap-4 sm:grid-cols-2 sm:px-5 sm:py-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500" htmlFor="def-label">Nome do campo (como aparece na tela)</label>
                <input id="def-label" className="min-h-[44px] w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm md:min-h-0" maxLength={120} placeholder="Ex.: Número do benefício" value={form.label} onChange={(e) => {
                  const label = e.target.value
                  setForm((f) => ({
                    ...f,
                    label,
                    // Sugere o código enquanto ele não foi ajustado à mão.
                    field_key: !editando && (f.field_key === '' || f.field_key === slugifyCampo(f.label))
                      ? slugifyCampo(label)
                      : f.field_key,
                  }))
                }} />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500" htmlFor="def-key">Código interno</label>
                <input id="def-key" className="min-h-[44px] w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm disabled:bg-slate-50 md:min-h-0" maxLength={63} disabled={!!editando} placeholder="Ex.: numero_beneficio" value={form.field_key} onChange={(e) => setForm({ ...form, field_key: e.target.value })} />
                <p className="mt-1 text-[10px] text-slate-500">{editando ? 'Não pode ser alterado depois de criado.' : 'Sugerido a partir do nome; você pode ajustar. Só letras minúsculas, números e _. Usado pelo sistema; não muda depois.'}</p>
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500" htmlFor="def-tipo">Que tipo de informação será guardada?</label>
                <select id="def-tipo" className="min-h-[44px] w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm md:min-h-0" value={form.value_type} onChange={(e) => setForm({ ...form, value_type: e.target.value })}>
                  {TIPOS_CAMPO.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
                </select>
                <p className="mt-1 text-[10px] text-slate-500">{ajudaDe(TIPOS_CAMPO, form.value_type)}</p>
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500" htmlFor="def-card">Quantos valores o campo aceita?</label>
                <select id="def-card" className="min-h-[44px] w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm md:min-h-0" value={form.cardinality} onChange={(e) => setForm({ ...form, cardinality: e.target.value })}>
                  {CARDINALIDADES.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
                </select>
                <p className="mt-1 text-[10px] text-slate-500">{ajudaDe(CARDINALIDADES, form.cardinality)}</p>
              </div>
              {['option', 'multi_option'].includes(form.value_type) && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500" htmlFor="def-opcoes">Opções disponíveis (separadas por vírgula)</label>
                  <input id="def-opcoes" className="min-h-[44px] w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm md:min-h-0" placeholder="Ex.: Aprovado, Em análise, Indeferido" value={form.optionsText} onChange={(e) => setForm({ ...form, optionsText: e.target.value })} />
                  <p className="mt-1 text-[10px] text-slate-500">Cada opção vira uma escolha para quem preencher o campo.</p>
                </div>
              )}
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500" htmlFor="def-sens">Que tipo de informação é?</label>
                <select id="def-sens" className="min-h-[44px] w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm md:min-h-0" value={form.sensitivity} onChange={(e) => setForm({ ...form, sensitivity: e.target.value })}>
                  {SENSIBILIDADES.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
                </select>
                <p className="mt-1 text-[10px] text-slate-500">{ajudaDe(SENSIBILIDADES, form.sensitivity)}</p>
              </div>
              <div className="flex flex-col gap-2 text-sm text-slate-700">
                <label className="flex min-h-[44px] items-center gap-2 md:min-h-0"><input type="checkbox" checked={form.is_required} onChange={(e) => setForm({ ...form, is_required: e.target.checked })} /> Preenchimento obrigatório</label>
                <label className="flex min-h-[44px] items-center gap-2 md:min-h-0"><input type="checkbox" checked={form.can_read} onChange={(e) => setForm({ ...form, can_read: e.target.checked })} /> Pode ser visualizado</label>
                <label className="flex min-h-[44px] items-center gap-2 md:min-h-0"><input type="checkbox" checked={form.can_update} onChange={(e) => setForm({ ...form, can_update: e.target.checked })} /> Pode ser alterado</label>
              </div>
              <div className="flex flex-col gap-2 text-sm text-slate-700">
                <label className="flex min-h-[44px] items-center gap-2 md:min-h-0"><input type="checkbox" checked={form.searchable} onChange={(e) => setForm({ ...form, searchable: e.target.checked })} /> Pode ser usado na busca</label>
                {form.searchable && (
                  <>
                    <select className="min-h-[44px] w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm md:min-h-0 md:w-auto" value={form.search_mode} onChange={(e) => setForm({ ...form, search_mode: e.target.value })} aria-label="Como a busca deve encontrar o valor">
                      {MODOS_BUSCA.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
                    </select>
                    <p className="text-[10px] text-slate-500">{ajudaDe(MODOS_BUSCA, form.search_mode || '')}</p>
                  </>
                )}
              </div>
            </div>
            <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-5 sm:py-3">
              <button type="button" className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0`} onClick={() => setFormAberto(false)}>Cancelar</button>
              <button type="button" className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`} disabled={ocupado === 'form'} onClick={() => void salvar()}>
                {ocupado === 'form' ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {retirando && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center overflow-y-auto bg-slate-900/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="retirar-titulo">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:my-auto sm:rounded-2xl sm:p-5">
            <h4 id="retirar-titulo" className="ij-break text-sm font-bold text-slate-900">Retirar “{retirando.label}”?</h4>
            <p className="mt-1 text-xs text-slate-500">O campo deixa de aceitar novos preenchimentos. Valores e auditoria existentes são preservados.</p>
            <label className="mb-1 mt-3 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500" htmlFor="retirar-motivo">Motivo (obrigatório)</label>
            <textarea id="retirar-motivo" rows={3} maxLength={300} className="min-h-[44px] w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm md:min-h-0" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            <div className="mt-3 flex flex-wrap justify-end gap-2 max-sm:[&>button]:flex-1">
              <button type="button" className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0`} onClick={() => setRetirando(null)}>Cancelar</button>
              <button type="button" className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`} disabled={motivo.trim().length < 5 || ocupado === retirando.id} onClick={() => void confirmarRetirada()}>Retirar</button>
            </div>
          </div>
        </div>
      )}

      {dependencias && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center overflow-y-auto bg-slate-900/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="deps-titulo">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:my-auto sm:rounded-2xl sm:p-5">
            <h4 id="deps-titulo" className="ij-break flex items-center gap-2 text-sm font-bold text-slate-900"><ShieldAlert className="h-4 w-4 text-amber-600" /> Dependências de “{dependencias.item.label}”</h4>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl border border-slate-200 p-2"><div className="text-lg font-black">{dependencias.dados.values}</div>valores</div>
              <div className="rounded-xl border border-slate-200 p-2"><div className="text-lg font-black">{dependencias.dados.audit}</div>auditoria</div>
              <div className="rounded-xl border border-slate-200 p-2"><div className="text-lg font-black">{dependencias.dados.groups}</div>grupos</div>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              {dependencias.dados.can_delete
                ? 'Sem dependências: a exclusão definitiva é permitida para superadmin autorizado.'
                : 'Com dependências: use a retirada lógica para preservar o histórico.'}
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2 max-sm:[&>button]:flex-1">
              <button type="button" className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0`} onClick={() => setDependencias(null)}>Fechar</button>
              {dependencias.dados.can_delete && (
                <button type="button" className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`} disabled={ocupado === dependencias.item.id} onClick={() => void excluir(dependencias.item)}>
                  Excluir definitivamente
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
