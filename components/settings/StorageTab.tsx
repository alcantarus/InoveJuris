'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight, Folder, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'

interface DriveStatus {
  configured?: boolean
  connected?: boolean
  folder?: { id: string; name: string | null } | null
  organization?: { id: string; name: string; is_demo: boolean } | null
  files_count?: number
  recent_files?: Array<{ id: string; name: string; mime: string; size: number; module: string; created_at: string }>
  quota?: { limit: number | null; usage: number | null } | null
  message?: string
  error?: string
}

function formatarBytes(n?: number | null): string {
  if (!n || !Number.isFinite(n)) return '—'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), u.length - 1)
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${u[i]}`
}

interface NoPasta {
  nome: string
  tom?: 'org' | 'mod'
  contagem?: number
  filhos?: NoPasta[]
}

// Árvore aprovada por Al (2026-12-17): tudo do cliente numa pasta só,
// separado por tipo; Modelos e Marketing não são de cliente nenhum.
const MODULOS_ACERVO: NoPasta[] = [
  {
    nome: 'Clientes',
    tom: 'mod',
    filhos: [{
      nome: 'Cliente (ID)',
      filhos: [
        { nome: 'Anexos' },
        { nome: 'Documentos gerados' },
        { nome: 'Contratos' },
      ],
    }],
  },
  { nome: 'Modelos', tom: 'mod' },
  // Templates/imagens de Marketing (artes dos cards) gravam aqui pelo
  // uploadStorageFile('marketing') -> /api/files, módulo marketing.
  { nome: 'Marketing', tom: 'mod' },
]

const AMBIENTES_ACERVO: NoPasta[] = [
  { nome: 'Produção', filhos: MODULOS_ACERVO },
  { nome: 'Homologação', filhos: MODULOS_ACERVO },
]

const ARVORE: NoPasta[] = [
  {
    nome: 'InoveJuris',
    filhos: [
      {
        nome: 'Acervo',
        filhos: [
          { nome: 'Nome da organização', tom: 'org', filhos: AMBIENTES_ACERVO },
        ],
      },
      { nome: 'Backups' },
    ],
  },
]

function Pasta({ no, nivel }: { no: NoPasta; nivel: number }) {
  const [aberto, setAberto] = useState(nivel === 0)
  const temFilhos = Boolean(no.filhos?.length)
  return (
    <div>
      <button
        type="button"
        onClick={() => temFilhos && setAberto((v) => !v)}
        aria-expanded={temFilhos ? aberto : undefined}
        className="flex min-h-[44px] w-full items-center gap-1.5 rounded-md py-1 pr-1.5 text-left text-[12px] transition-colors hover:bg-[#f2f7fd] md:min-h-0"
        style={{ paddingLeft: 6 + nivel * 17 }}
      >
        <ChevronRight
          size={11}
          className={`shrink-0 text-slate-400 transition-transform ${aberto ? 'rotate-90' : ''} ${temFilhos ? '' : 'opacity-0'}`}
        />
        <Folder size={14} className="shrink-0 fill-amber-100 text-amber-500" />
        <span className={`min-w-0 break-words ${no.tom === 'org' ? 'font-extrabold text-slate-900' : no.tom === 'mod' ? 'font-bold text-[#2b4a73]' : 'text-slate-600'}`}>
          {no.nome}
        </span>
        {no.contagem ? (
          <span className="ml-auto shrink-0 rounded-full bg-slate-100 px-1.5 text-[9px] font-bold text-slate-400">{no.contagem}</span>
        ) : null}
      </button>
      {aberto && temFilhos && <div>{no.filhos!.map((f) => <Pasta key={f.nome} no={f} nivel={nivel + 1} />)}</div>}
    </div>
  )
}

/**
 * Administração do Acervo: saúde da conexão com o Google Drive e o desenho do
 * armazenamento. Nunca mostra credencial; só o estado e a pasta raiz.
 */
export function StorageTab() {
  const [status, setStatus] = useState<DriveStatus | null>(null)
  const [carregando, setCarregando] = useState(true)

  const verificar = useCallback(async () => {
    setCarregando(true)
    try {
      const res = await fetch('/api/files/status', { credentials: 'same-origin', cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      setStatus(res.ok ? (json as DriveStatus) : { configured: false, connected: false, message: json?.error || 'Falha ao verificar.' })
    } catch {
      setStatus({ configured: false, connected: false, message: 'Falha de rede ao verificar o armazenamento.' })
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => { void verificar() }, [verificar])

  const conectado = status?.connected === true
  const configurado = status?.configured === true

  // Só a organização ativa: o Acervo é uma pasta por organização e cada uma
  // cuida da própria casa.
  const arvoreVisivel: NoPasta[] = status?.organization
    ? [{
        nome: 'InoveJuris',
        filhos: [
          {
            nome: 'Acervo',
            filhos: [{
              nome: status.organization.name,
              tom: 'org',
              filhos: AMBIENTES_ACERVO,
            }],
          },
          { nome: 'Backups' },
        ],
      }]
    : ARVORE

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900">Armazenamento de Arquivos</h2>
            <p className="mt-1 text-sm text-slate-500">Google Drive como cofre principal dos binários; o banco guarda o índice e a integridade.</p>
          </div>
          <button
            type="button"
            onClick={() => void verificar()}
            disabled={carregando}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold text-slate-600 transition-colors hover:border-blue-200 hover:text-blue-700 disabled:opacity-50 md:min-h-0 sm:w-auto"
          >
            <RefreshCw size={14} className={carregando ? 'animate-spin' : ''} /> Testar conexão
          </button>
        </div>

        <div className="mt-4 flex items-start gap-3 rounded-xl border border-[#eef2f9] bg-[#f9fbfe] p-4">
          {carregando ? (
            <><Loader2 size={18} className="mt-0.5 animate-spin text-slate-400" /><div className="text-sm text-slate-600">Verificando a conexão…</div></>
          ) : conectado ? (
            <><CheckCircle2 size={18} className="mt-0.5 text-emerald-600" /><div>
              <div className="text-sm font-bold text-slate-900">Drive conectado</div>
              <div className="ij-break text-xs text-slate-500">Pasta raiz: <b className="text-slate-700">{status?.folder?.name || status?.folder?.id}</b></div>
            </div></>
          ) : (
            <><AlertTriangle size={18} className="mt-0.5 text-amber-600" /><div>
              <div className="text-sm font-bold text-slate-900">{configurado ? 'Configurado, mas sem conexão' : 'Drive não configurado neste ambiente'}</div>
              <div className="break-words text-xs text-slate-500">{status?.message || 'Verifique as credenciais e o compartilhamento da pasta.'}</div>
            </div></>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        {[
          { rotulo: 'Conexão', valor: conectado ? 'Drive conectado' : configurado ? 'Sem conexão' : 'Não configurado', nota: 'conta do escritório', tom: conectado ? 'ok' : 'warn' },
          { rotulo: 'Pasta raiz', valor: status?.folder?.name || '—', nota: 'Acervo / InoveJuris', tom: 'info' },
          { rotulo: 'Cota do Drive', valor: formatarBytes(status?.quota?.usage), nota: status?.quota?.limit ? `de ${formatarBytes(status.quota.limit)}` : 'uso do Drive', tom: 'info' },
          { rotulo: 'Arquivos', valor: String(status?.files_count ?? '—'), nota: 'indexados no Acervo', tom: 'ok' },
        ].map((k) => (
          <div key={k.rotulo} className="min-w-0 rounded-2xl border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9.5px] font-black uppercase tracking-[.13em] text-slate-400">{k.rotulo}</span>
              <span className={`h-2 w-2 rounded-full ${k.tom === 'ok' ? 'bg-emerald-500' : k.tom === 'warn' ? 'bg-amber-500' : 'bg-blue-500'}`} />
            </div>
            <div className="mt-2 break-words text-base font-black sm:text-lg tracking-tight text-slate-900">{k.valor}</div>
            <div className="text-[11px] text-slate-500">{k.nota}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-5">
          <h3 className="text-sm font-bold text-slate-900">Onde cada arquivo fica</h3>
          <div className="mt-3 overflow-hidden rounded-xl border border-[#eef3fa] bg-white">
            <div className="flex items-center gap-2 border-b border-[#eef3fa] bg-[#f9fbfe] px-3 py-2 text-[11px] font-semibold text-slate-500">
              <span className="font-bold text-slate-700">InoveJuris</span><span>/ Acervo e Backups</span>
            </div>
            <div className="max-h-[300px] overflow-auto p-1.5">
              {arvoreVisivel.map((no) => <Pasta key={no.nome} no={no} nivel={0} />)}
            </div>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Tudo do cliente fica em Clientes/Cliente (Anexos, Documentos gerados e Contratos). Produção e Homologação nunca dividem pasta; modelos ficam em Modelos, artes em Marketing e backup fora do Acervo, em Backups.</p>
        </div>

        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Teste de conexão e permissões</h3>
              <p className="text-[11px] text-slate-500">Valida conta, leitura, escrita e cota do Drive.</p>
            </div>
            <span className={`rounded-full border px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wide ${conectado ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
              {conectado ? 'online' : 'offline'}
            </span>
          </div>
          <div className="mt-3 rounded-xl border-2 border-dashed border-[#cfdcee] bg-gradient-to-b from-[#fbfdff] to-[#f5faff] p-3.5 sm:p-5 text-center">
            <div className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-xl bg-[#eef4fb] text-[#2563eb]"><ShieldCheck size={18} /></div>
            <div className="text-[13px] font-bold text-slate-800">Verificar acesso ao Drive</div>
            <p className="mt-0.5 text-[11px] text-slate-500">Autentica, lê a pasta raiz e confere as permissões</p>
            <button type="button" onClick={() => void verificar()} className="mt-3 inline-flex min-h-[44px] items-center rounded-lg bg-white px-4 py-1.5 text-[11px] font-bold text-slate-600 shadow-sm ring-1 ring-[#e3e8f2] transition-colors hover:text-blue-700 md:min-h-0">
              Testar agora
            </button>
          </div>
          {[
            { k: 'Conta conectada', v: 'conta do escritório · OAuth de usuário', ok: conectado, selo: conectado ? 'ok' : 'pendente' },
            { k: 'Leitura', v: 'lista pastas e arquivos', ok: conectado, selo: conectado ? 'ok' : 'pendente' },
            { k: 'Escrita', v: 'cria e apaga o arquivo de teste', ok: conectado, selo: conectado ? 'ok' : 'pendente' },
            { k: 'Cota disponível', v: 'Drive do escritório', ok: true, selo: 'livre' },
          ].map((x) => (
            <div key={x.k} className="mt-2 flex items-center gap-3 rounded-xl border border-[#eef2f9] px-3 py-2.5">
              <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[11px] font-black ${x.ok ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>
                {x.ok ? '✓' : '!'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-bold text-slate-800">{x.k}</div>
                <div className="truncate text-[10.5px] text-slate-500">{x.v}</div>
              </div>
              <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-wide ${x.selo === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : x.selo === 'livre' ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
                {x.selo}
              </span>
            </div>
          ))}
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
            O teste grava em uma pasta de diagnóstico isolada e remove o arquivo ao final. Nada do escritório é tocado.
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Arquivos recentes</h3>
            <p className="text-[11px] text-slate-500">Tudo no Acervo desta organização, com integridade conferida.</p>
          </div>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-blue-700">últimos 5</span>
        </div>
        <div className="mt-3 divide-y divide-[#f1f5fa] sm:hidden">
          {(status?.recent_files || []).map((f) => (
            <div key={f.id} className="space-y-1 py-2.5">
              <p className="break-all text-xs font-semibold text-slate-800">{f.name}</p>
              <p className="text-[11px] text-slate-500">
                <span className="capitalize">{f.module}</span> · {formatarBytes(f.size)} · {new Date(f.created_at).toLocaleDateString('pt-BR')}
              </p>
            </div>
          ))}
        </div>
        <div className="ij-table-wrap syn-scroll mt-3 hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[560px] text-[11.5px]">
            <thead className="text-[9px] uppercase tracking-[.12em] text-slate-400">
              <tr>
                <th className="border-b border-[#e3e8f2] p-2 text-left">Arquivo</th>
                <th className="border-b border-[#e3e8f2] p-2 text-left">Módulo</th>
                <th className="border-b border-[#e3e8f2] p-2 text-left">Tamanho</th>
                <th className="border-b border-[#e3e8f2] p-2 text-left">Data</th>
              </tr>
            </thead>
            <tbody>
              {(status?.recent_files || []).map((f) => (
                <tr key={f.id}>
                  <td className="border-b border-[#f1f5fa] p-2 font-semibold text-slate-800">{f.name}</td>
                  <td className="border-b border-[#f1f5fa] p-2 capitalize text-slate-600">{f.module}</td>
                  <td className="border-b border-[#f1f5fa] p-2 font-mono text-[10.5px] text-slate-500">{formatarBytes(f.size)}</td>
                  <td className="border-b border-[#f1f5fa] p-2 text-slate-500">{new Date(f.created_at).toLocaleDateString('pt-BR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!(status?.recent_files || []).length && (
            <p className="py-4 sm:py-6 text-center text-xs text-slate-500">Nenhum arquivo indexado ainda.</p>
          )}
        </div>
      </div>
    </div>
  )
}
