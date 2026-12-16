'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle, Copy, Eye, EyeOff, History, Loader2, Lock, Plus, ShieldCheck, Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  criarCampoArea, editarCampoArea, fetchDadosPorArea, fetchHistoricoCofre,
  gravarCampoArea, limparInssLegado, migrarInss, registrarConsentimentoArea,
  removerCampoArea, revelarCampoArea,
  type CampoArea, type HistoricoCofreItem, type SecaoArea,
} from '@/lib/cofre/api-client'
import { NIVEIS_CUIDADO, type NivelCuidado } from '@/lib/cofre/logic'

const INPUT = 'w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'
const BTN = 'inline-flex items-center gap-1.5 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold text-slate-600 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700 disabled:opacity-50'
const BTN_PRIMARY = 'inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition hover:from-blue-700 hover:to-cyan-600 disabled:opacity-50'
const CARD = 'relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]'
const LABEL = 'text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'

const fmtData = (v?: string | null) =>
  v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : null

const ROTULO_ACAO: Record<string, string> = {
  reveal: 'revelou', create: 'cadastrou', update: 'trocou', delete: 'removeu',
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
  const [novoCampo, setNovoCampo] = useState<{
    areaCode: string; label: string; nivel: NivelCuidado; isDocumentVariable: boolean
  } | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await fetchDadosPorArea(clientId)
      setSecoes(data.secoes)
      setCofreDisponivel(data.cofreDisponivel)
      setAreasHabilitadas(data.areasHabilitadas)
      setErro('')
    } catch (e: any) {
      setSecoes([])
      setErro(e?.message || 'Não foi possível carregar os dados por área.')
    }
  }, [clientId])
  useEffect(() => { void load() }, [load])

  const carregarHistorico = async () => {
    try {
      setHistorico(await fetchHistoricoCofre({ clientId, action: filtroAcao || undefined }))
    } catch (e: any) {
      toast.error(e?.message || 'Histórico indisponível para você.')
      setHistorico([])
    }
  }

  if (secoes === null) {
    return (
      <div className={`${CARD} flex items-center gap-2 p-5 text-sm text-slate-500`} role="status">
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
      <div className={`${CARD} p-6 text-center`}>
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

  return (
    <div className="space-y-4">
      {!cofreDisponivel && (
        <p role="alert" className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-semibold text-amber-800">
          <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-500" />
          Cofre indisponível: a chave do servidor ainda não foi configurada. Nada é gravado em
          texto puro — configure a variável COFRE_CHAVE_MESTRA na Vercel.
        </p>
      )}

      {secoes.map((secao) => (
        <section key={secao.area.codigo} className={`${CARD} p-4 sm:p-5`} aria-label={`Dados da área ${secao.area.nome}`}>
          <span className="absolute left-5 right-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className={LABEL}>Dados por área</p>
              <h3 className="text-base font-extrabold tracking-tight text-slate-900">{secao.area.nome}</h3>
            </div>
            <span className={`syn-pill border ${secao.canVaultRead
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
              <Lock size={12} /> {secao.canVaultRead ? 'Cofre liberado para você' : 'Cofre trancado para você'}
            </span>
          </div>

          <div className="mt-3 space-y-2.5">
            {secao.campos.length === 0 && (
              <p className="text-xs text-slate-500">Nenhum campo nesta área ainda. Crie o primeiro abaixo.</p>
            )}
            {secao.campos.map((campo) => (
              <CampoLinha
                key={`${campo.key}-${campo.defId ?? 'sistema'}`}
                clientId={clientId} clientName={clientName} secao={secao} campo={campo}
                onChanged={() => void load()}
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
              <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Nível de cuidado">
                {NIVEIS_CUIDADO.map((n) => (
                  <label
                    key={n.id}
                    className={`cursor-pointer rounded-xl border p-2.5 text-xs ${novoCampo.nivel === n.id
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
              <label className={`flex items-start gap-2 text-xs font-semibold ${novoCampo.nivel === 'normal' ? 'text-slate-700' : 'text-slate-400'}`}>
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
            <button
              type="button" className={`${BTN} mt-4`}
              onClick={() => setNovoCampo({
                areaCode: secao.area.codigo, label: '', nivel: 'normal', isDocumentVariable: false,
              })}
            >
              <Plus size={14} /> Novo campo nesta área
            </button>
          )}
        </section>
      ))}

      <section className={`${CARD} p-4 sm:p-5`} aria-label="Histórico de acessos ao cofre">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
            <History size={16} className="text-blue-600" /> Histórico de acessos ao cofre
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="rounded-xl border border-[#e3e8f2] bg-white px-2.5 py-2 text-xs font-bold text-slate-600"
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
        {historico !== null && (
          historico.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">Nenhum acesso registrado com esse filtro.</p>
          ) : (
            <ul className="mt-3 space-y-1.5 text-xs text-slate-600">
              {historico.map((h) => (
                <li key={h.id} className="flex flex-wrap gap-x-2 rounded-xl bg-[#f9fbfe] px-3 py-2">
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
    </div>
  )
}

function CampoLinha({ clientId, clientName, secao, campo, onChanged }: {
  clientId: number; clientName: string; secao: SecaoArea; campo: CampoArea; onChanged: () => void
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
    if (!window.confirm(
      `Revelar "${campo.label}" de ${clientName}?\n\n` +
      'A revelação fica registrada no histórico (quem, quando, qual cliente) ' +
      'e o valor volta a ficar mascarado em 20 segundos.'
    )) return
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
    ? 'border-violet-200 bg-violet-50 text-violet-700'
    : campo.nivel === 'sensivel'
      ? 'border-amber-200 bg-amber-50 text-amber-700'
      : 'border-blue-200 bg-blue-50 text-blue-700'
  const podeMexer = campo.nivel === 'cofre' ? secao.canVaultUpdate : true

  return (
    <div className="rounded-2xl border border-[#e8eef5] bg-[#f9fbfe] px-3.5 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-slate-800">{campo.label}</span>
        <span className={`syn-pill border ${nivelPill}`}>
          {campo.nivel === 'cofre' && <Lock size={11} />}
          {campo.nivel === 'cofre' ? 'Cofre' : campo.nivel === 'sensivel' ? 'Sensível' : 'Normal'}
        </span>
        {campo.variavel && (
          <span className="text-[11px] font-semibold text-slate-400">variável [[{campo.variavel}]]</span>
        )}
      </div>

      {campo.trancado ? (
        <p className="mt-1.5 text-xs text-slate-500">
          Trancado para você. Quem tem o cadeado do cofre de {secao.area.nome} revela aqui;
          a liberação é feita em Usuários &amp; Organizações.
        </p>
      ) : (
        <>
          <p className="mt-1.5 break-all text-sm font-semibold text-slate-800" aria-live="polite">
            {revelado !== null
              ? revelado
              : campo.nivel === 'normal'
                ? (campo.valor || '—')
                : (campo.mascara || '— não cadastrado')}
            {revelado !== null && (
              <span className="ml-2 text-[11px] font-bold text-amber-600">
                mascarando em {restam}s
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

          <div className="mt-2.5 flex flex-wrap gap-2">
            {campo.nivel !== 'normal' && campo.temValor && revelado === null && (
              <button type="button" className={BTN} disabled={busy} onClick={() => void revelar()}>
                <Eye size={14} /> Revelar
              </button>
            )}
            {revelado !== null && (
              <>
                <button
                  type="button" className={BTN}
                  onClick={async () => {
                    try { await navigator.clipboard.writeText(revelado); toast.success('Copiado.') }
                    catch { toast.error('Não foi possível copiar.') }
                  }}
                >
                  <Copy size={14} /> Copiar
                </button>
                <button type="button" className={BTN} onClick={remascarar}>
                  <EyeOff size={14} /> Mascarar agora
                </button>
              </>
            )}
            {podeMexer && !editando && (
              <button type="button" className={BTN} disabled={busy} onClick={() => setEditando(true)}>
                {campo.temValor ? 'Trocar valor' : 'Cadastrar valor'}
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
                  if (!window.confirm('Apagar a senha antiga em texto do cadastro?\n\nA senha continua no cofre, cifrada. Isso não tem volta.')) return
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
                  if (!window.confirm(`Remover o valor de "${campo.label}" de ${clientName}? Fica registrado no histórico.`)) return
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
              <EditarNivelCampo campo={campo} onChanged={onChanged} />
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
                <label className="flex items-start gap-2 text-xs font-semibold text-slate-700">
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

function EditarNivelCampo({ campo, onChanged }: { campo: CampoArea; onChanged: () => void }) {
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
        if (window.confirm(`${e.avisos.join('\n\n')}\n\nContinuar mesmo assim?`)) {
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
        className="rounded-xl border border-[#e3e8f2] bg-white px-2.5 py-2 text-xs font-bold text-slate-600"
        value={nivel} aria-label="Nível de cuidado"
        onChange={(e) => setNivel(e.target.value as NivelCuidado)}
      >
        {NIVEIS_CUIDADO.map((n) => <option key={n.id} value={n.id}>{n.rotulo}</option>)}
      </select>
      <label className={`flex items-center gap-1.5 text-xs font-semibold ${nivel === 'normal' ? 'text-slate-700' : 'text-slate-400'}`}>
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
