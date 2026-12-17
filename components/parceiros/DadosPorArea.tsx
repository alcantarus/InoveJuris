'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle, Check, Copy, Eye, EyeOff, History, KeyRound, Loader2, Lock, Plus,
  ShieldCheck, Sparkles, Trash2, Users, X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  criarCampoArea, editarCampoArea, fetchDadosPorArea, fetchHistoricoCofre,
  gravarCampoArea, limparInssLegado, migrarInss, registrarConsentimentoArea,
  registrarCopiaArea, removerCampoArea, revelarCampoArea,
  type CampoArea, type HistoricoCofreItem, type SecaoArea,
} from '@/lib/cofre/api-client'
import { NIVEIS_CUIDADO, type NivelCuidado } from '@/lib/cofre/logic'

const INPUT = 'min-h-[44px] md:min-h-0 w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'
const BTN = 'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold md:min-h-0 text-slate-600 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700 disabled:opacity-50'
const BTN_PRIMARY = 'min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition hover:from-blue-700 hover:to-cyan-600 disabled:opacity-50'
const CARD = 'relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]'
const LABEL = 'text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'

const fmtData = (v?: string | null) =>
  v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : null

const ROTULO_ACAO: Record<string, string> = {
  reveal: 'revelou', copy: 'copiou', create: 'cadastrou', update: 'trocou', delete: 'removeu',
  migrate: 'migrou para o cofre', legacy_clear: 'apagou o texto antigo', consent: 'registrou consentimento',
}

/**
 * "Dados por Área" na ficha: uma seção por área jurídica que a pessoa pode
 * ver (sem permissão na área, a seção não existe). Cofre mascarado, revelar
 * com confirmação + contagem para remascarar, copiar, trocar, consentimento
 * e histórico de acessos. Skin Synapse.
 */
