'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react'

interface DriveStatus {
  configured?: boolean
  connected?: boolean
  folder?: { id: string; name: string | null } | null
  message?: string
  error?: string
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

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#e3e8f2] bg-white p-5 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900">Armazenamento de Arquivos</h2>
            <p className="mt-1 text-sm text-slate-500">Google Drive como cofre principal dos binários; o banco guarda o índice e a integridade.</p>
          </div>
          <button
            type="button"
            onClick={() => void verificar()}
            disabled={carregando}
            className="inline-flex items-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold text-slate-600 transition-colors hover:border-blue-200 hover:text-blue-700 disabled:opacity-50"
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
              <div className="text-xs text-slate-500">Pasta raiz: <b className="text-slate-700">{status?.folder?.name || status?.folder?.id}</b></div>
            </div></>
          ) : (
            <><AlertTriangle size={18} className="mt-0.5 text-amber-600" /><div>
              <div className="text-sm font-bold text-slate-900">{configurado ? 'Configurado, mas sem conexão' : 'Drive não configurado neste ambiente'}</div>
              <div className="text-xs text-slate-500">{status?.message || 'Verifique as credenciais e o compartilhamento da pasta.'}</div>
            </div></>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">Onde cada arquivo fica</h3>
          <div className="mt-3 rounded-xl border border-[#eef3fa] bg-[#f9fbfe] p-3 font-mono text-[11px] leading-relaxed text-slate-600">
            InoveJuris<br />
            └── Acervo<br />
            &nbsp;&nbsp;&nbsp;&nbsp;├── Alcantara Advocacia<br />
            &nbsp;&nbsp;&nbsp;&nbsp;│&nbsp;&nbsp;&nbsp;├── Clientes → Cliente (ID)<br />
            &nbsp;&nbsp;&nbsp;&nbsp;│&nbsp;&nbsp;&nbsp;├── Marketing<br />
            &nbsp;&nbsp;&nbsp;&nbsp;│&nbsp;&nbsp;&nbsp;└── Documentos<br />
            &nbsp;&nbsp;&nbsp;&nbsp;└── InoveJuris Demonstração<br />
            &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;└── (mesma estrutura)
          </div>
          <p className="mt-2 text-[11px] text-slate-500">A Demonstração é uma organização única, irmã das demais. Não há nível de ambiente: a organização já define o ambiente.</p>
        </div>

        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">Como o acesso é decidido</h3>
          <ul className="mt-3 space-y-2 text-xs text-slate-600">
            <li>• O binário fica no Drive; o banco guarda <code className="rounded bg-slate-100 px-1">drive_file_id</code>, cliente, organização e SHA-256.</li>
            <li>• Baixar ou excluir exige sessão válida, organização ativa e permissão do módulo.</li>
            <li>• A pasta do cliente usa <b>nome + ID</b>: homônimos não se misturam.</li>
            <li>• Excluir envia à lixeira do Drive e baixa o índice; nada é apagado de vez.</li>
          </ul>
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
            Escrita no Drive usa OAuth de um usuário real (conta de serviço não tem cota). As variáveis ficam só no servidor.
          </div>
        </div>
      </div>
    </div>
  )
}
