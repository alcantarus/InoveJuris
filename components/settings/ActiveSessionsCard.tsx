'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Loader2, Monitor, RefreshCw, Smartphone, X } from 'lucide-react'
import { toast } from 'sonner'
import { Card } from '../ui/Card'
import { BTN_DANGER_SOFT, BTN_OUTLINE } from '@/lib/button-styles'

type Session = {
  id: string
  ip_address: string | null
  user_agent: string | null
  login_at: string
  last_seen_at: string | null
  environment: 'production' | 'test'
  organization_id: string | null
  organization_name: string | null
  is_current: boolean
}

function describeAgent(ua?: string | null) {
  const s = ua || ''
  const browser = /Edg\//.test(s)
    ? 'Edge'
    : /OPR\//.test(s)
      ? 'Opera'
      : /Chrome\//.test(s)
        ? 'Chrome'
        : /Firefox\//.test(s)
          ? 'Firefox'
          : /Safari\//.test(s)
            ? 'Safari'
            : 'Navegador'
  const os = /Windows/.test(s)
    ? 'Windows'
    : /iPhone|iPad/.test(s)
      ? 'iOS'
      : /Android/.test(s)
        ? 'Android'
        : /Mac OS X/.test(s)
          ? 'macOS'
          : /Linux/.test(s)
            ? 'Linux'
            : 'Dispositivo'
  const mobile = /iPhone|iPad|Android|Mobile/i.test(s)
  return { label: `${browser} · ${os}`, mobile }
}

function relative(iso?: string | null) {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(diff)) return ''
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return h === 1 ? 'há 1 h' : `há ${h} h`
  const d = Math.floor(h / 24)
  return d === 1 ? 'ontem' : `há ${d} dias`
}

async function sessionsApi(body: Record<string, unknown>) {
  const response = await fetch('/api/auth/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data?.error || 'Falha na operação de sessões.')
  return data
}

/**
 * Sessões ativas reais (user_sessions) com encerramento individual ou de todas
 * as outras. Substitui o card decorativo anterior.
 */
export function ActiveSessionsCard() {
  const [sessions, setSessions] = useState<Session[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await sessionsApi({ action: 'list' })
      setSessions(Array.isArray(data.sessions) ? (data.sessions as Session[]) : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar as sessões.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const terminate = async (id: string) => {
    setBusy(id)
    try {
      await sessionsApi({ action: 'terminate', session_id: id })
      toast.success('Sessão encerrada.')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao encerrar a sessão.')
    } finally {
      setBusy(null)
    }
  }

  const terminateOthers = async () => {
    if (!window.confirm('Encerrar todas as outras sessões? Os outros dispositivos precisarão entrar novamente.')) return
    setBusy('others')
    try {
      const data = await sessionsApi({ action: 'terminate_others' })
      toast.success(
        Number(data.count) > 0
          ? `${data.count} sessão(ões) encerrada(s).`
          : 'Não havia outras sessões ativas.'
      )
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao encerrar as sessões.')
    } finally {
      setBusy(null)
    }
  }

  const others = sessions.filter((session) => !session.is_current).length

  return (
    <Card
      title="Sessões Ativas"
      description="Dispositivos conectados à sua conta agora. Encerre o que não reconhecer."
    >
      {loading ? (
        <div className="flex items-center gap-2 py-4 sm:py-6 text-sm text-slate-500">
          <Loader2 size={15} className="animate-spin" /> Carregando sessões…
        </div>
      ) : error ? (
        <div className="flex flex-col items-start gap-3 py-4">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-rose-600">
            <AlertTriangle size={15} /> {error}
          </p>
          <button type="button" onClick={() => void load()} className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}>
            <RefreshCw size={14} /> Tentar novamente
          </button>
        </div>
      ) : sessions.length === 0 ? (
        <p className="py-4 text-sm text-slate-500">Nenhuma sessão ativa encontrada.</p>
      ) : (
        <div className="space-y-3">
          {sessions.map((session) => {
            const agent = describeAgent(session.user_agent)
            const Icon = agent.mobile ? Smartphone : Monitor
            return (
              <div
                key={session.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                  session.is_current ? 'border-blue-200 bg-blue-50/60' : 'border-slate-200'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${session.is_current ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                    <Icon size={17} />
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                      {agent.label}
                      {session.is_current && (
                        <span className="inline-flex items-center rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-extrabold text-blue-800">
                          ● Esta sessão
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {session.ip_address ? `IP ${session.ip_address}` : 'IP não informado'}
                      {session.organization_name ? ` · ${session.organization_name}` : ''}
                      {` · última atividade ${relative(session.last_seen_at) || relative(session.login_at)}`}
                    </p>
                  </div>
                </div>
                {!session.is_current && (
                  <button
                    type="button"
                    onClick={() => void terminate(session.id)}
                    disabled={busy !== null}
                    className={BTN_DANGER_SOFT + ' disabled:cursor-not-allowed disabled:opacity-40 min-h-[44px] md:min-h-0'}
                  >
                    {busy === session.id ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
                    Encerrar
                  </button>
                )}
              </div>
            )
          })}

          <div className="pt-1">
            <button
              type="button"
              onClick={() => void terminateOthers()}
              disabled={busy !== null || others === 0}
              className={BTN_DANGER_SOFT + ' disabled:cursor-not-allowed disabled:opacity-40 min-h-[44px] md:min-h-0'}
            >
              {busy === 'others' ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
              Encerrar todas as outras sessões
            </button>
          </div>
        </div>
      )}
    </Card>
  )
}
