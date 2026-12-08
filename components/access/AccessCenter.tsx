'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Fingerprint,
  Globe,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  Monitor,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  User,
  Users,
  Wifi,
  XCircle,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { toast } from 'sonner'

import { getAppEnv } from '@/lib/env'
import {
  AccessAttempt,
  AccessCenterData,
  AccessDevice,
  AccessEvent,
  AccessSession,
  attemptsToCsv,
  envBadgeClass,
  envLabel,
  eventMeta,
  eventTypes,
  eventsToCsv,
  formatDateTimeBR,
  fromLegacySecurityData,
  initials,
  relativeTimeBR,
  sessionsToCsv,
  severityClass,
} from '@/lib/access-center'

type Tab = 'events' | 'sessions' | 'attempts' | 'devices' | 'integrity'
type EnvFilter = 'all' | 'production' | 'test'
type RangeFilter = 'today' | '7' | '30' | 'all'
type IntegrityResult = { ok: boolean; checked: number; broken_at: number | null; algorithm: string } | null

const PAGE_SIZE = 50

const TONE: Record<string, string> = {
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  rose: 'border-rose-200 bg-rose-50 text-rose-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-700',
  slate: 'border-slate-200 bg-slate-50 text-slate-600',
}

const EVENT_ICON: Record<string, React.ComponentType<{ size?: number | string; className?: string }>> = {
  login: LogIn,
  logout: LogOut,
  session_access: Activity,
  login_failed: XCircle,
  session_deleted: ShieldAlert,
  environment_switch: ArrowLeftRight,
  organization_switch: Building2,
  device_trusted: Smartphone,
  device_revoked: ShieldAlert,
  impersonation: Fingerprint,
  module_installed: ShieldCheck,
  retention_purged: Trash2,
}

function EventIcon({ type, size = 16 }: { type: string; size?: number }) {
  const Icon = EVENT_ICON[type] || Activity
  return <Icon size={size} />
}

function rangeToFrom(range: RangeFilter): string | undefined {
  if (range === 'all') return undefined
  const days = range === 'today' ? 0 : range === '7' ? 6 : 29
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - days)
  return start.toISOString()
}

async function sessionAction(action: string, payload: Record<string, unknown> = {}) {
  const response = await fetch('/api/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...payload }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data?.success === false) throw new Error(data?.error || 'Falha na operação.')
  return data
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function Avatar({ name }: { name?: string | null }) {
  return (
    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-slate-900 to-slate-600 text-[11px] font-black text-white">
      {initials(name)}
    </div>
  )
}

function EnvBadge({ env }: { env?: string | null }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${envBadgeClass(env)}`}>
      {envLabel(env)}
    </span>
  )
}

function Kpi({
  icon: Icon,
  label,
  value,
  hint,
  tone = 'slate',
}: {
  icon: React.ComponentType<{ size?: number | string; className?: string }>
  label: string
  value: string | number
  hint?: string
  tone?: 'slate' | 'blue' | 'emerald' | 'amber' | 'rose' | 'violet'
}) {
  const toneClass = {
    slate: 'bg-slate-100 text-slate-600',
    blue: 'bg-blue-50 text-blue-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    rose: 'bg-rose-50 text-rose-600',
    violet: 'bg-violet-50 text-violet-600',
  }[tone]

  return (
    <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">{label}</div>
          <div className="mt-1 text-2xl font-black tracking-tight text-slate-900">{value}</div>
          {hint && <div className="mt-0.5 truncate text-[11px] text-slate-400">{hint}</div>}
        </div>
        <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${toneClass}`}>
          <Icon size={18} />
        </div>
      </div>
    </div>
  )
}

function EmptyState({ icon: Icon, title, text }: { icon: React.ComponentType<{ size?: number | string; className?: string }>; title: string; text: string }) {
  return (
    <div className="p-12 text-center">
      <Icon className="mx-auto mb-3 text-slate-300" size={34} />
      <p className="font-semibold text-slate-700">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{text}</p>
    </div>
  )
}

