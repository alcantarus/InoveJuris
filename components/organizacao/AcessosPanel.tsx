'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Calculator,
  CalendarDays,
  Check,
  ClipboardList,
  Crown,
  Eye,
  FileSignature,
  FileText,
  Gavel,
  History,
  KeyRound,
  LayoutGrid,
  ListChecks,
  Lock,
  Menu,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  UserRound,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  AREAS,
  MINOR_SLUG,
  PRESETS,
  ROTULO_NIVEL_ACESSO,
  alvoDoPreset,
  alvoParaLote,
  alvoSemCofre,
  aplicarCadeado,
  aplicarCadeadoCofre,
  aplicarCadeadoGoogle,
  aplicarNivel,
  aplicarValores,
  cadeadosDe,
  compararPresets,
  diffAcesso,
  distribuicaoPreset,
  estadoCadeadoCofre,
  estadoCadeadoGoogle,
  estadoInicialAcessos,
  efetivoDoMembro,
  filtrarHistorico,
  fraseConsequencia,
  fraseMudancas,
  frasesMudancas,
  ganhosSensiveis,
  menorLigadoHoje,
  nivelDaArea,
  perfilBancoDoPreset,
  perfilFoiAjustado,
  previaMenu,
  resumoAreas,
  resumoFrase,
  rotuloPerfil,
  traduzirHistorico,
  traduzirSlug,
  type GanhoSensivel,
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
  frase?: string
}
type HistoricoItem = {
  action: string
  performed_by: number | null
  created_at: string
  new_data: Record<string, unknown> | null
}
type Confirmacao = {
  titulo: string
  descricao: string
  ganhos: GanhoSensivel[]
  rotuloConfirmar: string
  acao: () => void
}
type Aba = 'ajustar' | 'comparar' | 'varios' | 'historico'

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

const AREA_ICON: Record<string, LucideIcon> = {
  parceiros: Users,
  documentos: FileText,
  processos: Gavel,
  contratos: FileSignature,
  financeiro: Wallet,
  agenda: CalendarDays,
  relatorios: BarChart3,
  usuarios: UserCog,
}
const PRESET_ICON: Record<string, LucideIcon> = {
  socio: Crown,
  advogado: Scale,
  assistente: ClipboardList,
  financeiro: Calculator,
  leitura: Eye,
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return '?'
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase()
  return `${partes[0][0]}${partes[partes.length - 1][0]}`.toUpperCase()
}
const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] || nome

