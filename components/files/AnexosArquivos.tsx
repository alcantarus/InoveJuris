'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { FileText, Loader2, Trash2, UploadCloud } from 'lucide-react'

export interface Anexo {
  id: string
  name: string
  mime: string
  size: number
  created_at: string
}

interface Props {
  module: 'clientes' | 'documentos' | 'marketing'
  clientId?: number
  titulo?: string
  descricao?: string
}

const LIMITE_BYTES = 2 * 1024 * 1024 * 1024

function formatarTamanho(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const unidades = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), unidades.length - 1)
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${unidades[i]}`
}

/** SHA-256 do arquivo (usado só como identificador de integridade do índice). */
async function sha256DoArquivo(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Anexos de um módulo. O binário vai direto do navegador ao Google Drive; o
 * servidor autoriza, cria a sessão e indexa. Nada de credencial no cliente.
 */
export function AnexosArquivos({ module, clientId, titulo, descricao }: Props) {
  const [arquivos, setArquivos] = useState<Anexo[]>([])
  const [carregando, setCarregando] = useState(true)
  const [enviando, setEnviando] = useState<{ nome: string; pct: number } | null>(null)
  const [erro, setErro] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const qs = new URLSearchParams({ module })
      if (clientId) qs.set('client_id', String(clientId))
      const res = await fetch(`/api/files?${qs.toString()}`, { credentials: 'same-origin' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'Não foi possível listar os anexos.')
      setArquivos((json.files || []) as Anexo[])
      setErro('')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao listar anexos.')
    } finally {
      setCarregando(false)
    }
  }, [module, clientId])

  useEffect(() => { void carregar() }, [carregar])

  const enviar = async (file: File) => {
    if (file.size > LIMITE_BYTES) { toast.error('Arquivo acima de 2 GB.'); return }
    setEnviando({ nome: file.name, pct: 0 })
    try {
      const res = await fetch('/api/files', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upload_session',
          module,
          client_id: clientId,
          name: file.name,
          mime: file.type || 'application/octet-stream',
          size: file.size,
        }),
      })
      const sessao = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(sessao?.error || 'Não foi possível iniciar o envio.')

      // Upload em blocos pelo servidor: evita o CORS do Google e respeita o
      // limite de corpo da Vercel. O Drive recebe os blocos na mesma sessão.
      const TAMANHO_BLOCO = 3 * 1024 * 1024
      let driveFileId = ''
      for (let inicio = 0; inicio < file.size; inicio += TAMANHO_BLOCO) {
        const fim = Math.min(inicio + TAMANHO_BLOCO, file.size)
        const dados = new FormData()
        dados.append('upload_url', String(sessao.upload_url))
        dados.append('module', module)
        dados.append('start', String(inicio))
        dados.append('total', String(file.size))
        dados.append('chunk', file.slice(inicio, fim), file.name)
        const resposta = await fetch('/api/files/chunk', { method: 'POST', credentials: 'same-origin', body: dados })
        const json = await resposta.json().catch(() => ({}))
        if (!resposta.ok) throw new Error(json?.error || 'Falha ao enviar um bloco do arquivo.')
        if (json?.drive_file_id) driveFileId = String(json.drive_file_id)
        setEnviando({ nome: file.name, pct: Math.round((fim / file.size) * 100) })
      }
      if (!driveFileId) throw new Error('O Drive não confirmou o arquivo enviado.')

      const sha256 = await sha256DoArquivo(file)
      const fim = await fetch('/api/files', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'complete',
          module,
          client_id: clientId,
          file_id: sessao.file_id,
          folder_id: sessao.folder_id,
          drive_file_id: driveFileId,
          name: file.name,
          mime: file.type,
          size: file.size,
          sha256,
        }),
      })
      const fimJson = await fim.json().catch(() => ({}))
      if (!fim.ok) throw new Error(fimJson?.error || 'Não foi possível indexar o arquivo.')

      toast.success('Anexo enviado.')
      await carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha ao enviar o anexo.')
    } finally {
      setEnviando(null)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const excluir = async (id: string) => {
    if (!window.confirm('Enviar este anexo para a lixeira?')) return
    try {
      const res = await fetch(`/api/files/${id}`, { method: 'DELETE', credentials: 'same-origin' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'Não foi possível excluir.')
      setArquivos((atual) => atual.filter((a) => a.id !== id))
      toast.success('Anexo enviado para a lixeira.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha ao excluir o anexo.')
    }
  }

  return (
    <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{titulo || 'Anexos'}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{descricao || 'Arquivos guardados no Acervo do escritório (Google Drive), com acesso controlado por organização.'}</p>
        </div>
        <div>
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void enviar(f) }}
          />
          <button
            type="button"
            disabled={Boolean(enviando)}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {enviando ? <Loader2 size={14} className="animate-spin" /> : <UploadCloud size={14} />}
            {enviando ? 'Enviando…' : 'Adicionar documento'}
          </button>
        </div>
      </div>

      {enviando && (
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
            <span className="min-w-0 truncate">{enviando.nome}</span>
            <span className="shrink-0">{enviando.pct}%</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 transition-all" style={{ width: `${enviando.pct}%` }} />
          </div>
        </div>
      )}

      {erro && <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{erro}</p>}

      <div className="mt-4 divide-y divide-[#eef2f9]">
        {carregando ? (
          <div className="flex items-center gap-2 py-6 text-xs text-slate-500"><Loader2 size={14} className="animate-spin" /> Carregando anexos…</div>
        ) : arquivos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#e3e8f2] bg-[#f9fbfe] px-4 py-8 text-center">
            <FileText size={24} className="mx-auto mb-2 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">Nenhum documento anexado</p>
            <p className="text-xs text-slate-500">Use “Adicionar documento” para enviar o primeiro.</p>
          </div>
        ) : (
          arquivos.map((a) => (
            <div key={a.id} className="flex items-center gap-3 py-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eef4fb] text-[#2563eb]"><FileText size={16} /></span>
              <div className="min-w-0 flex-1">
                <a href={`/api/files/${a.id}`} className="block truncate text-[13px] font-semibold text-slate-800 hover:text-blue-700 hover:underline">{a.name}</a>
                <span className="text-[11px] text-slate-500">{formatarTamanho(a.size)} · {new Date(a.created_at).toLocaleDateString('pt-BR')}</span>
              </div>
              <button
                type="button"
                onClick={() => void excluir(a.id)}
                aria-label={`Excluir ${a.name}`}
                title="Enviar para a lixeira"
                className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  )
}