export function DadosPorArea({ clientId, clientName }: { clientId: number; clientName: string }) {
  const [secoes, setSecoes] = useState<SecaoArea[] | null>(null)
  const [cofreDisponivel, setCofreDisponivel] = useState(true)
  const [areasHabilitadas, setAreasHabilitadas] = useState<number | null>(null)
  const [erro, setErro] = useState('')
  const [historico, setHistorico] = useState<HistoricoCofreItem[] | null>(null)
  const [filtroAcao, setFiltroAcao] = useState('')
  const [filtroAreaHist, setFiltroAreaHist] = useState('')
  const [novoCampo, setNovoCampo] = useState<{
    areaCode: string; label: string; nivel: NivelCuidado; isDocumentVariable: boolean
  } | null>(null)
  const [ehAdministrador, setEhAdministrador] = useState(false)
  const [verComo, setVerComo] = useState<string>('todas')
  const [campoGlobal, setCampoGlobal] = useState<{
    areaCode: string; label: string; nivel: NivelCuidado; isDocumentVariable: boolean
  }>({ areaCode: '', label: '', nivel: 'normal', isDocumentVariable: false })
  const [confirmacao, setConfirmacao] = useState<{
    titulo: string; corpo: string; rotulo: string
  } | null>(null)
  const confirmRef = useRef<((v: boolean) => void) | null>(null)
  const pedirConfirmacao = useCallback((titulo: string, corpo: string, rotulo = 'Confirmar') =>
    new Promise<boolean>((resolve) => {
      confirmRef.current = resolve
      setConfirmacao({ titulo, corpo, rotulo })
    }), [])
  const fecharConfirmacao = (v: boolean) => {
    setConfirmacao(null)
    confirmRef.current?.(v)
    confirmRef.current = null
  }

  const load = useCallback(async () => {
    try {
      const data = await fetchDadosPorArea(clientId)
      setSecoes(data.secoes)
      setCofreDisponivel(data.cofreDisponivel)
      setAreasHabilitadas(data.areasHabilitadas)
      setEhAdministrador(data.ehAdministrador)
      setErro('')
    } catch (e: any) {
      setSecoes([])
      setErro(e?.message || 'Não foi possível carregar os dados por área.')
    }
  }, [clientId])
  useEffect(() => { void load() }, [load])

  const carregarHistorico = useCallback(async () => {
    try {
      setHistorico(await fetchHistoricoCofre({ clientId, action: filtroAcao || undefined, areaCode: filtroAreaHist || undefined }))
    } catch (e: any) {
      toast.error(e?.message || 'Histórico indisponível para você.')
      setHistorico([])
    }
  }, [clientId, filtroAcao, filtroAreaHist])
  useEffect(() => { void carregarHistorico() }, [carregarHistorico])

  if (secoes === null) {
    return (
      <div className={`${CARD} flex items-center gap-2 p-3.5 sm:p-5 text-sm text-slate-500`} role="status">
        <Loader2 className="animate-spin text-blue-600" size={16} /> Carregando dados por área…
      </div>
    )
  }
  if (erro) {
    return (
      <div role="alert" className="flex gap-3 rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        <AlertTriangle size={18} className="shrink-0" /> {erro}
      </div>
    )
  }
  if (secoes.length === 0) {
    return (
      <div className={`${CARD} p-4 sm:p-6 text-center`}>
        <Lock className="mx-auto text-blue-500" size={22} />
        <p className="mt-2 text-sm font-bold text-slate-700">
          {areasHabilitadas === 0
            ? 'Nenhuma área de atuação habilitada neste ambiente'
            : 'Nenhuma área liberada para você nesta ficha'}
        </p>
        <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
          {areasHabilitadas === 0
            ? 'As seções (Previdenciário, Criminal, Tributário…) nascem das áreas habilitadas da organização neste ambiente. Habilite as áreas em Usuários & Organizações para o cofre aparecer aqui.'
            : 'Os dados por área (Previdenciário, Criminal, Tributário…) só aparecem para quem tem acesso à área. Peça a liberação em Usuários & Organizações.'}
        </p>
      </div>
    )
  }

  const ordemArea = (nome: string) => {
    const n = nome.toLowerCase()
    if (/previdenci/.test(n)) return 0
    if (/trabalh/.test(n)) return 1
    if (/tribut|fiscal/.test(n)) return 2
    if (/criminal|penal/.test(n)) return 3
    if (/geral/.test(n)) return 4
    return 5
  }
  const secoesOrdenadas = [...secoes].sort((a, b) => ordemArea(a.area.nome) - ordemArea(b.area.nome))
  const secoesVisiveisNaTela = verComo === 'todas'
    ? secoesOrdenadas
    : secoesOrdenadas.filter((x) => x.area.codigo === verComo)
  const totalCofre = secoes.reduce(
    (n, x) => n + x.campos.filter((c) => c.nivel === 'cofre').length, 0)

  return (
    <div className="space-y-4">
      {/* Cabeçalho como no mockup aprovado */}
      <header className="relative overflow-hidden rounded-[18px] bg-gradient-to-r from-blue-700 via-blue-600 to-cyan-500 p-3.5 text-white shadow-[0_14px_34px_-14px_rgba(37,99,235,.65)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/30">
              <KeyRound size={21} />
            </span>
            <div className="min-w-0">
              <p className="ij-break text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-100">
                Ficha do parceiro · {clientName}
              </p>
              <h2 className="text-[20px] font-extrabold leading-tight tracking-tight sm:text-xl">Dados por Área</h2>
              <p className="mt-0.5 max-w-xl text-[13px] leading-relaxed text-blue-50">
                Cada área jurídica tem a sua seção. Segredo fica no cofre, cifrado,
                e só revela quem tem o cadeado da área — com registro de quem revelou.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px] font-bold">
            <span className="rounded-full bg-white/15 px-3 py-1.5 ring-1 ring-white/25">
              {secoes.length} área(s) para você
            </span>
            <span className="rounded-full bg-white/15 px-3 py-1.5 ring-1 ring-white/25">
              {totalCofre} campo(s) de cofre
            </span>
            {ehAdministrador && (
              <span className="rounded-full bg-white px-3 py-1.5 text-blue-700">Administrador</span>
            )}
          </div>
        </div>
        {/* "Ver como" do mockup, em versão real: filtra as SUAS áreas.
            Área sem permissão não existe aqui — nem o nome aparece. */}
        <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Ver como">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-cyan-100">Ver como</span>
          <button
            type="button" onClick={() => setVerComo('todas')}
            className={`min-h-[44px] rounded-full px-3.5 py-1.5 text-xs font-bold transition md:min-h-0 ${verComo === 'todas'
              ? 'bg-white text-blue-700 shadow'
              : 'bg-white/10 text-white ring-1 ring-white/30 hover:bg-white/20'}`}
          >
            Meu acesso real (todas)
          </button>
          {secoes.map((x) => (
            <button
              key={x.area.codigo} type="button" onClick={() => setVerComo(x.area.codigo)}
              className={`min-h-[44px] rounded-full px-3.5 py-1.5 text-xs font-bold transition md:min-h-0 ${verComo === x.area.codigo
                ? 'bg-white text-blue-700 shadow'
                : 'bg-white/10 text-white ring-1 ring-white/30 hover:bg-white/20'}`}
            >
              {x.area.nome}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-blue-100">
          Quem não tem acesso a uma área nem enxerga a seção dela nesta ficha.
        </p>
      </header>

      {!cofreDisponivel && (
        <p role="alert" className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-semibold text-amber-800">
          <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-500" />
          Cofre indisponível: a chave do servidor ainda não foi configurada. Nada é gravado em
          texto puro — configure a variável COFRE_CHAVE_MESTRA na Vercel.
        </p>
      )}

      {secoesVisiveisNaTela.map((secao) => (
        <section key={secao.area.codigo} className={`${CARD} p-3.5 sm:p-5`} aria-label={`Dados da área ${secao.area.nome}`}>
          <span className="absolute left-5 right-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-3">
              <span className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-white ${gradienteDaArea(secao.area.nome)}`}>
                {secao.campos.some((c) => c.nivel === 'cofre') ? <Lock size={17} /> : <span className="text-sm font-extrabold">{secao.area.nome.slice(0, 1).toUpperCase()}</span>}
              </span>
              <div>
                <p className={LABEL}>Dados por área</p>
                <h3 className="text-base font-extrabold tracking-tight text-slate-900">{secao.area.nome}</h3>
                <p className="text-[11px] font-semibold text-slate-400">{subtituloDaArea(secao.area.nome)}</p>
              </div>
            </div>
            <span className="flex flex-wrap gap-1.5">
              {secao.campos.some((c) => c.nivel === 'cofre') && (
                <span className="syn-pill border border-[#0b2a5b] bg-[#0b2a5b] text-[#bfe3ff]"><Lock size={12} /> Cofre desta área</span>
              )}
              <span className="syn-pill border border-slate-200 bg-slate-50 text-slate-500">{secao.campos.length} campo(s)</span>
              <span className={`syn-pill border ${secao.canVaultRead ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
                {secao.canVaultRead ? 'Liberado para você' : 'Trancado para você'}
              </span>
            </span>
          </div>

          <div className="mt-3 space-y-2.5">
            {secao.campos.length === 0 && (
              <p className="text-xs leading-relaxed text-slate-500">Nenhum dado de {secao.area.nome} para este parceiro ainda. Quando um campo desta área for criado, ele aparece aqui — e só para quem tem a área liberada.</p>
            )}
            {secao.campos.map((campo) => (
              <CampoLinha
                key={`${campo.key}-${campo.defId ?? 'sistema'}`}
                clientId={clientId} clientName={clientName} secao={secao} campo={campo}
                onChanged={() => void load()} pedirConfirmacao={pedirConfirmacao}
              />
            ))}
          </div>

          {novoCampo?.areaCode === secao.area.codigo ? (
            <form
              className="mt-4 space-y-3 rounded-2xl border border-[#e8eef5] bg-[#f9fbfe] p-3.5"
              onSubmit={async (e) => {
                e.preventDefault()
                try {
                  const r: any = await criarCampoArea(novoCampo)
                  toast.success(
                    r.variavel
                      ? `Campo criado na área ${secao.area.nome}. Variável de documento: [[${r.variavel}]]`
                      : `Campo criado na área ${secao.area.nome}.`
                  )
                  setNovoCampo(null)
                  void load()
                } catch (err: any) {
                  toast.error(err?.message || 'Não foi possível criar o campo.')
                }
              }}
            >
              <p className="text-xs font-extrabold text-slate-800">
                Novo campo na área {secao.area.nome}
              </p>
              <input
                className={INPUT} placeholder="Nome do campo (ex.: Número do BO)"
                value={novoCampo.label} required
                onChange={(e) => setNovoCampo({ ...novoCampo, label: e.target.value })}
              />
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2" role="radiogroup" aria-label="Nível de cuidado">
                {NIVEIS_CUIDADO.map((n) => (
                  <label
                    key={n.id}
                    className={`block min-h-[44px] min-w-0 cursor-pointer break-words rounded-xl border p-2 text-xs sm:p-2.5 ${novoCampo.nivel === n.id
                      ? 'border-blue-300 bg-blue-50 text-blue-900'
                      : 'border-[#e3e8f2] bg-white text-slate-600'}`}
                  >
                    <input
                      type="radio" name={`nivel-${secao.area.codigo}`} className="mr-1.5 accent-blue-600"
                      checked={novoCampo.nivel === n.id}
                      onChange={() => setNovoCampo({
                        ...novoCampo, nivel: n.id,
                        isDocumentVariable: n.id === 'normal' ? novoCampo.isDocumentVariable : false,
                      })}
                    />
                    <b>{n.rotulo}</b>
                    <span className="mt-1 block font-normal leading-snug text-slate-500">{n.descricao}</span>
                  </label>
                ))}
              </div>
              <label className={`flex min-h-[44px] cursor-pointer items-start gap-2 py-1 text-xs font-semibold md:min-h-0 md:py-0 ${novoCampo.nivel === 'normal' ? 'text-slate-700' : 'text-slate-400'}`}>
                <input
                  type="checkbox" className="mt-0.5 accent-blue-600"
                  disabled={novoCampo.nivel !== 'normal'}
                  checked={novoCampo.isDocumentVariable}
                  onChange={(e) => setNovoCampo({ ...novoCampo, isDocumentVariable: e.target.checked })}
                />
                Pode virar variável de documento
                <span className="font-normal text-slate-500">
                  {novoCampo.nivel === 'normal'
                    ? 'o valor preenche modelos automaticamente'
                    : 'só campo Normal pode — Sensível e Cofre nunca vão para documento'}
                </span>
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={BTN_PRIMARY}>Criar campo</button>
                <button type="button" className={BTN} onClick={() => setNovoCampo(null)}>Cancelar</button>
              </div>
            </form>
          ) : (
            <>
            {sugestoesDaArea(secao).map((sug) => (
              <button
                key={sug.label} type="button" className={`${BTN} mt-4 mr-2 border-violet-200 bg-violet-50 text-violet-700 hover:border-violet-300 hover:bg-violet-100 hover:text-violet-800`}
                onClick={async () => {
                  try {
                    await criarCampoArea({
                      areaCode: secao.area.codigo, label: sug.label,
                      nivel: sug.nivel, isDocumentVariable: false,
                    })
                    toast.success(`"${sug.label}" criado no cofre de ${secao.area.nome}.`)
                    void load()
                  } catch (e: any) { toast.error(e?.message || 'Não foi possível criar.') }
                }}
              >
                <Sparkles size={14} /> Criar {sug.label} ({sug.nivel === 'cofre' ? 'Cofre' : 'Normal'})
              </button>
            ))}
            <button
              type="button" className={`${BTN} mt-4`}
              onClick={() => setNovoCampo({
                areaCode: secao.area.codigo, label: '', nivel: 'normal', isDocumentVariable: false,
              })}
            >
              <Plus size={14} /> Novo campo nesta área
            </button>
            </>
          )}
        </section>
      ))}

      {/* Quem pode ver este cofre — painel do mockup. Os interruptores de
          verdade moram em Usuários & Organizações (cadeados por pessoa);
          aqui mostramos o SEU estado por área e o caminho para gerenciar,
          sem interruptor decorativo que finge conceder acesso. */}
      <section className={`${CARD} p-3.5 sm:p-5`} aria-label="Quem pode ver este cofre">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
            <Users size={16} className="text-blue-600" /> Quem pode ver este cofre
          </h3>
          <a href="/organizacao" className={BTN}>
            Gerenciar em Usuários &amp; Organizações
          </a>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
          O cadeado é por pessoa e por área: quem trabalha no Criminal não revela
          senha do Previdenciário. Abaixo, o seu acesso hoje; para liberar ou
          trancar outra pessoa, use os cadeados em Acessos.
        </p>
        <ul className="mt-3 space-y-2">
          {secoes.map((x) => {
            const estado = x.canVaultUpdate
              ? 'Você pode revelar e trocar'
              : x.canVaultRead ? 'Você pode revelar' : 'Trancado para você'
            const ligado = x.canVaultRead || x.canVaultUpdate
            return (
              <li key={x.area.codigo} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#e8eef5] bg-[#f9fbfe] px-3.5 py-2.5">
                <span className="flex items-center gap-2.5 text-sm font-bold text-slate-800">
                  <Lock size={14} className={ligado ? 'text-emerald-600' : 'text-slate-400'} />
                  Cofre de {x.area.nome}
                </span>
                <span className="flex items-center gap-2.5">
                  <span className={`text-xs font-bold ${ligado ? 'text-emerald-700' : 'text-slate-500'}`}>{estado}</span>
                  <span aria-hidden className={`relative h-6 w-11 rounded-full transition ${ligado ? 'bg-emerald-500' : 'bg-slate-300'}`}>
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${ligado ? 'left-[22px]' : 'left-0.5'}`} />
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      </section>

      {/* Criar campo personalizado "lá embaixo", como no mockup: escolhe a
          área e ele nasce na seção certa. */}
      <section className={`${CARD} p-3.5 sm:p-5`} aria-label="Criar campo personalizado">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
          <Plus size={16} className="text-blue-600" /> Criar campo personalizado
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
          Escolha a área e o nível de cuidado: o campo nasce dentro da seção
          daquela área, só para quem tem acesso a ela. Ex.: “Número do BO”
          na área Criminal.
        </p>
        <form
          className="mt-3 grid gap-2.5 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={async (e) => {
            e.preventDefault()
            const areaCode = campoGlobal.areaCode || secoes[0]?.area.codigo
            if (!areaCode) return
            try {
              const r: any = await criarCampoArea({ ...campoGlobal, areaCode })
              const nome = secoes.find((x) => x.area.codigo === areaCode)?.area.nome || areaCode
              toast.success(r.variavel
                ? `Campo criado em ${nome}. Variável: [[${r.variavel}]]`
                : `Campo criado em ${nome}, na seção da área.`)
              setCampoGlobal({ areaCode: '', label: '', nivel: 'normal', isDocumentVariable: false })
              setVerComo(areaCode)
              void load()
            } catch (err: any) { toast.error(err?.message || 'Não foi possível criar o campo.') }
          }}
        >
          <input
            className={INPUT} placeholder="Nome do campo (ex.: Número do BO)" required
            value={campoGlobal.label}
            onChange={(e) => setCampoGlobal({ ...campoGlobal, label: e.target.value })}
          />
          <select
            className={INPUT} aria-label="Área do campo"
            value={campoGlobal.areaCode || secoes[0]?.area.codigo || ''}
            onChange={(e) => setCampoGlobal({ ...campoGlobal, areaCode: e.target.value })}
          >
            {secoes.map((x) => (
              <option key={x.area.codigo} value={x.area.codigo}>{x.area.nome}</option>
            ))}
          </select>
          <button type="submit" className={BTN_PRIMARY}>Criar campo</button>
          <div className="grid grid-cols-3 gap-1.5 sm:col-span-3 sm:gap-2" role="radiogroup" aria-label="Nível de cuidado do novo campo">
            {NIVEIS_CUIDADO.map((n) => (
              <label
                key={n.id}
                className={`block min-h-[44px] min-w-0 cursor-pointer break-words rounded-xl border p-2 text-xs sm:p-2.5 ${campoGlobal.nivel === n.id
                  ? 'border-blue-300 bg-blue-50 text-blue-900'
                  : 'border-[#e3e8f2] bg-white text-slate-600'}`}
              >
                <input
                  type="radio" name="nivel-global" className="mr-1.5 accent-blue-600"
                  checked={campoGlobal.nivel === n.id}
                  onChange={() => setCampoGlobal({
                    ...campoGlobal, nivel: n.id,
                    isDocumentVariable: n.id === 'normal' ? campoGlobal.isDocumentVariable : false,
                  })}
                />
                <b>{n.rotulo}</b>
                <span className="mt-1 block font-normal leading-snug text-slate-500">{n.descricao}</span>
              </label>
            ))}
          </div>
          <label className={`flex min-h-[44px] cursor-pointer items-start gap-2 py-1 text-xs font-semibold md:min-h-0 md:py-0 sm:col-span-3 ${campoGlobal.nivel === 'normal' ? 'text-slate-700' : 'text-slate-400'}`}>
            <input
              type="checkbox" className="mt-0.5 accent-blue-600"
              disabled={campoGlobal.nivel !== 'normal'}
              checked={campoGlobal.isDocumentVariable}
              onChange={(e) => setCampoGlobal({ ...campoGlobal, isDocumentVariable: e.target.checked })}
            />
            Pode virar variável de documento
            <span className="font-normal text-slate-500">
              {campoGlobal.nivel === 'normal'
                ? 'o valor preenche modelos automaticamente'
                : 'só campo Normal pode — Sensível e Cofre nunca vão para documento'}
            </span>
          </label>
        </form>
      </section>

      <section className={`${CARD} p-3.5 sm:p-5`} aria-label="Histórico de acessos ao cofre">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
            <History size={16} className="text-blue-600" /> Histórico de acessos ao cofre
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="min-h-[44px] w-full min-w-0 flex-1 basis-40 rounded-xl border border-[#e3e8f2] bg-white px-2.5 py-2 text-xs font-bold text-slate-600 md:min-h-0 md:w-auto md:flex-none"
              value={filtroAcao} onChange={(e) => setFiltroAcao(e.target.value)}
              aria-label="Filtrar histórico por ação"
            >
              <option value="">Todas as ações</option>
              <option value="reveal">Revelações</option>
              <option value="update">Trocas</option>
              <option value="create">Cadastros</option>
              <option value="delete">Remoções</option>
              <option value="migrate">Migrações</option>
            </select>
            <button type="button" className={BTN} onClick={() => void carregarHistorico()}>
              {historico === null ? 'Ver histórico' : 'Atualizar'}
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar histórico por área">
          <button type="button" onClick={() => setFiltroAreaHist('')} className={`min-h-[44px] rounded-full px-3 py-1.5 text-[11px] font-bold md:min-h-0 ${filtroAreaHist === '' ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white' : 'border border-[#e3e8f2] bg-white text-slate-600'}`}>Todas as áreas</button>
          {secoesOrdenadas.map((x) => (
            <button key={x.area.codigo} type="button" onClick={() => setFiltroAreaHist(x.area.codigo)} className={`min-h-[44px] rounded-full px-3 py-1.5 text-[11px] font-bold md:min-h-0 ${filtroAreaHist === x.area.codigo ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white' : 'border border-[#e3e8f2] bg-white text-slate-600'}`}>{x.area.nome}</button>
          ))}
        </div>
        {historico !== null && (
          historico.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">Nenhum acesso registrado nesta área.</p>
          ) : (
            <ul className="mt-3 space-y-1.5 text-xs text-slate-600">
              {historico.map((h) => (
                <li key={h.id} className="ij-break flex flex-wrap gap-x-2 rounded-xl bg-[#f9fbfe] px-3 py-2">
                  <b className="text-slate-800">{h.actorName}</b>
                  <span>{ROTULO_ACAO[h.action] || h.action}</span>
                  <span className="font-semibold">{h.fieldLabel}</span>
                  <span>de {h.clientName}</span>
                  <span className="text-slate-400">· {fmtData(h.createdAt)}</span>
                </li>
              ))}
            </ul>
          )
        )}
      </section>

      {confirmacao && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={confirmacao.titulo}>
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[18px] bg-white shadow-2xl sm:rounded-[18px]">
            <span className="block h-[3px] bg-gradient-to-r from-blue-600 to-cyan-500" />
            <div className="p-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                  <Lock size={17} className="text-blue-600" /> {confirmacao.titulo}
                </h3>
                <button type="button" aria-label="Fechar" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-400 hover:text-slate-600 md:h-auto md:w-auto" onClick={() => fecharConfirmacao(false)}>
                  <X size={17} />
                </button>
              </div>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-600">{confirmacao.corpo}</p>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button type="button" className={`${BTN} flex-1 sm:flex-none`} onClick={() => fecharConfirmacao(false)}>Cancelar</button>
                <button type="button" className={`${BTN_PRIMARY} flex-1 sm:flex-none`} onClick={() => fecharConfirmacao(true)}>
                  <Check size={15} /> {confirmacao.rotulo}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function subtituloDaArea(nome: string): string {
  const n = nome.toLowerCase()
  if (/previdenci/.test(n)) return 'Benefícios, Meu INSS e revisões'
  if (/trabalh/.test(n)) return 'Verbas, PJe e acordos'
  if (/tribut|fiscal/.test(n)) return 'Impostos, e-CAC e certificado'
  if (/criminal|penal/.test(n)) return 'Inquéritos e processos criminais'
  if (/geral/.test(n)) return 'Vale para o escritório inteiro'
  return 'Dados desta área do parceiro'
}
function gradienteDaArea(nome: string): string {
  const n = nome.toLowerCase()
  if (/previdenci/.test(n)) return 'from-blue-600 to-cyan-500'
  if (/trabalh/.test(n)) return 'from-violet-600 to-blue-500'
  if (/tribut|fiscal/.test(n)) return 'from-[#0e7490] to-emerald-500'
  if (/criminal|penal/.test(n)) return 'from-rose-600 to-violet-500'
  return 'from-slate-500 to-blue-400'
}

/** Cofres de exemplo do mockup, como sugestão de um clique por área. */
function sugestoesDaArea(secao: SecaoArea): Array<{ label: string; nivel: NivelCuidado }> {
  const codigo = `${secao.area.codigo} ${secao.area.nome}`.toLowerCase()
  const todas: Array<{ quando: RegExp; label: string; nivel: NivelCuidado }> = [
    { quando: /trabalh/, label: 'Senha do PJe', nivel: 'cofre' },
    { quando: /tribut|fiscal/, label: 'Senha do e-CAC', nivel: 'cofre' },
    { quando: /criminal|penal/, label: 'Número do BO', nivel: 'normal' },
  ]
  return todas
    .filter((x) => x.quando.test(codigo))
    .filter((x) => !secao.campos.some((c) => c.label.toLowerCase() === x.label.toLowerCase()))
    .map(({ label, nivel }) => ({ label, nivel }))
}

type PedirConfirmacao = (titulo: string, corpo: string, rotulo?: string) => Promise<boolean>

function CampoLinha({ clientId, clientName, secao, campo, onChanged, pedirConfirmacao }: {
  clientId: number; clientName: string; secao: SecaoArea; campo: CampoArea
  onChanged: () => void; pedirConfirmacao: PedirConfirmacao
}) {
  const [revelado, setRevelado] = useState<string | null>(null)
  const [restam, setRestam] = useState(0)
  const [editando, setEditando] = useState(false)
  const [novoValor, setNovoValor] = useState('')
  const [consentimento, setConsentimento] = useState(false)
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  const remascarar = useCallback(() => {
    setRevelado(null)
    setRestam(0)
    if (timer.current) clearInterval(timer.current)
  }, [])
  useEffect(() => () => { if (timer.current) clearInterval(timer.current) }, [])

  const revelar = async () => {
    if (!(await pedirConfirmacao(
      `Revelar "${campo.label}"?`,
      `Você vai ver o valor de ${clientName}.\n\n` +
      'A revelação fica registrada no histórico (quem, quando, qual cliente) ' +
      'e o valor volta a ficar mascarado em 10 segundos.',
      'Revelar'
    ))) return
    setBusy(true)
    try {
      const r = await revelarCampoArea(clientId, secao.area.codigo, campo)
      setRevelado(r.valor)
      setRestam(r.remascararEmSegundos)
      if (timer.current) clearInterval(timer.current)
      timer.current = setInterval(() => {
        setRestam((s) => {
          if (s <= 1) { remascarar(); return 0 }
          return s - 1
        })
      }, 1000)
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível revelar.')
    } finally {
      setBusy(false)
    }
  }

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await gravarCampoArea(clientId, secao.area.codigo, campo, novoValor, consentimento)
      toast.success(campo.temValor ? 'Valor trocado e registrado.' : 'Valor guardado.')
      setEditando(false); setNovoValor(''); setConsentimento(false); remascarar()
      onChanged()
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível gravar.')
    } finally {
      setBusy(false)
    }
  }

  const nivelPill = campo.nivel === 'cofre'
    ? 'border-[#0b2a5b] bg-[#0b2a5b] text-[#bfe3ff]'
    : campo.nivel === 'sensivel'
      ? 'border-amber-200 bg-amber-50 text-amber-700'
      : 'border-slate-200 bg-slate-50 text-slate-500'
  const podeMexer = campo.nivel === 'cofre' ? secao.canVaultUpdate : true

  return (
    <div className="rounded-2xl border border-[#e8eef5] bg-[#f9fbfe] px-3.5 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-slate-800">{campo.label}</span>
        <span className={`syn-pill border ${nivelPill}`}>
          {campo.nivel === 'cofre' && <Lock size={11} />}
          {campo.nivel === 'cofre' ? 'Cofre · senha' : campo.nivel === 'sensivel' ? 'Sensível' : 'Normal'}
        </span>
        {campo.variavel && (
          <span className="syn-pill border border-blue-200 bg-blue-50 text-blue-700">Vai para documento</span>
        )}
      </div>

      {campo.trancado ? (
        <p className="mt-1.5 text-xs text-slate-500">
          Trancado para você. Quem tem o cadeado do cofre de {secao.area.nome} revela aqui;
          a liberação é feita em Usuários &amp; Organizações.
        </p>
      ) : (
        <>
          <p className={`mt-1.5 break-all rounded-xl border px-3 py-2 text-sm font-semibold ${campo.nivel === 'normal'
            ? 'border-transparent px-0 py-0 text-slate-800'
            : 'border-[#e3e8f2] bg-white font-mono tracking-wide text-slate-800'}`} aria-live="polite">
            {revelado !== null
              ? revelado
              : campo.nivel === 'normal'
                ? (campo.valor || '—')
                : (campo.mascara || '— não cadastrado')}
            {revelado !== null && (
              <span className="ml-2 text-[11px] font-bold text-amber-600">
                Visível por mais {restam}s · revelação registrada
              </span>
            )}
          </p>
          {(campo.consentAt || campo.updatedAt) && (
            <p className="mt-1 text-[11px] text-slate-500">
              {campo.consentAt
                ? `Consentimento registrado em ${fmtData(campo.consentAt)}${campo.consentByName ? ` por ${campo.consentByName}` : ''}. `
                : campo.nivel === 'cofre' && campo.temValor
                  ? 'Consentimento ainda não registrado. '
                  : ''}
              {campo.updatedAt && `Última troca em ${fmtData(campo.updatedAt)}${campo.updatedByName ? ` por ${campo.updatedByName}` : ''}.`}
            </p>
          )}
          {campo.legadoPendente && (
            <p className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold text-amber-700">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              Existe senha antiga guardada em texto no cadastro. Migre para o cofre (cifrado);
              o texto antigo só é apagado depois, com conferência.
            </p>
          )}

          <div className="mt-2.5 flex flex-wrap gap-2 max-sm:[&>button]:flex-1">
            {campo.nivel !== 'normal' && campo.temValor && revelado === null && (
              <button type="button" className={campo.nivel === 'cofre' ? BTN_PRIMARY : BTN} disabled={busy} onClick={() => void revelar()}>
                <Eye size={14} /> {campo.nivel === 'cofre' ? 'Revelar' : 'Mostrar'}
              </button>
            )}
            {revelado !== null && (
              <>
                <button
                  type="button" className={BTN}
                  onClick={async () => {
                    try {
                      await registrarCopiaArea(clientId, secao.area.codigo, campo)
                      await navigator.clipboard.writeText(revelado)
                      toast.success('Copiado. A cópia também ficou registrada.')
                    } catch (e: any) {
                      try {
                        await navigator.clipboard.writeText(revelado)
                        toast.warning('Copiado, mas o registro da cópia aguarda o SQL do cofre (ação copy).')
                      } catch { toast.error(e?.message || 'Não foi possível copiar.') }
                    }
                  }}
                >
                  <Copy size={14} /> Copiar
                </button>
                <button type="button" className={BTN} onClick={remascarar}>
                  <EyeOff size={14} /> {campo.nivel === 'cofre' ? 'Ocultar agora' : 'Ocultar'}
                </button>
              </>
            )}
            {podeMexer && !editando && (
              <button type="button" className={BTN} disabled={busy} onClick={() => setEditando(true)}>
                {campo.temValor ? (campo.nivel === 'cofre' ? 'Trocar senha' : 'Editar campo') : (campo.nivel === 'cofre' ? 'Cadastrar senha' : 'Cadastrar valor')}
              </button>
            )}
            {campo.legadoPendente && secao.canVaultUpdate && (
              <button
                type="button" className={BTN} disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await migrarInss(clientId)
                    toast.success('Senha migrada para o cofre. Confira revelando e depois apague o texto antigo.')
                    onChanged()
                  } catch (e: any) { toast.error(e?.message || 'Falha na migração.') }
                  finally { setBusy(false) }
                }}
              >
                <ShieldCheck size={14} /> Migrar para o cofre
              </button>
            )}
            {campo.sistema && campo.temValor && secao.canVaultUpdate && (
              <button
                type="button" className={BTN} disabled={busy}
                onClick={async () => {
                  if (!(await pedirConfirmacao('Apagar a senha antiga em texto?', 'A senha continua no cofre, cifrada. Isso não tem volta.', 'Apagar texto antigo'))) return
                  setBusy(true)
                  try {
                    await limparInssLegado(clientId)
                    toast.success('Texto antigo apagado. A senha vive só no cofre.')
                    onChanged()
                  } catch (e: any) { toast.error(e?.message || 'Não foi possível apagar.') }
                  finally { setBusy(false) }
                }}
              >
                <Trash2 size={14} /> Apagar texto antigo
              </button>
            )}
            {campo.nivel === 'cofre' && campo.temValor && !campo.consentAt && secao.canVaultUpdate && (
              <button
                type="button" className={BTN} disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await registrarConsentimentoArea(clientId, secao.area.codigo, campo)
                    toast.success('Consentimento registrado.')
                    onChanged()
                  } catch (e: any) { toast.error(e?.message || 'Falha ao registrar.') }
                  finally { setBusy(false) }
                }}
              >
                <ShieldCheck size={14} /> Registrar consentimento
              </button>
            )}
            {campo.temValor && podeMexer && (
              <button
                type="button" className={`${BTN} hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700`}
                disabled={busy}
                onClick={async () => {
                  if (!(await pedirConfirmacao(`Remover "${campo.label}"?`, `O valor de ${clientName} será removido e fica registrado no histórico.`, 'Remover'))) return
                  setBusy(true)
                  try {
                    await removerCampoArea(clientId, secao.area.codigo, campo)
                    toast.success('Valor removido.')
                    remascarar(); onChanged()
                  } catch (e: any) { toast.error(e?.message || 'Falha ao remover.') }
                  finally { setBusy(false) }
                }}
              >
                <Trash2 size={14} /> Remover
              </button>
            )}
            {campo.defId && (
              <EditarNivelCampo campo={campo} onChanged={onChanged} pedirConfirmacao={pedirConfirmacao} />
            )}
          </div>

          {editando && (
            <form className="mt-3 space-y-2.5" onSubmit={salvar}>
              <input
                className={INPUT} required autoComplete="off"
                type={campo.nivel === 'cofre' ? 'password' : 'text'}
                placeholder={campo.nivel === 'cofre' ? 'Novo segredo (fica cifrado)' : 'Novo valor'}
                value={novoValor} onChange={(e) => setNovoValor(e.target.value)}
              />
              {campo.nivel === 'cofre' && (
                <label className="flex min-h-[44px] cursor-pointer items-start gap-2 py-1 text-xs font-semibold text-slate-700 md:min-h-0 md:py-0">
                  <input
                    type="checkbox" className="mt-0.5 accent-blue-600"
                    checked={consentimento} onChange={(e) => setConsentimento(e.target.checked)}
                  />
                  O cliente autorizou guardar este segredo no cofre
                  <span className="font-normal text-slate-500">data e quem cadastrou ficam registrados</span>
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={BTN_PRIMARY} disabled={busy}>
                  {busy ? 'Gravando…' : 'Guardar'}
                </button>
                <button type="button" className={BTN} onClick={() => setEditando(false)}>Cancelar</button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  )
}

function EditarNivelCampo({ campo, onChanged, pedirConfirmacao }: {
  campo: CampoArea; onChanged: () => void; pedirConfirmacao: PedirConfirmacao
}) {
  const [aberto, setAberto] = useState(false)
  const [nivel, setNivel] = useState<NivelCuidado>(campo.nivel)
  const [variavel, setVariavel] = useState(Boolean(campo.isDocumentVariable))
  if (!aberto) {
    return (
      <button type="button" className={BTN} onClick={() => setAberto(true)}>
        Ajustar cuidado
      </button>
    )
  }
  const aplicar = async (confirmWarnings: boolean) => {
    try {
      await editarCampoArea(campo.defId!, {
        nivel, isDocumentVariable: nivel === 'normal' ? variavel : false, confirmWarnings,
      })
      toast.success('Nível de cuidado atualizado.')
      setAberto(false)
      onChanged()
    } catch (e: any) {
      if (e?.precisaConfirmar && e?.avisos?.length) {
        if (await pedirConfirmacao('Mudar o nível de cuidado?', `${e.avisos.join('\n\n')}\n\nContinuar mesmo assim?`, 'Continuar')) {
          await aplicar(true)
        }
        return
      }
      toast.error(e?.message || 'Não foi possível ajustar.')
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <select
        className="min-h-[44px] w-full min-w-0 flex-1 basis-40 rounded-xl border border-[#e3e8f2] bg-white px-2.5 py-2 text-xs font-bold text-slate-600 md:min-h-0 md:w-auto md:flex-none"
        value={nivel} aria-label="Nível de cuidado"
        onChange={(e) => setNivel(e.target.value as NivelCuidado)}
      >
        {NIVEIS_CUIDADO.map((n) => <option key={n.id} value={n.id}>{n.rotulo}</option>)}
      </select>
      <label className={`flex min-h-[44px] cursor-pointer items-center gap-1.5 text-xs font-semibold md:min-h-0 ${nivel === 'normal' ? 'text-slate-700' : 'text-slate-400'}`}>
        <input
          type="checkbox" className="accent-blue-600" disabled={nivel !== 'normal'}
          checked={variavel} onChange={(e) => setVariavel(e.target.checked)}
        />
        variável de documento
      </label>
      <button type="button" className={BTN} onClick={() => void aplicar(false)}>Aplicar</button>
      <button type="button" className={BTN} onClick={() => setAberto(false)}>Cancelar</button>
    </span>
  )
}