export function AccessCenter() {
  const currentEnv = getAppEnv()
  const [environment, setEnvironment] = useState<EnvFilter>('all')
  const [range, setRange] = useState<RangeFilter>('7')
  const [eventType, setEventType] = useState('all')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [page, setPage] = useState(0)
  const [tab, setTab] = useState<Tab>('events')
  const [data, setData] = useState<AccessCenterData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [legacy, setLegacy] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [expandedEvent, setExpandedEvent] = useState<number | null>(null)
  const [integrity, setIntegrity] = useState<IntegrityResult>(null)
  const [verifying, setVerifying] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 400)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    setPage(0)
  }, [environment, range, eventType, debouncedSearch])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'access_center',
          environment: environment === 'all' ? undefined : environment,
          from: rangeToFrom(range),
          eventType: eventType === 'all' ? undefined : eventType,
          search: debouncedSearch || undefined,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || !payload?.success) throw new Error(payload?.error || 'Falha ao carregar.')

      setData(payload.data as AccessCenterData)
      setLegacy(false)
    } catch {
      // Compatibilidade: a base ainda não recebeu a migração v2.
      try {
        const response = await fetch('/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'security_data' }),
        })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok || !payload?.success) throw new Error(payload?.error || 'Falha ao carregar.')
        setData(fromLegacySecurityData(payload.data, currentEnv))
        setLegacy(true)
      } catch (fallbackError) {
        setError(fallbackError instanceof Error ? fallbackError.message : 'Não foi possível carregar os acessos.')
      }
    } finally {
      setLoading(false)
    }
  }, [environment, range, eventType, debouncedSearch, page, currentEnv])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!autoRefresh) return
    const timer = setInterval(load, 30000)
    return () => clearInterval(timer)
  }, [autoRefresh, load])

  const verifyChain = async () => {
    setVerifying(true)
    setIntegrity(null)
    try {
      const result = await sessionAction('verify_access_chain', { limit: 20000 })
      setIntegrity(result.data as IntegrityResult)
      if (result.data?.ok) toast.success('Cadeia de integridade verificada.')
      else toast.error('A cadeia de integridade apresenta divergência.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao verificar a integridade.')
    } finally {
      setVerifying(false)
    }
  }

  const terminateSession = async (session: AccessSession) => {
    if (!window.confirm(`Encerrar a sessão de ${session.user_name || session.user_email || 'usuário'}? Ele será desconectado.`)) return
    setBusyId(session.id)
    try {
      await sessionAction('admin_terminate_session', { targetSessionId: session.id })
      toast.success('Sessão encerrada.')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao encerrar sessão.')
    } finally {
      setBusyId(null)
    }
  }

  const trustDevice = async (session: AccessSession) => {
    if (!window.confirm(`Marcar este dispositivo como confiável para ${session.user_name || session.user_email || 'usuário'}?`)) return
    setBusyId(session.id)
    try {
      await sessionAction('admin_trust_device', { targetUserId: session.user_id, userAgent: session.user_agent })
      toast.success('Dispositivo marcado como confiável.')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao marcar dispositivo.')
    } finally {
      setBusyId(null)
    }
  }

  const revokeDevice = async (device: AccessDevice) => {
    if (!window.confirm(`Revogar o dispositivo confiável de ${device.user_name || 'usuário'}?`)) return
    setBusyId(device.id)
    try {
      await sessionAction('admin_revoke_device', { deviceId: device.id })
      toast.success('Dispositivo revogado.')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao revogar dispositivo.')
    } finally {
      setBusyId(null)
    }
  }

  const activeSessions = useMemo(() => (data?.sessions || []).filter(s => s.is_active).length, [data])
  const risk = (data?.totals?.critical || 0) > 0 || (data?.totals?.failed || 0) >= 5

  const exportCurrent = () => {
    if (!data) return
    const stamp = new Date().toISOString().slice(0, 10)
    if (tab === 'sessions') downloadCsv(`acessos-sessoes-${stamp}.csv`, sessionsToCsv(data.sessions))
    else if (tab === 'attempts') downloadCsv(`acessos-falhas-${stamp}.csv`, attemptsToCsv(data.attempts))
    else downloadCsv(`acessos-eventos-${stamp}.csv`, eventsToCsv(data.events))
    toast.success('CSV exportado.')
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.events_total / Math.max(data.events_limit, 1))) : 1

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-black tracking-tight text-slate-900">Central de Acessos</h2>
              <span className="syn-pill bg-blue-50 text-blue-600">v2</span>
              {legacy && <span className="syn-pill bg-amber-50 text-amber-700">modo compatibilidade</span>}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Quem entrou, quando, de onde e em qual ambiente — trilha imutável encadeada por hash.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full border border-[#e3e8f2] bg-[#f8fafc] p-1">
              {([['all', 'Todos'], ['production', 'Produção'], ['test', 'Homologação']] as [EnvFilter, string][]).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setEnvironment(value)}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold transition-all ${
                    environment === value ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoRefresh(v => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                autoRefresh ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-white text-slate-500'
              }`}
              title="Atualiza automaticamente a cada 30s"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${autoRefresh ? 'animate-pulse bg-emerald-500' : 'bg-slate-400'}`} />
              Auto
            </button>

            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Atualizar
            </button>

            <button
              type="button"
              onClick={exportCurrent}
              disabled={!data}
              className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Download size={13} /> CSV
            </button>
          </div>
        </div>

        {legacy && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <span>
              A migração <code className="font-mono">20261208130000_access_center_v2.sql</code> ainda não foi aplicada nesta base.
              Exibindo o modo antigo (somente o ambiente atual, sem trilha encadeada). Aplique a migração para liberar a visão multiambiente e a verificação de integridade.
            </span>
          </div>
        )}

        {risk && !legacy && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            <ShieldAlert size={15} className="mt-0.5 shrink-0" />
            <span>
              Sinais de atenção no período: {data?.totals.critical || 0} evento(s) crítico(s) e {data?.totals.failed || 0} falha(s) de login.
              Confira a linha do tempo antes de liberar qualquer acesso.
            </span>
          </div>
        )}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi icon={Activity} label="Eventos" value={data?.totals.events ?? '—'} hint={`${data?.totals.today ?? 0} hoje`} tone="blue" />
        <Kpi icon={Wifi} label="Sessões ativas" value={activeSessions} hint={`${data?.sessions.length ?? 0} sessões listadas`} tone="emerald" />
        <Kpi icon={Users} label="Usuários únicos" value={data?.totals.unique_users ?? '—'} hint="no período" tone="violet" />
        <Kpi icon={XCircle} label="Falhas de login" value={data?.totals.failed ?? '—'} hint="tentativas recusadas" tone="amber" />
        <Kpi icon={ShieldAlert} label="Críticos" value={data?.totals.critical ?? '—'} hint="impersonação / alertas" tone="rose" />
        <Kpi icon={Globe} label="IPs distintos" value={data?.totals.unique_ips ?? '—'} hint="origens no período" tone="slate" />
      </div>

      {/* Série temporal */}
      {!legacy && (data?.by_day?.length || 0) > 0 && (
        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-800">Últimos 14 dias</h3>
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">logins · acessos · falhas</span>
          </div>
          <div className="h-40">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.by_day || []} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradLogins" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradAccess" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2f9" />
                <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#94a3b8' }} tickFormatter={(v: string) => String(v).slice(5)} />
                <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: '1px solid #e3e8f2', fontSize: 12 }}
                  labelFormatter={v => `Dia ${String(v)}`}
                />
                <Area type="monotone" dataKey="logins" name="Logins" stroke="#2563eb" fill="url(#gradLogins)" strokeWidth={2} />
                <Area type="monotone" dataKey="accesses" name="Acessos" stroke="#10b981" fill="url(#gradAccess)" strokeWidth={2} />
                <Area type="monotone" dataKey="failed" name="Falhas" stroke="#f59e0b" fill="transparent" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Abas */}
      <div className="flex flex-wrap items-center gap-1 rounded-full border border-[#e3e8f2] bg-white p-1 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
        {([
          ['events', 'Linha do tempo', Activity],
          ['sessions', 'Sessões', Monitor],
          ['attempts', 'Falhas', XCircle],
          ['devices', 'Dispositivos', Smartphone],
          ['integrity', 'Integridade', ShieldCheck],
        ] as [Tab, string, React.ComponentType<{ size?: number | string }>][]).map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-bold transition-all ${
              tab === value ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]' : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {/* Filtros */}
      {tab !== 'integrity' && (
        <div className="flex flex-col gap-2 rounded-2xl border border-[#e3e8f2] bg-white p-3 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar por usuário, e-mail, IP, localização ou evento..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="inline-flex rounded-full border border-slate-200 bg-[#f8fafc] p-0.5">
              {([['today', 'Hoje'], ['7', '7d'], ['30', '30d'], ['all', 'Tudo']] as [RangeFilter, string][]).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setRange(value)}
                  className={`rounded-full px-2.5 py-1.5 text-[11px] font-bold ${range === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'events' && (
              <select
                value={eventType}
                onChange={e => setEventType(e.target.value)}
                className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600 outline-none hover:border-blue-200"
              >
                <option value="all">Todos os eventos</option>
                {eventTypes().map(type => (
                  <option key={type} value={type}>{eventMeta(type).label}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      {/* Conteúdo */}
      <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 p-16 text-sm text-slate-500">
            <Loader2 size={18} className="animate-spin" /> Carregando acessos…
          </div>
        ) : error ? (
          <EmptyState icon={AlertTriangle} title="Não foi possível carregar" text={error} />
        ) : !data ? (
          <EmptyState icon={Shield} title="Sem dados" text="Nenhum acesso retornado para os filtros atuais." />
        ) : tab === 'events' ? (
          <EventsTab
            events={data.events}
            total={data.events_total}
            page={page}
            totalPages={totalPages}
            expanded={expandedEvent}
            onToggle={id => setExpandedEvent(expandedEvent === id ? null : id)}
            onPrev={() => setPage(p => Math.max(0, p - 1))}
            onNext={() => setPage(p => Math.min(totalPages - 1, p + 1))}
          />
        ) : tab === 'sessions' ? (
          <SessionsTab sessions={data.sessions} busyId={busyId} legacy={legacy} onTerminate={terminateSession} onTrust={trustDevice} />
        ) : tab === 'attempts' ? (
          <AttemptsTab attempts={data.attempts} />
        ) : tab === 'devices' ? (
          <DevicesTab devices={data.devices} busyId={busyId} legacy={legacy} onRevoke={revokeDevice} />
        ) : (
          <IntegrityTab
            data={data}
            legacy={legacy}
            integrity={integrity}
            verifying={verifying}
            onVerify={verifyChain}
          />
        )}
      </div>

      <p className="px-1 text-[11px] text-slate-400">
        Fonte: <code className="font-mono">access_events</code> (append-only, hash sha256) · leitura protegida por <code className="font-mono">audit.read</code> · escopo por empresa
        {data?.scope?.all_organizations ? ' (visão global de superadmin)' : ''}.
      </p>
    </div>
  )
}

function EventsTab({
  events,
  total,
  page,
  totalPages,
  expanded,
  onToggle,
  onPrev,
  onNext,
}: {
  events: AccessEvent[]
  total: number
  page: number
  totalPages: number
  expanded: number | null
  onToggle: (id: number) => void
  onPrev: () => void
  onNext: () => void
}) {
  if (!events.length) {
    return <EmptyState icon={Activity} title="Nenhum evento" text="Nada registrado para os filtros selecionados. Tente ampliar o período ou trocar o ambiente." />
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eef2f9] px-4 py-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-bold text-slate-800">Linha do tempo</h3>
          <span className="syn-pill bg-blue-50 text-blue-600">{total}</span>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <button type="button" onClick={onPrev} disabled={page === 0} className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40">
            <ChevronLeft size={14} />
          </button>
          <span className="font-semibold">{page + 1} / {totalPages}</span>
          <button type="button" onClick={onNext} disabled={page >= totalPages - 1} className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40">
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      <div className="divide-y divide-[#eef2f9]">
        {events.map(event => {
          const meta = eventMeta(event.event_type)
          const isOpen = expanded === event.id
          return (
            <div key={event.id} className="group">
              <button type="button" onClick={() => onToggle(event.id)} className="flex w-full items-start gap-3 p-4 text-left transition-colors hover:bg-[#f6faff]">
                <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border ${TONE[meta.tone]}`}>
                  <EventIcon type={event.event_type} />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-slate-900">{meta.label}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${severityClass(event.severity)}`}>
                      {event.severity}
                    </span>
                    <EnvBadge env={event.environment} />
                    {event.organization_name && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        <Building2 size={10} /> {event.organization_name}
                      </span>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <User size={11} /> {event.user_name || event.user_email || 'Sistema'}
                    </span>
                    {event.ip_address && <span className="inline-flex items-center gap-1"><Wifi size={11} /> {event.ip_address}</span>}
                    {event.location && <span className="inline-flex items-center gap-1"><MapPin size={11} /> {event.location}</span>}
                    <span className="inline-flex items-center gap-1"><Clock size={11} /> {relativeTimeBR(event.occurred_at)}</span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                  <span className="text-[11px] font-semibold text-slate-500">{formatDateTimeBR(event.occurred_at)}</span>
                  {isOpen ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
                </div>
              </button>

              {isOpen && (
                <div className="animate-in slide-in-from-top-2 border-t border-[#f1f5fb] bg-[#fbfdff] px-4 pb-4 pt-3 duration-200">
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    <Detail label="Evento" value={`${meta.label} (${event.event_type})`} />
                    <Detail label="Usuário" value={event.user_email || event.user_name || '—'} />
                    <Detail label="Ambiente" value={envLabel(event.environment)} />
                    <Detail label="IP" value={event.ip_address || '—'} />
                    <Detail label="Localização" value={event.location || 'Não informada'} />
                    <Detail label="Navegador / dispositivo" value={event.user_agent || '—'} />
                    <Detail label="Sessão" value={event.session_id || '—'} mono />
                    <Detail label="Motivo" value={event.reason || '—'} />
                    <Detail label="Hash do evento" value={event.event_hash || '—'} mono />
                  </div>

                  {Object.keys(event.metadata || {}).length > 0 && (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-[11px] font-bold uppercase tracking-wide text-slate-400">Metadados</summary>
                      <pre className="mt-2 max-h-56 overflow-auto rounded-xl border border-slate-200 bg-white p-3 text-[11px] leading-relaxed text-slate-600">
                        {JSON.stringify(event.metadata, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`mt-0.5 break-words text-xs text-slate-700 ${mono ? 'font-mono' : ''}`}>{value}</div>
    </div>
  )
}

function SessionsTab({
  sessions,
  busyId,
  legacy,
  onTerminate,
  onTrust,
}: {
  sessions: AccessSession[]
  busyId: string | null
  legacy: boolean
  onTerminate: (session: AccessSession) => void
  onTrust: (session: AccessSession) => void
}) {
  if (!sessions.length) {
    return <EmptyState icon={Monitor} title="Nenhuma sessão" text="Não há sessões registradas para os filtros atuais." />
  }

  return (
    <div className="divide-y divide-[#eef2f9]">
      {sessions.map(session => (
        <div key={session.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <Avatar name={session.user_name || session.user_email} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-bold text-slate-900">{session.user_name || 'Desconhecido'}</span>
                <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                  session.is_active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : session.logout_at ? 'border-slate-200 bg-slate-50 text-slate-500' : 'border-amber-200 bg-amber-50 text-amber-700'
                }`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${session.is_active ? 'animate-pulse bg-emerald-500' : session.logout_at ? 'bg-slate-400' : 'bg-amber-500'}`} />
                  {session.is_active ? 'Ativa' : session.logout_at ? 'Encerrada' : 'Expirada'}
                </span>
                <EnvBadge env={session.environment} />
              </div>
              <div className="mt-0.5 truncate text-xs text-slate-500">{session.user_email || '—'}{session.organization_name ? ` · ${session.organization_name}` : ''}</div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1"><LogIn size={10} /> {formatDateTimeBR(session.login_at)}</span>
                <span className="inline-flex items-center gap-1"><Activity size={10} /> último acesso {formatDateTimeBR(session.last_seen_at)}</span>
                {session.ip_address && <span className="inline-flex items-center gap-1"><Wifi size={10} /> {session.ip_address}</span>}
                {session.user_agent && <span className="inline-flex items-center gap-1"><Monitor size={10} /> {session.user_agent}</span>}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 self-end sm:self-auto">
            {!legacy && session.user_agent && (
              <button
                type="button"
                onClick={() => onTrust(session)}
                disabled={busyId === session.id}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                <ShieldCheck size={12} /> Confiar
              </button>
            )}
            {session.is_active && (
              <button
                type="button"
                onClick={() => onTerminate(session)}
                disabled={busyId === session.id}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                {busyId === session.id ? <Loader2 size={12} className="animate-spin" /> : <XCircle size={12} />} Encerrar
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

function AttemptsTab({ attempts }: { attempts: AccessAttempt[] }) {
  if (!attempts.length) {
    return <EmptyState icon={CheckCircle2} title="Nenhuma falha" text="Nenhuma tentativa de login recusada no período. Bom sinal." />
  }

  return (
    <div className="divide-y divide-[#eef2f9]">
      {attempts.map(attempt => (
        <div key={`${attempt.id}-${attempt.attempted_at}`} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
              <XCircle size={16} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-bold text-slate-900">{attempt.email || 'E-mail desconhecido'}</span>
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-700">{attempt.reason}</span>
                <EnvBadge env={attempt.environment} />
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                {attempt.ip_address && <span className="inline-flex items-center gap-1"><Wifi size={10} /> {attempt.ip_address}</span>}
                {attempt.user_agent && <span className="inline-flex items-center gap-1"><Monitor size={10} /> {attempt.user_agent}</span>}
              </div>
            </div>
          </div>
          <span className="shrink-0 text-[11px] font-semibold text-slate-500">{formatDateTimeBR(attempt.attempted_at)}</span>
        </div>
      ))}
    </div>
  )
}

function DevicesTab({
  devices,
  busyId,
  legacy,
  onRevoke,
}: {
  devices: AccessDevice[]
  busyId: string | null
  legacy: boolean
  onRevoke: (device: AccessDevice) => void
}) {
  if (!devices.length) {
    return <EmptyState icon={Smartphone} title="Nenhum dispositivo confiável" text="Dispositivos marcados como confiáveis aparecem aqui." />
  }

  return (
    <div className="divide-y divide-[#eef2f9]">
      {devices.map(device => (
        <div key={device.id} className="flex items-center justify-between gap-3 p-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600">
              <Smartphone size={16} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-bold text-slate-900">{device.user_name || 'Usuário'}</span>
                <EnvBadge env={device.environment} />
              </div>
              <div className="truncate text-[11px] text-slate-500">{device.user_agent || device.device_name || 'Dispositivo'}</div>
              <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-slate-400">
                {device.ip_address && <span className="inline-flex items-center gap-1"><Wifi size={10} /> {device.ip_address}</span>}
                {device.location && <span className="inline-flex items-center gap-1"><MapPin size={10} /> {device.location}</span>}
                <span className="inline-flex items-center gap-1"><Clock size={10} /> usado {relativeTimeBR(device.last_used_at)}</span>
              </div>
            </div>
          </div>

          {!legacy && (
            <button
              type="button"
              onClick={() => onRevoke(device)}
              disabled={busyId === device.id}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
            >
              {busyId === device.id ? <Loader2 size={12} className="animate-spin" /> : <XCircle size={12} />} Revogar
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

function IntegrityTab({
  data,
  legacy,
  integrity,
  verifying,
  onVerify,
}: {
  data: AccessCenterData
  legacy: boolean
  integrity: IntegrityResult
  verifying: boolean
  onVerify: () => void
}) {
  return (
    <div className="space-y-4 p-4">
      <div className="rounded-2xl border border-[#e3e8f2] bg-gradient-to-br from-slate-900 to-slate-700 p-5 text-white">
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.14em] text-white/60">
          <Fingerprint size={14} /> Cadeia de integridade
        </div>
        <h3 className="mt-1 text-lg font-black">Cada evento aponta para o hash do anterior.</h3>
        <p className="mt-1 max-w-2xl text-sm text-white/70">
          Se alguém alterar, inserir ou apagar um evento no meio da trilha, o encadeamento quebra e a verificação aponta o registro exato.
          É o mesmo princípio de um livro-razão à prova de adulteração.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2 font-mono text-[10px] text-white/70">
          <span className="rounded-lg bg-white/10 px-2 py-1">evento #1</span>
          <ArrowLeftRight size={11} />
          <span className="rounded-lg bg-white/10 px-2 py-1">hash #1</span>
          <ArrowLeftRight size={11} />
          <span className="rounded-lg bg-white/10 px-2 py-1">evento #2</span>
          <ArrowLeftRight size={11} />
          <span className="rounded-lg bg-white/10 px-2 py-1">hash #2</span>
          <ArrowLeftRight size={11} />
          <span className="rounded-lg bg-emerald-400/20 px-2 py-1 text-emerald-200">…</span>
        </div>

        <button
          type="button"
          onClick={onVerify}
          disabled={legacy || verifying}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-black text-slate-900 hover:bg-white/90 disabled:opacity-50"
        >
          {verifying ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
          {verifying ? 'Verificando…' : 'Verificar integridade agora'}
        </button>
        {legacy && <div className="mt-2 text-[11px] text-amber-200">Disponível após aplicar a migração v2 nesta base.</div>}
      </div>

      {integrity && (
        <div className={`rounded-2xl border p-4 ${integrity.ok ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'}`}>
          <div className={`flex items-center gap-2 text-sm font-black ${integrity.ok ? 'text-emerald-800' : 'text-rose-800'}`}>
            {integrity.ok ? <ShieldCheck size={18} /> : <ShieldAlert size={18} />}
            {integrity.ok ? 'Cadeia íntegra' : `Divergência no evento #${integrity.broken_at}`}
          </div>
          <div className={`mt-1 text-xs ${integrity.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
            {integrity.checked} evento(s) verificado(s) · algoritmo {integrity.algorithm}
            {!integrity.ok ? ' · investigue alteração manual na tabela access_events.' : '.'}
          </div>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
          <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Eventos no banco</div>
          <div className="mt-1 text-2xl font-black text-slate-900">{data.events_total}</div>
          <div className="text-[11px] text-slate-400">no período filtrado</div>
        </div>
        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
          <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Ambientes cobertos</div>
          <div className="mt-1 text-2xl font-black text-slate-900">{data.by_environment.length || (data.scope.environment ? 1 : 2)}</div>
          <div className="text-[11px] text-slate-400">{data.scope.all_environments ? 'produção + homologação' : envLabel(data.scope.environment)}</div>
        </div>
        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
          <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Retenção</div>
          <div className="mt-1 text-2xl font-black text-slate-900">365d</div>
          <div className="text-[11px] text-slate-400">padrão LGPD · mínimo 90 dias</div>
        </div>
      </div>

      <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4 text-xs leading-relaxed text-slate-500">
        <div className="mb-1 flex items-center gap-1.5 font-bold text-slate-700"><KeyRound size={13} /> Controles de acesso</div>
        A tabela <code className="font-mono">access_events</code> é <strong>append-only</strong>: <code className="font-mono">UPDATE</code> é sempre bloqueado e <code className="font-mono">DELETE</code> só ocorre pela rotina de retenção.
        A leitura passa exclusivamente por RPC <code className="font-mono">SECURITY DEFINER</code> que exige <code className="font-mono">audit.read</code> e aplica escopo por empresa; superadmin enxerga todos os ambientes.
      </div>
    </div>
  )
}