/** Cabeçalho numerado uniforme dos 3 passos, com estado feito/atual/pendente. */
function PassoHeader({
  numero,
  titulo,
  descricao,
  estado,
  icon: Icon,
}: {
  numero: number
  titulo: string
  descricao: string
  estado: 'feito' | 'atual' | 'pendente'
  icon: LucideIcon
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-black ${
          estado === 'feito'
            ? 'bg-emerald-600 text-white'
            : estado === 'atual'
              ? 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
              : 'border border-[#e3e8f2] bg-[#f9fbfe] text-slate-400'
        }`}
        aria-hidden
      >
        {estado === 'feito' ? <Check size={17} /> : numero}
      </span>
      <div className="min-w-0">
        <h3 className="flex flex-wrap items-center gap-2 text-base font-black tracking-tight text-slate-900">
          <Icon size={17} className="shrink-0 text-blue-600" />
          Passo {numero} · {titulo}
          <span
            className={`rounded-full border px-2 py-0.5 text-xs font-bold ${
              estado === 'feito'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : estado === 'atual'
                  ? 'border-blue-200 bg-blue-50 text-blue-700'
                  : 'border-[#e3e8f2] bg-white text-slate-400'
            }`}
          >
            {estado === 'feito' ? 'Feito' : estado === 'atual' ? 'Você está aqui' : 'A seguir'}
          </span>
        </h3>
        <p className="mt-0.5 text-[13px] leading-relaxed text-slate-500">{descricao}</p>
      </div>
    </div>
  )
}

/** Segmentado Não vê / Só vê / Pode mexer, igual em áreas, valores e cofre. */
function Segmentado<T extends string>({
  opcoes,
  valor,
  onChange,
  rotuloGrupo,
}: {
  opcoes: Array<{ valor: T; rotulo: string; cor: string }>
  valor: T | null
  onChange: (valor: T) => void
  rotuloGrupo: string
}) {
  return (
    <div
      className="flex w-full shrink-0 overflow-hidden rounded-xl border border-[#e3e8f2] sm:w-auto"
      role="group"
      aria-label={rotuloGrupo}
    >
      {opcoes.map((opcao) => (
        <button
          key={opcao.valor}
          type="button"
          onClick={() => onChange(opcao.valor)}
          aria-pressed={valor === opcao.valor}
          className={`min-h-[44px] min-w-0 flex-1 px-2 py-2 text-[12.5px] font-bold leading-tight transition-colors md:min-h-0 sm:flex-none sm:px-3 sm:text-[13px] ${
            valor === opcao.valor ? opcao.cor : 'bg-white text-slate-500 hover:bg-[#f6faff]'
          }`}
        >
          {opcao.rotulo}
        </button>
      ))}
    </div>
  )
}
const OPCOES_NIVEL: Array<{ valor: Nivel; rotulo: string; cor: string }> = [
  { valor: 'none', rotulo: 'Não vê', cor: 'bg-slate-600 text-white' },
  { valor: 'read', rotulo: 'Só vê', cor: 'bg-sky-600 text-white' },
  { valor: 'operate', rotulo: 'Pode mexer', cor: 'bg-emerald-600 text-white' },
]

/** Checkbox com estado indeterminado de verdade (cadeado ligado em parte). */
function CheckboxParcial({
  checked,
  parcial,
  onChange,
  ariaLabel,
  disabled,
}: {
  checked: boolean
  parcial?: boolean
  onChange: (ligado: boolean) => void
  ariaLabel: string
  disabled?: boolean
}) {
  return (
    <input
      type="checkbox"
      className="mt-0.5 h-4 w-4 shrink-0 accent-amber-600"
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      ref={(el) => {
        if (el) el.indeterminate = Boolean(parcial)
      }}
      onChange={(e) => onChange(e.target.checked)}
    />
  )
}

/** Modal no padrão Synapse (cabeçalho com barra em gradiente). */
function ModalSynapse({
  titulo,
  descricao,
  onClose,
  children,
}: {
  titulo: string
  descricao?: string
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
    >
      <div className="max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl bg-white shadow-xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#e3e8f2] bg-[#f9fbfe] px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2.5 text-lg font-extrabold leading-tight tracking-tight text-slate-900">
              <span className="h-5 w-1 shrink-0 rounded-full bg-gradient-to-b from-blue-600 to-cyan-500" aria-hidden />
              {titulo}
            </h3>
            {descricao && <p className="mt-1 text-[13px] leading-relaxed text-slate-500">{descricao}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 md:h-auto md:w-auto md:p-1.5"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-4 sm:p-5">{children}</div>
      </div>
    </div>
  )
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
  const [aba, setAba] = useState<Aba>('ajustar')
  const [busca, setBusca] = useState('')
  const [membroId, setMembroId] = useState<number | null>(null)
  const membro = members.find((m) => m.user_id === membroId) || null
  const [presetId, setPresetId] = useState<string | null>(null)
  const [alvo, setAlvo] = useState<string[]>([])
  const [alvoBasePreset, setAlvoBasePreset] = useState<string[]>([])
  const [varios, setVarios] = useState<number[]>([])
  const [conferindo, setConferindo] = useState<'um' | 'varios' | null>(null)
  const [confirmacaoLote, setConfirmacaoLote] = useState(false)
  const [confirmacao, setConfirmacao] = useState<Confirmacao | null>(null)
  const [aplicando, setAplicando] = useState(false)
  const [resultados, setResultados] = useState<Resultado[] | null>(null)
  const [historico, setHistorico] = useState<HistoricoItem[]>([])
  const [historicoIndisponivel, setHistoricoIndisponivel] = useState(false)
  const [historicoTodas, setHistoricoTodas] = useState(false)
  const [compararA, setCompararA] = useState('assistente')
  const [compararB, setCompararB] = useState('financeiro')
  const [areasJuridicas, setAreasJuridicas] = useState<Array<{ id: number; nome: string; codigo: string }>>([])
  const [areasJuridicasErro, setAreasJuridicasErro] = useState(false)
  // Acesso de hoje já conferido após aplicar: a tela nunca volta ao estado
  // velho enquanto a lista de membros recarrega (F4).
  const [hojeConferido, setHojeConferido] = useState<{ userId: number; keys: string[]; roleId: number | null } | null>(null)

  const orgAnteriorRef = useRef<string | null>(null)
  const ignorarInicialRef = useRef<number | null>(null)
  const initialRef = useRef<number | null>(null)
  initialRef.current = initialMemberId ?? null

  const resetCompleto = useCallback(() => {
    const inicial = estadoInicialAcessos()
    setBusca(inicial.busca)
    setMembroId(inicial.membroId)
    setPresetId(inicial.presetId)
    setAlvo(inicial.alvo)
    setAlvoBasePreset(inicial.alvoBasePreset)
    setVarios(inicial.varios)
    setConferindo(null)
    setConfirmacao(null)
    setConfirmacaoLote(false)
    setResultados(null)
    setHistoricoTodas(false)
    setHojeConferido(null)
    setAba('ajustar')
  }, [])

  // F4: trocar de organização zera pessoa, alvo, vários e resultados.
  // Nada da organização anterior atravessa — nem a pessoa vinda de fora,
  // que só volta a ser escolhida se for indicada de novo.
  useEffect(() => {
    if (orgAnteriorRef.current && orgAnteriorRef.current !== selectedCompany) {
      ignorarInicialRef.current = initialRef.current
      resetCompleto()
    }
    orgAnteriorRef.current = selectedCompany
  }, [selectedCompany, resetCompleto])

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

  const hojeDoMembro = useMemo(() => {
    if (!membro) return []
    if (hojeConferido && hojeConferido.userId === membro.user_id) return hojeConferido.keys
    return efetivoDoMembro(membro)
  }, [membro, hojeConferido])

  const preset = PRESETS.find((p) => p.id === presetId) || null
  const ajustado = preset ? perfilFoiAjustado(alvo, alvoBasePreset) : false
  const perfilBanco = preset ? perfilBancoDoPreset(preset, profiles, environment) : null
  const cadeados = useMemo(() => cadeadosDe(alvo), [alvo])
  const diff = useMemo(() => diffAcesso(hojeDoMembro, alvo), [hojeDoMembro, alvo])
  const pendente =
    Boolean(membro) &&
    (diff.ganha.length > 0 ||
      diff.perde.length > 0 ||
      Boolean(
      preset &&
        perfilBanco &&
        perfilBanco.id !==
          (hojeConferido && hojeConferido.userId === membro?.user_id ? hojeConferido.roleId : membro?.role_id)
    ))
  const menu = useMemo(() => previaMenu(alvo), [alvo])
  const resumo = useMemo(() => resumoAreas(alvo), [alvo])
  const filtrados = members.filter(
    (m) => !busca.trim() || `${m.name} ${m.email}`.toLowerCase().includes(busca.trim().toLowerCase())
  )
  const nomeDe = useCallback(
    (userId: number) => members.find((m) => m.user_id === userId)?.name || `Pessoa ${userId}`,
    [members]
  )

  const escolherPessoaDireto = useCallback(
    (m: AcessoMember) => {
      onSelectPerson?.(m.user_id)
      setMembroId(m.user_id)
      setPresetId(null)
      setAlvoBasePreset([])
      setResultados(null)
      setHojeConferido(null)
      setHistoricoTodas(false)
      // O alvo começa exatamente como o acesso efetivo de hoje (perfil +
      // exceções). Só o cadastro de menor sai, e isso aparece na conferência.
      setAlvo((efetivoDoMembro(m)).filter((k) => k !== MINOR_SLUG))
    },
    [onSelectPerson]
  )

  const escolherPessoa = (m: AcessoMember) => {
    if (membro && m.user_id !== membro.user_id && pendente) {
      setConfirmacao({
        titulo: `Descartar os ajustes de ${primeiroNome(membro.name)}?`,
        descricao: `Há alterações pendentes para ${membro.name} que ainda não foram aplicadas. Trocar de pessoa descarta esses ajustes.`,
        ganhos: [],
        rotuloConfirmar: 'Descartar e trocar',
        acao: () => escolherPessoaDireto(m),
      })
      return
    }
    escolherPessoaDireto(m)
  }

  useEffect(() => {
    if (initialMemberId == null || initialMemberId === membroId) return
    if (ignorarInicialRef.current === initialMemberId) return
    const m = members.find((x) => x.user_id === initialMemberId)
    if (m) escolherPessoaDireto(m)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMemberId, members])

  useEffect(() => {
    if (membroId != null && !members.some((m) => m.user_id === membroId)) {
      setMembroId(null)
      setAlvo([])
      setPresetId(null)
      setAlvoBasePreset([])
      setHojeConferido(null)
    }
    setVarios((prev) => {
      const validos = prev.filter((id) => members.some((m) => m.user_id === id))
      return validos.length === prev.length ? prev : validos
    })
  }, [members, membroId])

  const carregarHistorico = useCallback(async () => {
    if (!selectedCompany) return
    try {
      const res = await unified('history', { organization_id: selectedCompany, environment })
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

  /**
   * F2: qualquer caminho que faça a pessoa GANHAR valores, comissões,
   * excluir, Usuários ou cofre passa por confirmação em modal — perfil
   * pronto, ajuste por área ou cadeado, sem exceção.
   */
  const comConfirmacaoSensivel = (novoAlvo: string[], titulo: string, aplicar: () => void) => {
    if (!membro) return
    const ganhos = ganhosSensiveis(alvo, novoAlvo)
    if (ganhos.length === 0) {
      aplicar()
      return
    }
    setConfirmacao({
      titulo,
      descricao: `Confira o que ${membro.name} passa a poder. Nada muda até você conferir e aplicar no fim.`,
      ganhos,
      rotuloConfirmar: 'Confirmo, liberar',
      acao: aplicar,
    })
  }

  const aplicarPreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)
    if (!p || !membro) return
    if (id === presetId && !ajustado) return
    const novoAlvo = alvoDoPreset(p, efetivoDoMembro(membro))
    const aplicar = () =>
      comConfirmacaoSensivel(novoAlvo, `Aplicar o perfil ${p.rotulo} para ${primeiroNome(membro.name)}?`, () => {
        setPresetId(id)
        setAlvoBasePreset(novoAlvo)
        setAlvo(novoAlvo)
        setResultados(null)
      })
    // F5: trocar de perfil com ajustes manuais pede confirmação antes.
    if (preset && ajustado) {
      setConfirmacao({
        titulo: 'Descartar os ajustes manuais?',
        descricao: `O acesso montado é ${rotuloPerfil(preset, true)}. Aplicar o perfil ${p.rotulo} substitui os ajustes feitos à mão.`,
        ganhos: [],
        rotuloConfirmar: 'Descartar ajustes',
        acao: aplicar,
      })
      return
    }
    aplicar()
  }

  const ajustarArea = (areaId: string, nivel: Nivel) => {
    const area = AREAS.find((a) => a.id === areaId)
    if (!area || !membro) return
    const novoAlvo = aplicarNivel(alvo, area, nivel)
    comConfirmacaoSensivel(novoAlvo, `Liberar ${area.rotulo} para ${primeiroNome(membro.name)}?`, () =>
      setAlvo(novoAlvo)
    )
  }

  const alternarExcluirArea = (areaId: string, ligado: boolean) => {
    const area = AREAS.find((a) => a.id === areaId)
    if (!area || !membro) return
    const novoAlvo = aplicarNivel(alvo, area, 'operate', ligado)
    comConfirmacaoSensivel(novoAlvo, `Liberar excluir em ${area.rotulo}?`, () => setAlvo(novoAlvo))
  }

  const ajustarValores = (nivel: Nivel) => {
    if (!membro) return
    const novoAlvo = aplicarValores(alvo, nivel)
    comConfirmacaoSensivel(novoAlvo, `Liberar valores para ${primeiroNome(membro.name)}?`, () =>
      setAlvo(novoAlvo)
    )
  }

  const alternarCadeado = (cadeado: 'comissoes' | 'excluir', ligado: boolean) => {
    if (!membro) return
    const novoAlvo = aplicarCadeado(alvo, cadeado, ligado)
    comConfirmacaoSensivel(
      novoAlvo,
      cadeado === 'comissoes'
        ? `Liberar comissões para ${primeiroNome(membro.name)}?`
        : `Liberar excluir para ${primeiroNome(membro.name)}?`,
      () => setAlvo(novoAlvo)
    )
  }

  const alternarCofre = (codigo: string, nome: string, estado: 'off' | 'revelar' | 'mexer') => {
    if (!membro) return
    const novoAlvo = aplicarCadeadoCofre(alvo, codigo, estado)
    comConfirmacaoSensivel(novoAlvo, `Liberar o cofre de ${nome}?`, () => setAlvo(novoAlvo))
  }

  const alternarGoogle = (estado: 'off' | 'ver' | 'mexer') => {
    if (!membro) return
    const novoAlvo = aplicarCadeadoGoogle(alvo, estado)
    comConfirmacaoSensivel(
      novoAlvo,
      `Liberar a conta Google do escritório para ${primeiroNome(membro.name)}?`,
      () => setAlvo(novoAlvo)
    )
  }

  /** F5: desfazer volta ao acesso de hoje (menor continua desligado). */
  const desfazer = () => {
    if (!membro) return
    setPresetId(null)
    setAlvoBasePreset([])
    setAlvo(hojeDoMembro.filter((k) => k !== MINOR_SLUG))
    setResultados(null)
  }

  const aplicar = async (modo: 'um' | 'varios') => {
    if (!empresa || !membro) return
    const alvosPorPessoa: Array<{ pessoa: AcessoMember; target: string[] }> =
      modo === 'um'
        ? [{ pessoa: membro, target: alvo }]
        : varios
            .map((id) => members.find((m) => m.user_id === id))
            .filter((m): m is AcessoMember => Boolean(m))
            // F3: cofre e conta Google fora do lote — cada pessoa mantém o que tem hoje.
            .map((pessoa) => ({ pessoa, target: alvoParaLote(alvo, efetivoDoMembro(pessoa)) }))
    if (alvosPorPessoa.length === 0) {
      toast.error('Marque ao menos uma pessoa para aplicar a vários.')
      return
    }
    setAplicando(true)
    const lista: Resultado[] = []
    try {
      for (const { pessoa, target } of alvosPorPessoa) {
        const frase = fraseMudancas(pessoa.name, efetivoDoMembro(pessoa), target)
        try {
          const res = await unified('apply_access_many', {
            organization_id: empresa.id,
            environment,
            user_ids: [pessoa.user_id],
            target_keys: target,
            role_id: perfilBanco?.id ?? null,
            preset: presetId,
          })
          const r = ((res.resultados || []) as Array<Record<string, unknown>>)[0]
          lista.push({
            user_id: pessoa.user_id,
            ok: Boolean(r?.ok),
            restaurado: r?.restaurado === true,
            erro: typeof r?.erro === 'string' ? r.erro : undefined,
            frase,
          })
        } catch (err) {
          lista.push({
            user_id: pessoa.user_id,
            ok: false,
            erro: err instanceof Error ? err.message : 'Não foi possível aplicar.',
            frase,
          })
        }
      }
      setResultados(lista)
      setConferindo(null)
      setConfirmacaoLote(false)
      const ok = lista.filter((r) => r.ok).length
      if (ok === lista.length) {
        toast.success(
          lista.length === 1 ? 'Acesso aplicado e conferido.' : `Acesso aplicado e conferido para ${ok} pessoas.`
        )
      } else {
        toast.error(`${ok} de ${lista.length} aplicadas. Veja o relatório pessoa a pessoa.`)
      }
      // F4: o que foi conferido vira o "hoje" da tela; nunca volta ao velho.
      const foco = alvosPorPessoa.find((x) => x.pessoa.user_id === membro.user_id)
      const focoOk = foco && lista.find((r) => r.user_id === membro.user_id)?.ok
      if (foco && focoOk) {
        setHojeConferido({ userId: membro.user_id, keys: foco.target, roleId: perfilBanco?.id ?? membro.role_id })
        if (modo === 'varios') setAlvo(foco.target)
      }
      if (modo === 'varios') {
        setVarios((prev) => prev.filter((id) => !lista.find((r) => r.user_id === id)?.ok))
      }
      await onReload()
      await carregarHistorico()
    } finally {
      setAplicando(false)
    }
  }

  const historicoVisivel = historicoTodas ? historico : filtrarHistorico(historico, membroId)
  const presetCompararA = PRESETS.find((p) => p.id === compararA) || PRESETS[0]
  const presetCompararB = PRESETS.find((p) => p.id === compararB) || PRESETS[1]
  const linhasComparacao = compararPresets(presetCompararA, presetCompararB)
  const sensiveisLote = varios.flatMap((id) => {
    const pessoa = members.find((m) => m.user_id === id)
    if (!pessoa) return []
    const ganhos = ganhosSensiveis(efetivoDoMembro(pessoa), alvoParaLote(alvo, efetivoDoMembro(pessoa)))
    return ganhos.length ? [{ pessoa, ganhos }] : []
  })
  const sensiveisUm = membro ? ganhosSensiveis(hojeDoMembro, alvo) : []
  const mudancasUm = membro ? frasesMudancas(hojeDoMembro, alvo) : { ganha: [], perde: [] }

  const ABAS: Array<{ id: Aba; rotulo: string; icon: LucideIcon }> = [
    { id: 'ajustar', rotulo: 'Ajustar uma pessoa', icon: SlidersHorizontal },
    { id: 'comparar', rotulo: 'Comparar perfis', icon: ArrowLeftRight },
    { id: 'varios', rotulo: 'Aplicar a vários', icon: Users },
    { id: 'historico', rotulo: 'Histórico', icon: History },
  ]

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-black tracking-tight text-slate-900">Acessos</h2>
          <p className="text-[13px] leading-relaxed text-slate-500">
            Três passos: escolha a pessoa, comece por um perfil pronto e ajuste por área.
            Nada muda até você conferir e aplicar.
          </p>
        </div>
        <label className="block text-xs font-semibold text-slate-600">
          Organização
          <select
            value={selectedCompany}
            onChange={(e) => onSelectCompany(e.target.value)}
            className="mt-1 min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm md:min-h-0 sm:w-72"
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

      <div className="ij-tabbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Acessos">
        {ABAS.map(({ id, rotulo, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={aba === id}
            onClick={() => setAba(id)}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-[13px] font-bold md:min-h-0 transition-colors ${
              aba === id
                ? 'border-blue-300 bg-blue-50 text-blue-700'
                : 'border-[#e3e8f2] bg-white text-slate-500 hover:border-blue-200 hover:bg-[#f6faff]'
            }`}
          >
            <Icon size={15} /> {rotulo}
            {id === 'varios' && varios.length > 0 && (
              <span className="rounded-full bg-blue-600 px-1.5 text-xs font-black text-white">{varios.length}</span>
            )}
          </button>
        ))}
        <span className="max-w-full break-words rounded-full border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold text-slate-500">
          {empresa?.name || '—'} · {environment === 'test' ? 'Homologação' : 'Produção'}
        </span>
      </div>

      {resultados && (
        <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4" aria-live="polite">
          <b className="flex items-center gap-1.5 text-sm font-black text-slate-900">
            <ListChecks size={16} className="text-blue-600" /> Relatório da aplicação
          </b>
          <ul className="mt-2 space-y-1.5 text-[13px]">
            {resultados.map((r) => (
              <li
                key={r.user_id}
                className={`flex items-start gap-2 rounded-xl px-3 py-2 ${
                  r.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-900'
                }`}
              >
                {r.ok ? <Check size={15} className="mt-0.5 shrink-0" /> : <X size={15} className="mt-0.5 shrink-0" />}
                <span>
                  <b>{nomeDe(r.user_id)}:</b>{' '}
                  {r.ok
                    ? `aplicado e conferido. ${r.frase || ''}`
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

      {aba === 'ajustar' && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr),320px]">
          <div className="min-w-0 space-y-3">
            <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
              <PassoHeader
                numero={1}
                titulo="Quem você quer ajustar"
                descricao={`Pessoas de ${empresa?.name || 'esta organização'} (${environment === 'test' ? 'homologação' : 'produção'}). Toque numa pessoa para ver o acesso atual.`}
                estado={membro ? 'feito' : 'atual'}
                icon={UserRound}
              />
              <div className="relative mt-3">
                <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar pessoa…"
                  aria-label="Buscar pessoa"
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] py-2.5 pl-8 pr-2 text-[13px] outline-none focus:border-blue-400 md:min-h-0"
                />
              </div>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {filtrados.map((m) => (
                  <li key={m.user_id}>
                    <button
                      type="button"
                      onClick={() => escolherPessoa(m)}
                      aria-current={membroId === m.user_id ? 'true' : undefined}
                      className={`flex w-full items-center gap-2.5 rounded-2xl border p-3 text-left transition-colors ${
                        membroId === m.user_id
                          ? 'border-blue-300 bg-[#edf5ff]'
                          : 'border-[#e3e8f2] bg-white hover:border-blue-200 hover:bg-[#f6faff]'
                      }`}
                    >
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-blue-100 text-xs font-black text-blue-700">
                        {iniciais(m.name)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-bold text-slate-800">{m.name}</span>
                        <span className="block truncate text-xs text-slate-400">
                          {m.profile || 'sem perfil definido'} · {m.email}
                        </span>
                      </span>
                      {membroId === m.user_id && <Check size={16} className="ml-auto shrink-0 text-blue-600" />}
                    </button>
                  </li>
                ))}
                {filtrados.length === 0 && (
                  <li className="px-3 py-4 sm:py-6 text-center text-[13px] text-slate-500 sm:col-span-2">
                    Nenhuma pessoa encontrada nesta organização.
                  </li>
                )}
              </ul>
            </section>

            {!membro ? (
              <div className="rounded-2xl border border-dashed border-[#e3e8f2] bg-white px-4 sm:px-6 py-6 sm:py-14 text-center text-sm text-slate-500">
                Escolha uma pessoa no passo 1 para ver o acesso atual e ajustar por área.
              </div>
            ) : (
              <>
                <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                  <PassoHeader
                    numero={2}
                    titulo="Qual perfil combina"
                    descricao={`Comece por um perfil pronto para ${primeiroNome(membro.name)} e ajuste depois. Perfil de hoje: ${membro.profile || 'sem perfil definido'}.`}
                    estado={preset || pendente ? 'feito' : 'atual'}
                    icon={LayoutGrid}
                  />
                  {preset && (
                    <p className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-[13px] font-bold text-blue-700">
                      Perfil montado: {rotuloPerfil(preset, ajustado)}
                      {ajustado && (
                        <span className="font-normal text-blue-600">— você ajustou à mão no passo 3</span>
                      )}
                    </p>
                  )}
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {PRESETS.map((p) => {
                      const banco = perfilBancoDoPreset(p, profiles, environment)
                      const ativo = presetId === p.id
                      const dist = distribuicaoPreset(p)
                      const Icon = PRESET_ICON[p.id] || LayoutGrid
                      return (
                        <div
                          key={p.id}
                          className={`rounded-2xl border transition-colors ${
                            ativo ? 'border-blue-300 bg-blue-50' : 'border-[#e3e8f2] bg-white hover:border-blue-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => aplicarPreset(p.id)}
                            aria-pressed={ativo}
                            className="w-full p-3 text-left"
                          >
                            <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
                              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white">
                                <Icon size={16} />
                              </span>
                              {ativo ? rotuloPerfil(p, ajustado) : p.rotulo}
                              {ativo && <Check size={16} className="ml-auto shrink-0 text-blue-600" />}
                            </span>
                            <span className="mt-1.5 block text-[13px] leading-relaxed text-slate-500">
                              {p.descricao}
                            </span>
                            <span
                              className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-slate-100"
                              role="img"
                              aria-label={`Mexer em ${dist.mexe} áreas, só ver ${dist.ve} áreas, não ver ${dist.naoVe} áreas`}
                            >
                              {dist.mexe > 0 && (
                                <span className="bg-emerald-500" style={{ width: `${(dist.mexe / dist.total) * 100}%` }} />
                              )}
                              {dist.ve > 0 && (
                                <span className="bg-sky-500" style={{ width: `${(dist.ve / dist.total) * 100}%` }} />
                              )}
                              {dist.naoVe > 0 && (
                                <span className="bg-slate-300" style={{ width: `${(dist.naoVe / dist.total) * 100}%` }} />
                              )}
                            </span>
                            <span className="mt-1 block text-xs font-semibold text-slate-500">
                              <span className="text-emerald-700">Mexer em {dist.mexe} {dist.mexe === 1 ? 'área' : 'áreas'}</span>
                              {' · '}
                              <span className="text-sky-700">Só vê {dist.ve} {dist.ve === 1 ? 'área' : 'áreas'}</span>
                              {' · '}
                              <span>Não vê {dist.naoVe} {dist.naoVe === 1 ? 'área' : 'áreas'}</span>
                            </span>
                          </button>
                          <details className="px-3 pb-3">
                            <summary className="flex min-h-[44px] cursor-pointer items-center text-xs font-semibold text-slate-400 md:min-h-0">
                              Detalhe técnico
                            </summary>
                            <p className="mt-1 text-xs leading-relaxed text-slate-500">
                              {banco
                                ? `Usa o perfil “${banco.name}” desta ${environment === 'test' ? 'homologação' : 'produção'} como base, com os ajustes por área por cima.`
                                : 'Sem perfil com esse nome no sistema: mantém o perfil atual e ajusta pessoa a pessoa.'}{' '}
                              O cofre e a conta Google nunca entram por perfil pronto.
                            </p>
                          </details>
                        </div>
                      )
                    })}
                  </div>
                </section>

                <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                  <PassoHeader
                    numero={3}
                    titulo="Ajuste fino, área por área"
                    descricao="Ajustar uma área só mexe nela. O resto do acesso continua exatamente como está."
                    estado={membro ? 'atual' : 'pendente'}
                    icon={SlidersHorizontal}
                  />
                  <div className="mt-3 space-y-2">
                    {AREAS.map((area) => {
                      const info = nivelDaArea(alvo, area)
                      const Icon = AREA_ICON[area.id] || LayoutGrid
                      return (
                        <div key={area.id} className="rounded-2xl border border-[#e3e8f2] p-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 max-w-xl">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#edf5ff] text-blue-700">
                                  <Icon size={16} />
                                </span>
                                <b className="text-sm text-slate-900">{area.rotulo}</b>
                                {info.nivel === 'personalizado' && (
                                  <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-xs font-bold text-violet-700">
                                    Personalizado — mantido como está
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-[13px] leading-relaxed text-slate-500">{area.descricao}</p>
                              <p className="mt-1 text-[13px] font-semibold leading-relaxed text-slate-700">
                                {fraseConsequencia(area.id, info.nivel, membro.name)}
                              </p>
                            </div>
                            <Segmentado
                              opcoes={OPCOES_NIVEL}
                              valor={info.nivel === 'personalizado' ? null : info.nivel}
                              onChange={(nivel) => ajustarArea(area.id, nivel)}
                              rotuloGrupo={`Nível em ${area.rotulo}`}
                            />
                          </div>

                          {area.subareas && (
                            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                              {area.subareas.map((sub) => (
                                <li
                                  key={sub.id}
                                  className="rounded-xl bg-[#f9fbfe] px-2.5 py-2 text-[13px] leading-relaxed text-slate-600"
                                >
                                  <b className="text-slate-800">{sub.rotulo}:</b>{' '}
                                  {sub.id === 'indicadores'
                                    ? cadeados.comissoesEstado === 'on'
                                      ? 'vê e mexe nas comissões (cadeado ligado)'
                                      : cadeados.comissoesEstado === 'parcial'
                                        ? 'mexe em parte das comissões (cadeado em parte)'
                                        : info.nivel === 'none'
                                          ? 'não vê'
                                          : 'só vê as comissões'
                                    : ROTULO_NIVEL_ACESSO[info.nivel]}
                                  {sub.nota && <span className="block text-xs text-slate-400">{sub.nota}</span>}
                                </li>
                              ))}
                            </ul>
                          )}

                          {info.nivel === 'operate' && (
                            <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-2 text-[13px] font-semibold text-slate-600 md:min-h-0">
                              <CheckboxParcial
                                checked={info.excluir}
                                parcial={info.excluirParcial}
                                onChange={(ligado) => alternarExcluirArea(area.id, ligado)}
                                ariaLabel={`Pode excluir em ${area.rotulo}`}
                              />
                              <Lock size={14} className="mt-0.5 shrink-0 text-slate-400" />
                              <span>
                                Pode excluir em {area.rotulo}
                                {info.excluirParcial && (
                                  <span className="block text-xs font-normal text-violet-600">
                                    Hoje só parte das exclusões desta área está ligada — o cadeado está em parte.
                                  </span>
                                )}
                              </span>
                            </label>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
                    <b className="flex items-center gap-1.5 text-sm font-black text-amber-900">
                      <Lock size={15} /> Cadeados sensíveis
                    </b>
                    <p className="mt-1 text-[13px] leading-relaxed text-amber-900/80">
                      Liberar qualquer cadeado pede confirmação. Nada vale até conferir e aplicar.
                    </p>
                    <div className="mt-3 space-y-3 text-[13px] font-semibold text-slate-700">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 max-w-md">
                          <span className="flex items-center gap-1.5">
                            <Wallet size={15} className="text-amber-700" /> Valores do escritório
                          </span>
                          <span className="mt-0.5 block text-[13px] font-normal leading-relaxed text-slate-500">
                            {cadeados.valoresEstado === 'operate'
                              ? `${primeiroNome(membro.name)} vê e mexe nos valores (contas a receber e fluxo de caixa).`
                              : cadeados.valoresEstado === 'read'
                                ? `${primeiroNome(membro.name)} só vê os valores, sem lançar nem editar.`
                                : cadeados.valoresEstado === 'personalizado'
                                  ? `O acesso de ${primeiroNome(membro.name)} aos valores é personalizado e foi mantido como está.`
                                  : `${primeiroNome(membro.name)} não vê valor nenhum do escritório.`}
                          </span>
                        </div>
                        <Segmentado
                          opcoes={OPCOES_NIVEL}
                          valor={cadeados.valoresEstado === 'personalizado' ? null : cadeados.valoresEstado}
                          onChange={ajustarValores}
                          rotuloGrupo="Cadeado de valores do escritório"
                        />
                      </div>

                      <label className="flex min-h-[44px] cursor-pointer items-start gap-2 py-1 md:min-h-0">
                        <CheckboxParcial
                          checked={cadeados.comissoesEstado === 'on'}
                          parcial={cadeados.comissoesEstado === 'parcial'}
                          onChange={(ligado) => alternarCadeado('comissoes', ligado)}
                          ariaLabel="Comissões de indicadores"
                        />
                        <span>
                          Comissões de indicadores
                          <span className="block text-[13px] font-normal leading-relaxed text-slate-500">
                            {cadeados.comissoesEstado === 'on'
                              ? `${primeiroNome(membro.name)} cria e edita indicadores e comissões.`
                              : cadeados.comissoesEstado === 'parcial'
                                ? `Cadeado em parte: ${primeiroNome(membro.name)} mexe só em parte das comissões. Marcar completa; desmarcar desliga.`
                                : `${primeiroNome(membro.name)} não cria nem edita comissões.`}
                          </span>
                        </span>
                      </label>

                      <label className="flex min-h-[44px] cursor-pointer items-start gap-2 py-1 md:min-h-0">
                        <CheckboxParcial
                          checked={cadeados.excluirEstado === 'on'}
                          parcial={cadeados.excluirEstado === 'parcial'}
                          onChange={(ligado) => alternarCadeado('excluir', ligado)}
                          ariaLabel="Excluir registros"
                        />
                        <span>
                          Excluir registros
                          <span className="block text-[13px] font-normal leading-relaxed text-slate-500">
                            {cadeados.excluirEstado === 'on'
                              ? `${primeiroNome(membro.name)} pode excluir nas áreas em que pode mexer.`
                              : cadeados.excluirEstado === 'parcial'
                                ? `Cadeado em parte: ${primeiroNome(membro.name)} exclui só em parte das áreas. Marcar completa onde pode mexer; desmarcar desliga tudo.`
                                : `${primeiroNome(membro.name)} não exclui registro nenhum.`}
                          </span>
                        </span>
                      </label>

                      <label className="flex min-h-[44px] items-start gap-2 py-1 opacity-80 md:min-h-0">
                        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={false} disabled />
                        <span>
                          Cadastro de menor
                          {menorLigadoHoje(hojeDoMembro) ? (
                            <span className="ml-2 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                              hoje ligado → será desligado ao aplicar
                            </span>
                          ) : (
                            <span className="ml-2 rounded-full border border-[#e3e8f2] bg-white px-2 py-0.5 text-xs font-bold text-slate-500">
                              desligado
                            </span>
                          )}
                          <span className="block text-[13px] font-normal leading-relaxed text-slate-500">
                            Desligado para todo mundo até você definir quem pode ver o cadastro de menor.
                          </span>
                        </span>
                      </label>
                    </div>

                    <div className="mt-3 border-t border-amber-200/70 pt-3">
                      <b className="flex items-center gap-1.5 text-sm font-black text-amber-900">
                        <KeyRound size={15} /> Cofre por área
                      </b>
                      <p className="mt-1 text-[13px] font-normal leading-relaxed text-amber-900/80">
                        Segredos guardados na ficha (ex.: Senha do Meu INSS no Previdenciário).
                        Ninguém ganha por perfil pronto nem em lote: é pessoa a pessoa, área a área.
                        Sem o cadeado, o campo de cofre nem aparece para a pessoa.
                      </p>
                      {areasJuridicasErro ? (
                        <p className="mt-2 text-[13px] font-semibold text-amber-900">
                          Não foi possível carregar as áreas jurídicas desta organização.
                        </p>
                      ) : areasJuridicas.length === 0 ? (
                        <p className="mt-2 text-[13px] font-semibold text-amber-900">
                          Nenhuma área jurídica habilitada nesta organização/ambiente.
                        </p>
                      ) : (
                        <div className="mt-2 space-y-2">
                          {areasJuridicas.map((area) => {
                            const estado = estadoCadeadoCofre(alvo, area.codigo)
                            return (
                              <div
                                key={area.codigo}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/70 px-3 py-2"
                              >
                                <span className="text-[13px] font-semibold text-slate-700">
                                  Cofre {area.nome}
                                  <span className="block text-xs font-normal text-slate-500">
                                    {estado === 'mexer'
                                      ? `${primeiroNome(membro.name)} revela e troca segredos desta área.`
                                      : estado === 'revelar'
                                        ? `${primeiroNome(membro.name)} só revela segredos desta área.`
                                        : `Trancado para ${primeiroNome(membro.name)}.`}
                                  </span>
                                </span>
                                <Segmentado
                                  opcoes={[
                                    { valor: 'off' as const, rotulo: 'Trancado', cor: 'bg-slate-600 text-white' },
                                    { valor: 'revelar' as const, rotulo: 'Pode revelar', cor: 'bg-sky-600 text-white' },
                                    { valor: 'mexer' as const, rotulo: 'Revelar e trocar', cor: 'bg-amber-600 text-white' },
                                  ]}
                                  valor={estado}
                                  onChange={(novo) => alternarCofre(area.codigo, area.nome, novo)}
                                  rotuloGrupo={`Cofre da área ${area.nome}`}
                                />
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                    <div className="mt-3 border-t border-amber-200/70 pt-3">
                      <b className="flex items-center gap-1.5 text-sm font-black text-amber-900">
                        <KeyRound size={15} /> Conta Google do escritório
                      </b>
                      <p className="mt-1 text-[13px] font-normal leading-relaxed text-amber-900/80">
                        Configurações › Integrações › Google: a conta onde Acervo, Documentos e
                        Backup gravam. Ninguém ganha por perfil pronto nem em lote: é pessoa a
                        pessoa. Também precisa ver Configurações para abrir a tela.
                      </p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/70 px-3 py-2">
                        <span className="text-[13px] font-semibold text-slate-700">
                          Conta Google
                          <span className="block text-xs font-normal text-slate-500">
                            {estadoCadeadoGoogle(alvo) === 'mexer'
                              ? `${primeiroNome(membro.name)} conecta, troca, testa e desconecta a conta.`
                              : estadoCadeadoGoogle(alvo) === 'ver'
                                ? `${primeiroNome(membro.name)} só vê a conta conectada e as pastas.`
                                : `Trancado para ${primeiroNome(membro.name)}: a seção nem aparece.`}
                          </span>
                        </span>
                        <Segmentado
                          opcoes={[
                            { valor: 'off' as const, rotulo: 'Trancado', cor: 'bg-slate-600 text-white' },
                            { valor: 'ver' as const, rotulo: 'Só vê', cor: 'bg-sky-600 text-white' },
                            { valor: 'mexer' as const, rotulo: 'Pode mexer', cor: 'bg-amber-600 text-white' },
                          ]}
                          valor={estadoCadeadoGoogle(alvo)}
                          onChange={(novo) => alternarGoogle(novo)}
                          rotuloGrupo="Conta Google do escritório"
                        />
                      </div>
                    </div>
                  </div>
                </section>

                <div className="sticky bottom-3 z-40 rounded-2xl border border-blue-200 bg-white/95 p-3 shadow-[0_16px_40px_-16px_rgba(37,99,235,.45)] backdrop-blur">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <p className="min-w-0 flex-1 text-[13px] font-semibold leading-relaxed text-slate-700" aria-live="polite">
                      {pendente ? (
                        <>
                          <span className="font-black text-amber-700">Alterações pendentes.</span>{' '}
                          {fraseMudancas(membro.name, hojeDoMembro, alvo)}
                        </>
                      ) : (
                        <>Sem alterações pendentes: o acesso montado é o de hoje para {primeiroNome(membro.name)}.</>
                      )}
                    </p>
                    <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                      <button
                        type="button"
                        onClick={desfazer}
                        disabled={!pendente}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-[13px] font-bold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 md:min-h-0"
                      >
                        <RotateCcw size={15} /> Desfazer
                      </button>
                      <button
                        type="button"
                        onClick={() => setAba('varios')}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3 py-2.5 text-[13px] font-bold text-blue-700 transition hover:bg-blue-50 md:min-h-0"
                      >
                        <Users size={15} /> Aplicar a vários
                      </button>
                      <button
                        type="button"
                        onClick={() => setConferindo('um')}
                        disabled={!pendente}
                        className="col-span-2 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-center text-[13px] font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 md:min-h-0 sm:col-span-1"
                      >
                        <Check size={15} /> Conferir e aplicar para {primeiroNome(membro.name)}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          <aside className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 xl:sticky xl:top-4" aria-live="polite">
            <b className="flex items-center gap-1.5 text-sm font-black text-emerald-900">
              <ShieldCheck size={16} />
              {membro ? `O que ${primeiroNome(membro.name)} consegue fazer` : 'Resumo ao vivo'}
            </b>
            {!membro ? (
              <p className="mt-2 text-[13px] leading-relaxed text-emerald-900/80">
                Escolha uma pessoa no passo 1 e este resumo mostra, ao vivo, o que passa a
                conseguir fazer — áreas, cadeados e menu.
              </p>
            ) : (
              <>
                <p className="mt-1.5 text-[13px] font-semibold leading-relaxed text-emerald-900">
                  {resumoFrase(alvo)}
                </p>
                {preset && (
                  <p className="mt-1 text-xs font-bold text-emerald-700">
                    Perfil montado: {rotuloPerfil(preset, ajustado)}
                  </p>
                )}
                {(
                  [
                    ['Pode mexer', resumo.mexe, 'border-emerald-200 bg-emerald-100 text-emerald-900'],
                    ['Só vê', resumo.ve, 'border-sky-200 bg-sky-50 text-sky-800'],
                    ['Não vê', resumo.naoVe, 'border-slate-200 bg-white text-slate-500'],
                    ['Personalizado', resumo.personalizado, 'border-violet-200 bg-violet-50 text-violet-700'],
                  ] as Array<[string, string[], string]>
                )
                  .filter(([, itens]) => itens.length > 0)
                  .map(([rotulo, itens, classe]) => (
                    <div key={rotulo} className="mt-2.5">
                      <p className="text-xs font-black uppercase tracking-wide text-emerald-700">{rotulo}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {itens.map((item) => (
                          <span key={item} className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${classe}`}>
                            {item}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                <div className="mt-3 border-t border-emerald-200/70 pt-2.5">
                  <p className="flex items-center gap-1 text-xs font-black uppercase tracking-wide text-emerald-700">
                    <Lock size={12} /> Cadeados
                  </p>
                  <ul className="mt-1.5 space-y-1 text-[13px] font-semibold text-emerald-900">
                    <li>
                      Valores:{' '}
                      {cadeados.valoresEstado === 'operate'
                        ? 'vê e mexe'
                        : cadeados.valoresEstado === 'read'
                          ? 'só vê'
                          : cadeados.valoresEstado === 'personalizado'
                            ? 'personalizado'
                            : 'não vê'}
                    </li>
                    <li>
                      Comissões:{' '}
                      {cadeados.comissoesEstado === 'on'
                        ? 'cria e edita'
                        : cadeados.comissoesEstado === 'parcial'
                          ? 'em parte'
                          : 'desligado'}
                    </li>
                    <li>
                      Excluir:{' '}
                      {cadeados.excluirEstado === 'on'
                        ? 'pode excluir onde mexe'
                        : cadeados.excluirEstado === 'parcial'
                          ? 'em parte das áreas'
                          : 'desligado'}
                    </li>
                    <li>
                      Cadastro de menor: desligado
                      {menorLigadoHoje(hojeDoMembro) && (
                        <span className="ml-1.5 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                          hoje ligado → será desligado ao aplicar
                        </span>
                      )}
                    </li>
                    {areasJuridicas.map((area) => {
                      const estado = estadoCadeadoCofre(alvo, area.codigo)
                      return (
                        <li key={area.codigo}>
                          Cofre {area.nome}:{' '}
                          {estado === 'mexer' ? 'revela e troca' : estado === 'revelar' ? 'só revela' : 'trancado'}
                        </li>
                      )
                    })}
                    <li>
                      Conta Google do escritório:{' '}
                      {estadoCadeadoGoogle(alvo) === 'mexer'
                        ? 'conecta e mexe'
                        : estadoCadeadoGoogle(alvo) === 'ver'
                          ? 'só vê'
                          : 'trancado'}
                    </li>
                  </ul>
                </div>
                <div className="mt-3 border-t border-emerald-200/70 pt-2.5">
                  <p className="flex items-center gap-1 text-xs font-black uppercase tracking-wide text-emerald-700">
                    <Menu size={12} /> Prévia do menu de {primeiroNome(membro.name)}
                  </p>
                  {menu.length === 0 ? (
                    <p className="mt-1.5 text-[13px] text-slate-500">Nenhum item de menu visível.</p>
                  ) : (
                    <ul className="mt-1.5 space-y-0.5">
                      {menu.map((item) => (
                        <li
                          key={item}
                          className="rounded-lg border border-emerald-100 bg-white px-2.5 py-1.5 text-[13px] font-semibold text-emerald-900"
                        >
                          {item}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {aba === 'comparar' && (
        <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
          <h3 className="flex items-center gap-2 text-base font-black tracking-tight text-slate-900">
            <ArrowLeftRight size={17} className="text-blue-600" /> Comparar dois perfis prontos
          </h3>
          <p className="mt-0.5 text-[13px] leading-relaxed text-slate-500">
            Lado a lado, área por área e cadeado por cadeado. As linhas destacadas são as diferenças.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {(
              [
                ['Primeiro perfil', compararA, setCompararA],
                ['Segundo perfil', compararB, setCompararB],
              ] as Array<[string, string, (id: string) => void]>
            ).map(([rotulo, valor, setter]) => (
              <label key={rotulo} className="block text-xs font-semibold text-slate-600">
                {rotulo}
                <select
                  value={valor}
                  onChange={(e) => setter(e.target.value)}
                  aria-label={rotulo}
                  className="mt-1 min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm md:min-h-0"
                >
                  {PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.rotulo}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <ul className="mt-3 space-y-2 md:hidden">
            {linhasComparacao.map((linha) => (
              <li
                key={linha.id}
                className={`rounded-xl border p-3 ${linha.diferente ? 'border-amber-200 bg-amber-50' : 'border-[#e3e8f2] bg-white'} ${linha.cadeado ? 'font-semibold' : ''}`}
              >
                <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-slate-800">
                  {linha.cadeado && <Lock size={13} className="shrink-0 text-amber-600" />}
                  <span className="min-w-0 break-words">{linha.rotulo}</span>
                  {linha.diferente && (
                    <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                      diferença
                    </span>
                  )}
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-2 text-[13px]">
                  <div className="min-w-0 rounded-lg bg-[#f9fbfe] p-2">
                    <dt className="truncate text-[10px] font-bold uppercase tracking-wide text-slate-400">{presetCompararA.rotulo}</dt>
                    <dd className={`mt-0.5 break-words ${linha.diferente ? 'font-bold text-slate-900' : 'text-slate-600'}`}>{linha.a}</dd>
                  </div>
                  <div className="min-w-0 rounded-lg bg-[#f9fbfe] p-2">
                    <dt className="truncate text-[10px] font-bold uppercase tracking-wide text-slate-400">{presetCompararB.rotulo}</dt>
                    <dd className={`mt-0.5 break-words ${linha.diferente ? 'font-bold text-slate-900' : 'text-slate-600'}`}>{linha.b}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
          <div className="ij-table-wrap syn-scroll mt-3 hidden overflow-x-auto rounded-2xl border border-[#e3e8f2] md:block">
            <table className="w-full min-w-[480px] text-[13px]">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="p-3">Área ou cadeado</th>
                  <th className="p-3">{presetCompararA.rotulo}</th>
                  <th className="p-3">{presetCompararB.rotulo}</th>
                </tr>
              </thead>
              <tbody>
                {linhasComparacao.map((linha) => (
                  <tr
                    key={linha.id}
                    className={`border-t border-[#eef2f9] ${linha.diferente ? 'bg-amber-50' : ''} ${
                      linha.cadeado ? 'font-semibold' : ''
                    }`}
                  >
                    <td className="p-3 font-semibold text-slate-800">
                      <span className="inline-flex items-center gap-1.5">
                        {linha.cadeado && <Lock size={13} className="text-amber-600" />}
                        {linha.rotulo}
                        {linha.diferente && (
                          <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                            diferença
                          </span>
                        )}
                      </span>
                    </td>
                    <td className={`p-3 ${linha.diferente ? 'font-bold text-slate-900' : 'text-slate-600'}`}>{linha.a}</td>
                    <td className={`p-3 ${linha.diferente ? 'font-bold text-slate-900' : 'text-slate-600'}`}>{linha.b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
            Nenhum perfil pronto libera o cofre, a conta Google nem o cadastro de menor: cofre e
            conta Google são pessoa a pessoa e o menor continua desligado para todo mundo.
          </p>
        </section>
      )}

      {aba === 'varios' && (
        <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
          <h3 className="flex items-center gap-2 text-base font-black tracking-tight text-slate-900">
            <Users size={17} className="text-blue-600" /> Aplicar o mesmo acesso a vários
          </h3>
          {!membro ? (
            <div className="mt-3 rounded-2xl border border-dashed border-[#e3e8f2] px-4 sm:px-6 py-5 sm:py-10 text-center text-sm text-slate-500">
              Primeiro monte o acesso de uma pessoa na aba “Ajustar uma pessoa”. Depois volte aqui
              para aplicar o mesmo acesso a várias, com conferência pessoa a pessoa.
              <button
                type="button"
                onClick={() => setAba('ajustar')}
                className="mx-auto mt-3 flex min-h-[44px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-[13px] font-bold text-white md:min-h-0"
              >
                <SlidersHorizontal size={15} /> Montar o acesso
              </button>
            </div>
          ) : (
            <>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-500">
                O acesso montado para {membro.name}
                {preset ? ` (${rotuloPerfil(preset, ajustado)})` : ''} será aplicado às pessoas
                marcadas, em {empresa?.name} ({environment === 'test' ? 'homologação' : 'produção'}).
                Cada pessoa é tudo-ou-nada: se uma falhar, o acesso anterior é restaurado e o
                relatório mostra.
              </p>
              <p className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] font-semibold leading-relaxed text-amber-900">
                <Lock size={15} className="mt-0.5 shrink-0" />
                Cofre e conta Google não entram no lote: ninguém ganha acesso novo aqui, e quem já
                tem mantém o que tem. Liberam-se pessoa a pessoa, na aba “Ajustar uma pessoa”.
              </p>
              <p className="mt-2 rounded-xl bg-emerald-50 p-3 text-[13px] font-semibold leading-relaxed text-emerald-900">
                {resumoFrase(alvoSemCofre(alvo))}
              </p>
              <ul className="mt-3 space-y-1.5">
                {members.map((m) => {
                  const marcado = varios.includes(m.user_id)
                  return (
                    <li
                      key={m.user_id}
                      className={`rounded-2xl border p-3 ${marcado ? 'border-blue-300 bg-[#f6faff]' : 'border-[#e3e8f2]'}`}
                    >
                      <label className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 shrink-0 accent-blue-600"
                          checked={marcado}
                          aria-label={`Aplicar também para ${m.name}`}
                          onChange={(e) =>
                            setVarios((prev) =>
                              e.target.checked ? [...prev, m.user_id] : prev.filter((x) => x !== m.user_id)
                            )
                          }
                        />
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-blue-100 text-xs font-black text-blue-700">
                          {iniciais(m.name)}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[13px] font-bold text-slate-800">
                            {m.name}
                            <span className="font-normal text-slate-400"> · hoje: {m.profile || 'sem perfil definido'}</span>
                          </span>
                          {marcado && (
                            <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-600">
                              {fraseMudancas(m.name, efetivoDoMembro(m), alvoParaLote(alvo, efetivoDoMembro(m)))}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmacaoLote(false)
                    setConferindo('varios')
                  }}
                  disabled={varios.length === 0}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-center text-[13px] font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 md:min-h-0 sm:w-auto"
                >
                  <Users size={15} /> Conferir e aplicar para {varios.length}{' '}
                  {varios.length === 1 ? 'pessoa' : 'pessoas'}
                </button>
                <span className="text-[13px] text-slate-500">
                  {varios.length === 0
                    ? 'Marque ao menos uma pessoa.'
                    : 'Você confere o que cada pessoa ganha e perde antes de aplicar.'}
                </span>
              </div>
            </>
          )}
        </section>
      )}

      {aba === 'historico' && (
        <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
          <h3 className="flex items-center gap-2 text-base font-black tracking-tight text-slate-900">
            <History size={17} className="text-blue-600" /> Histórico de mudanças
          </h3>
          <p className="mt-0.5 text-[13px] leading-relaxed text-slate-500">
            {empresa?.name || 'Organização'} · {environment === 'test' ? 'homologação' : 'produção'}.
            {membro && !historicoTodas
              ? ` Mostrando só as mudanças de ${membro.name}, a pessoa em foco.`
              : ' Quem aplicou, para quem e o que mudou.'}
          </p>
          {membro && (
            <button
              type="button"
              onClick={() => setHistoricoTodas((v) => !v)}
              className="mt-2 min-h-[44px] rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-blue-700 md:min-h-0 hover:bg-blue-50"
            >
              {historicoTodas ? `Mostrar só ${primeiroNome(membro.name)}` : 'Mostrar todas as pessoas'}
            </button>
          )}
          {historicoIndisponivel ? (
            <p className="mt-3 text-[13px] leading-relaxed text-slate-500">
              O histórico ainda não está disponível nesta base. As mudanças continuam sendo
              registradas; quando a leitura estiver liberada, elas aparecem aqui.
            </p>
          ) : historicoVisivel.length === 0 ? (
            <p className="mt-3 text-[13px] leading-relaxed text-slate-500">
              {membro && !historicoTodas && historico.length > 0
                ? `Nenhuma mudança registrada para ${membro.name} nesta organização e ambiente.`
                : 'Nenhuma mudança registrada ainda nesta organização e ambiente.'}
            </p>
          ) : (
            <ul className="mt-3 space-y-1.5 text-[13px] leading-relaxed text-slate-600">
              {historicoVisivel.slice(0, 20).map((h, i) => (
                <li key={i} className="rounded-xl bg-[#f9fbfe] px-3 py-2">
                  <b className="text-slate-800">{new Date(h.created_at).toLocaleString('pt-BR')}</b>
                  {' — '}
                  {traduzirHistorico(h, nomeDe)}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {confirmacao && (
        <ModalSynapse
          titulo={confirmacao.titulo}
          descricao={confirmacao.descricao}
          onClose={() => setConfirmacao(null)}
        >
          {confirmacao.ganhos.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
              <b className="flex items-center gap-1.5 text-[13px] font-black text-amber-900">
                <AlertTriangle size={15} /> Acesso sensível sendo liberado
              </b>
              <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-amber-900">
                {confirmacao.ganhos.map((ganho) => (
                  <li key={ganho.id} className="flex items-start gap-2">
                    <Lock size={14} className="mt-0.5 shrink-0 text-amber-700" />
                    <span>
                      <b>{ganho.rotulo}:</b> {membro ? primeiroNome(membro.name) : 'a pessoa'} {ganho.detalhe}.
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setConfirmacao(null)}
              className="min-h-[44px] rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-200 md:min-h-0"
            >
              Voltar, sem liberar
            </button>
            <button
              type="button"
              onClick={() => {
                const acao = confirmacao.acao
                setConfirmacao(null)
                acao()
              }}
              className="min-h-[44px] rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:from-amber-600 hover:to-orange-600 md:min-h-0"
            >
              {confirmacao.rotuloConfirmar}
            </button>
          </div>
        </ModalSynapse>
      )}

      {conferindo && membro && (
        <ModalSynapse
          titulo="Conferir antes de aplicar"
          descricao={
            conferindo === 'um'
              ? `${membro.name} · ${empresa?.name} · ${environment === 'test' ? 'homologação' : 'produção'}`
              : `${varios.length} ${varios.length === 1 ? 'pessoa' : 'pessoas'} · ${empresa?.name} · ${environment === 'test' ? 'homologação' : 'produção'}. Cada pessoa é tudo-ou-nada: se uma falhar, o acesso anterior é restaurado e o relatório mostra.`
          }
          onClose={() => setConferindo(null)}
        >
          <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold leading-relaxed text-emerald-900">
            {resumoFrase(conferindo === 'varios' ? alvoSemCofre(alvo) : alvo)}
          </p>
          {preset && (
            <p className="mt-2 text-[13px] text-slate-600">
              Perfil montado: <b>{rotuloPerfil(preset, ajustado)}</b>.
            </p>
          )}

          {conferindo === 'um' && (
            <>
              {sensiveisUm.length > 0 && (
                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-3">
                  <b className="flex items-center gap-1.5 text-[13px] font-black text-amber-900">
                    <AlertTriangle size={15} /> {primeiroNome(membro.name)} ganha acesso sensível
                  </b>
                  <ul className="mt-1.5 space-y-1 text-[13px] leading-relaxed text-amber-900">
                    {sensiveisUm.map((ganho) => (
                      <li key={ganho.id}>
                        <b>{ganho.rotulo}:</b> {primeiroNome(membro.name)} {ganho.detalhe}.
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="mt-3 grid gap-2 text-[13px] sm:grid-cols-2">
                <div className="rounded-xl bg-[#f9fbfe] p-3">
                  <b className="text-emerald-700">Passa a poder</b>
                  <ul className="mt-1 space-y-0.5 leading-relaxed text-slate-600">
                    {mudancasUm.ganha.map((frase) => (
                      <li key={frase}>{frase}</li>
                    ))}
                    {mudancasUm.ganha.length === 0 && <li>Nada novo.</li>}
                  </ul>
                </div>
                <div className="rounded-xl bg-[#f9fbfe] p-3">
                  <b className="text-red-700">Deixa de poder</b>
                  <ul className="mt-1 space-y-0.5 leading-relaxed text-slate-600">
                    {mudancasUm.perde.map((frase) => (
                      <li key={frase}>{frase}</li>
                    ))}
                    {mudancasUm.perde.length === 0 && <li>Nada é retirado.</li>}
                  </ul>
                </div>
              </div>
              {menorLigadoHoje(hojeDoMembro) && (
                <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-900">
                  Cadastro de menor: hoje ligado → será desligado ao aplicar.
                </p>
              )}
            </>
          )}

          {conferindo === 'varios' && (
            <>
              <p className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] font-semibold leading-relaxed text-amber-900">
                <Lock size={15} className="mt-0.5 shrink-0" />
                Cofre e conta Google fora do lote: ninguém ganha acesso novo e cada pessoa mantém o que já tem.
              </p>
              <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-slate-600">
                {varios.map((id) => {
                  const pessoa = members.find((m) => m.user_id === id)
                  if (!pessoa) return null
                  return (
                    <li key={id} className="rounded-xl bg-[#f9fbfe] px-3 py-2">
                      <b className="text-slate-800">{pessoa.name}:</b>{' '}
                      {fraseMudancas(pessoa.name, efetivoDoMembro(pessoa), alvoParaLote(alvo, efetivoDoMembro(pessoa)))}
                    </li>
                  )
                })}
              </ul>
              {sensiveisLote.length > 0 && (
                <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-3">
                  <b className="flex items-center gap-1.5 text-[13px] font-black text-amber-900">
                    <AlertTriangle size={15} /> Acesso sensível sendo liberado no lote
                  </b>
                  <ul className="mt-1.5 space-y-1 text-[13px] leading-relaxed text-amber-900">
                    {sensiveisLote.map(({ pessoa, ganhos }) => (
                      <li key={pessoa.user_id}>
                        <b>{pessoa.name}</b> ganha: {ganhos.map((g) => g.rotulo.toLowerCase()).join(', ')}.
                      </li>
                    ))}
                  </ul>
                  <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-2 text-[13px] font-bold text-amber-900 md:min-h-0">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 shrink-0 accent-amber-600"
                      checked={confirmacaoLote}
                      onChange={(e) => setConfirmacaoLote(e.target.checked)}
                    />
                    Confirmo liberar esse acesso sensível para as pessoas listadas.
                  </label>
                </div>
              )}
            </>
          )}

          <details className="mt-3">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-xs font-semibold text-slate-400 md:min-h-0">Detalhe técnico</summary>
            <div className="mt-1.5 space-y-1 text-xs leading-relaxed text-slate-500">
              {perfilBanco ? (
                <p>
                  Perfil base: <b>{perfilBanco.name}</b> ({environment === 'test' ? 'homologação' : 'produção'}),
                  com os ajustes por área por cima, gravados como exceções permitir/negar.
                </p>
              ) : (
                <p>Sem perfil base novo: mantém o perfil atual e grava os ajustes como exceções permitir/negar.</p>
              )}
              {conferindo === 'um' && (
                <>
                  <p>
                    Passa a poder (permissões):{' '}
                    {diff.ganha.length ? diff.ganha.map(traduzirSlug).join('; ') : 'nenhuma nova'}.
                  </p>
                  <p>
                    Deixa de poder (permissões):{' '}
                    {diff.perde.length ? diff.perde.map(traduzirSlug).join('; ') : 'nenhuma retirada'}.
                  </p>
                </>
              )}
            </div>
          </details>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            Depois de gravar, o sistema relê o acesso e confere. Se não bater, restaura o anterior
            e avisa. O cadastro de menor continua desligado.
          </p>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setConferindo(null)}
              className="min-h-[44px] rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-200 md:min-h-0"
            >
              Voltar e ajustar
            </button>
            <button
              type="button"
              disabled={aplicando || (conferindo === 'varios' && sensiveisLote.length > 0 && !confirmacaoLote)}
              onClick={() => void aplicar(conferindo)}
              className="min-h-[44px] rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-50 md:min-h-0"
            >
              {aplicando ? 'Aplicando e conferindo…' : 'Aplicar agora'}
            </button>
          </div>
        </ModalSynapse>
      )}
    </div>
  )
}
