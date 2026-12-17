'use client'

import React, { useState } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Database,
  FileWarning,
  Fingerprint,
  History,
  Loader2,
  Lock,
  Monitor,
  ScrollText,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import { useAuth } from '@/lib/auth'
import { envLabel, formatDateTimeBR } from '@/lib/access-center'

type Target = 'audit' | 'access' | 'sessions'

interface RetentionPreview {
  target: Target
  total: number
  oldest: string | null
  newest: string | null
  dataset_total?: number
  dataset_oldest?: string | null
  dataset_newest?: string | null
  from: string | null
  to: string | null
  cutoff: string | null
  days: number | null
  all_organizations: boolean
  environment: string | null
  can_purge: boolean
}

interface PurgeResult {
  success: boolean
  target: Target
  deleted: number
  from?: string | null
  to?: string | null
  cutoff?: string | null
}

async function retentionRequest(action: 'preview' | 'purge', target: Target, payload: Record<string, unknown> = {}) {
  const response = await fetch('/api/settings/retention', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, target, ...payload }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data?.success === false) throw new Error(data?.error || 'Falha ao processar a retenção.')
  return data.data
}

function localDateISO(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function daysAgoISO(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return localDateISO(date)
}

function startOfDayISO(date: string): string {
  return new Date(`${date}T00:00:00`).toISOString()
}

function endOfDayISO(date: string): string {
  return new Date(`${date}T23:59:59.999`).toISOString()
}

function ScopeNote({ preview }: { preview: RetentionPreview }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
      <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
        <Lock size={11} /> Escopo
      </span>
      <span>{preview.all_organizations ? 'Todas as empresas' : 'Somente sua empresa'}</span>
      <span className="text-slate-300">·</span>
      <span>{preview.environment ? envLabel(preview.environment) : 'Ambos os ambientes'}</span>
      <span className="text-slate-300">·</span>
      <span>expurgo {preview.can_purge ? 'permitido' : 'somente leitura'}</span>
    </div>
  )
}

function PreviewPanel({ preview }: { preview: RetentionPreview }) {
  const empty = preview.total === 0
  return (
    <div className={`rounded-xl border p-4 ${empty ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400">Prévia do expurgo</div>
          <div className={`mt-0.5 text-[22px] sm:text-3xl font-black tracking-tight ${empty ? 'text-emerald-700' : 'text-slate-900'}`}>
            {preview.total.toLocaleString('pt-BR')}
          </div>
          <div className="text-xs text-slate-500">{empty ? 'nenhum registro seria excluído' : 'registro(s) seriam excluídos'}</div>
        </div>
        <div className={`grid h-9 w-9 place-items-center rounded-xl ${empty ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
          {empty ? <CheckCircle2 size={18} /> : <History size={18} />}
        </div>
      </div>

      {!empty && (
        <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-lg bg-white/70 px-2.5 py-2 ring-1 ring-slate-100">
            <div className="font-bold uppercase tracking-wide text-slate-400">Mais antigo afetado</div>
            <div className="mt-0.5 break-words font-semibold text-slate-700">{formatDateTimeBR(preview.oldest)}</div>
          </div>
          <div className="rounded-lg bg-white/70 px-2.5 py-2 ring-1 ring-slate-100">
            <div className="font-bold uppercase tracking-wide text-slate-400">Mais recente afetado</div>
            <div className="mt-0.5 break-words font-semibold text-slate-700">{formatDateTimeBR(preview.newest)}</div>
          </div>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] text-slate-500">
        <Database size={11} />
        <span>Trilha atual: <strong className="text-slate-700">{preview.dataset_total ?? '—'}</strong> registro(s)</span>
        {preview.dataset_oldest && (
          <>
            <span className="text-slate-300">·</span>
            <span>mais antigo {formatDateTimeBR(preview.dataset_oldest)}</span>
          </>
        )}
      </div>

      {empty && preview.dataset_oldest && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-emerald-700">
          Nada além do prazo de retenção: o registro mais antigo da trilha é de {formatDateTimeBR(preview.dataset_oldest)}.
        </p>
      )}

      <div className="mt-2">
        <ScopeNote preview={preview} />
      </div>
    </div>
  )
}

function ConfirmPurgeDialog({
  open,
  target,
  summary,
  confirmText,
  setConfirmText,
  busy,
  canConfirm,
  onCancel,
  onConfirm,
}: {
  open: boolean
  target: Target
  summary: React.ReactNode
  confirmText: string
  setConfirmText: (value: string) => void
  busy: boolean
  canConfirm: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl bg-white shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-rose-100 bg-rose-50 p-3.5 sm:p-5">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-100 text-rose-700">
            <AlertTriangle size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-black text-rose-900">Expurgo definitivo</h3>
            <p className="mt-0.5 text-xs text-rose-700">
              {target === 'audit' ? 'Logs de auditoria' : 'Logs de acesso'} serão apagados permanentemente. Esta ação não pode ser desfeita.
            </p>
          </div>
          <button type="button" onClick={onCancel} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-rose-400 hover:bg-rose-100 hover:text-rose-700 md:h-10 md:w-10">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4 p-3.5 sm:p-5">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">{summary}</div>

          <div>
            <label className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
              Digite <span className="font-mono text-rose-600">APAGAR</span> para confirmar
            </label>
            <input
              value={confirmText}
              onChange={e => setConfirmText(e.target.value)}
              autoFocus
              placeholder="APAGAR"
              className="mt-1.5 min-h-[44px] w-full min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold tracking-widest text-slate-800 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-200 md:min-h-0"
            />
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={onCancel} className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 md:min-h-0">
              Cancelar
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={!canConfirm || busy}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-40 md:min-h-0 sm:flex-none"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              {busy ? 'Apagando…' : 'Excluir definitivamente'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function ResultPanel({ result, onReset }: { result: PurgeResult; onReset: () => void }) {
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
      <div className="flex items-start gap-2">
        <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-black text-emerald-900">
            {result.deleted.toLocaleString('pt-BR')} registro(s) excluído(s)
          </div>
          <p className="mt-0.5 text-xs text-emerald-700">
            O expurgo foi registrado na trilha de acessos com autor, data, alvo e quantidade (LGPD art. 16/37).
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <a href="/auditoria" className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 md:min-h-0">
              <ScrollText size={12} /> Ver na Central de Acessos
            </a>
            <button type="button" onClick={onReset} className="min-h-[44px] rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 md:min-h-0">
              Fazer outro expurgo
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function AuditRetentionCard() {
  const { can } = useAuth()
  const canPurge = can('audit.delete')
  const [days, setDays] = useState(180)
  const [customRange, setCustomRange] = useState(false)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState(daysAgoISO(180))
  const [preview, setPreview] = useState<RetentionPreview | null>(null)
  const [result, setResult] = useState<PurgeResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [purging, setPurging] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')

  const reset = () => {
    setPreview(null)
    setResult(null)
    setError(null)
  }

  const changeWindow = (value: string) => {
    reset()
    if (value === 'custom') {
      setCustomRange(true)
      return
    }
    setCustomRange(false)
    setDays(Number(value))
  }

  const payload = () => customRange
    ? { from: fromDate ? startOfDayISO(fromDate) : null, to: toDate ? endOfDayISO(toDate) : null }
    : { from: null, to: new Date(Date.now() - days * 86400000).toISOString() }

  const handlePreview = async () => {
    setLoading(true)
    reset()
    try {
      setPreview(await retentionRequest('preview', 'audit', payload()))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao pré-visualizar.')
    } finally {
      setLoading(false)
    }
  }

  const handlePurge = async () => {
    setPurging(true)
    try {
      const data = await retentionRequest('purge', 'audit', payload())
      setResult(data)
      setPreview(null)
      setConfirmOpen(false)
      setConfirmText('')
      toast.success(`${data.deleted} registro(s) de auditoria excluído(s).`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao expurgar.')
    } finally {
      setPurging(false)
    }
  }

  return (
    <>
      <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
        <div className="flex items-start justify-between gap-3 border-b border-[#eef2f9] p-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600">
              <FileWarning size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-900">Logs de Auditoria</h3>
              <p className="text-[11px] text-slate-500">Alterações em dados (audit_logs), por período.</p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-700">LGPD</span>
        </div>

        <div className="flex flex-1 flex-col gap-3 p-4">
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Manter os últimos</span>
            <select
              value={customRange ? 'custom' : String(days)}
              onChange={e => changeWindow(e.target.value)}
              className="mt-1 min-h-[44px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 md:min-h-0"
            >
              <option value={90}>90 dias</option>
              <option value={180}>180 dias (padrão da auditoria)</option>
              <option value={365}>365 dias</option>
              <option value={730}>730 dias (2 anos)</option>
              <option value="custom">Personalizado (período)</option>
            </select>
          </label>

          {customRange && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">De</span>
                <div className="relative mt-1">
                  <CalendarDays size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="date"
                    value={fromDate}
                    onChange={e => { setFromDate(e.target.value); reset() }}
                    className="min-h-[44px] w-full min-w-0 rounded-lg border border-slate-200 py-1.5 pl-8 pr-2 text-xs text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 md:min-h-0"
                  />
                </div>
              </label>
              <label className="block">
                <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Até</span>
                <div className="relative mt-1">
                  <CalendarDays size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="date"
                    value={toDate}
                    onChange={e => { setToDate(e.target.value); reset() }}
                    className="min-h-[44px] w-full min-w-0 rounded-lg border border-slate-200 py-1.5 pl-8 pr-2 text-xs text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 md:min-h-0"
                  />
                </div>
              </label>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50/60 px-3 py-2 text-[11px] text-amber-800">
            <Clock size={13} className="mt-0.5 shrink-0" />
            <span>
              Só registros <strong>anteriores ao prazo</strong> são eliminados. O expurgo fica registrado na trilha de acessos.
            </span>
          </div>

          {error && (
            <div className="flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}

          {preview && <PreviewPanel preview={preview} />}
          {result && <ResultPanel result={result} onReset={reset} />}

          <div className="mt-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePreview}
              disabled={loading || !toDate || !!result}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40 md:min-h-0 sm:flex-none"
            >
              {loading ? <Loader2 size={13} className="animate-spin" /> : <History size={13} />}
              {loading ? 'Contando…' : 'Pré-visualizar'}
            </button>

            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={!preview || preview.total === 0 || !canPurge || purging}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-40 md:min-h-0 sm:flex-none"
            >
              <Trash2 size={13} /> Excluir registros
            </button>

            {!canPurge && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                <Lock size={11} /> requer audit.delete
              </span>
            )}
          </div>
        </div>
      </div>

      <ConfirmPurgeDialog
        open={confirmOpen}
        target="audit"
        summary={
          <>
            Serão excluídos <strong>{preview?.total.toLocaleString('pt-BR') || 0}</strong> registro(s) de auditoria
            {preview?.oldest ? <> entre <strong>{formatDateTimeBR(preview.oldest)}</strong> e <strong>{formatDateTimeBR(preview.newest)}</strong></> : null}.
            {' '}Os eventos da Central de Acessos não são afetados.
          </>
        }
        confirmText={confirmText}
        setConfirmText={setConfirmText}
        busy={purging}
        canConfirm={confirmText.trim().toUpperCase() === 'APAGAR'}
        onCancel={() => { setConfirmOpen(false); setConfirmText('') }}
        onConfirm={handlePurge}
      />
    </>
  )
}

function DaysRetentionCard({
  target,
  title,
  subtitle,
  icon: Icon,
  accent,
  options,
  defaultDays,
  infoText,
  noun,
}: {
  target: Target
  title: string
  subtitle: string
  icon: React.ComponentType<{ size?: number | string; className?: string }>
  accent: 'blue' | 'violet'
  options: { value: number; label: string }[]
  defaultDays: number
  infoText: React.ReactNode
  noun: string
}) {
  const { can } = useAuth()
  const canPurge = can('audit.delete')
  const accentClasses = accent === 'violet'
    ? {
        icon: 'bg-violet-50 text-violet-600',
        badge: 'border-violet-200 bg-violet-50 text-violet-700',
        info: 'border-violet-100 bg-violet-50/60 text-violet-800',
      }
    : {
        icon: 'bg-blue-50 text-blue-600',
        badge: 'border-blue-200 bg-blue-50 text-blue-700',
        info: 'border-blue-100 bg-blue-50/60 text-blue-800',
      }
  const [days, setDays] = useState(defaultDays)
  const [preview, setPreview] = useState<RetentionPreview | null>(null)
  const [result, setResult] = useState<PurgeResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [purging, setPurging] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')

  const reset = () => {
    setPreview(null)
    setResult(null)
    setError(null)
  }

  const handlePreview = async () => {
    setLoading(true)
    reset()
    try {
      setPreview(await retentionRequest('preview', target, { days }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao pré-visualizar.')
    } finally {
      setLoading(false)
    }
  }

  const handlePurge = async () => {
    setPurging(true)
    try {
      const data = await retentionRequest('purge', target, { days })
      setResult(data)
      setPreview(null)
      setConfirmOpen(false)
      setConfirmText('')
      toast.success(`${data.deleted} ${noun} excluído(s).`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao expurgar.')
    } finally {
      setPurging(false)
    }
  }

  return (
    <>
      <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
        <div className="flex items-start justify-between gap-3 border-b border-[#eef2f9] p-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${accentClasses.icon}`}>
              <Icon size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-900">{title}</h3>
              <p className="text-[11px] text-slate-500">{subtitle}</p>
            </div>
          </div>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${accentClasses.badge}`}>LGPD</span>
        </div>

        <div className="flex flex-1 flex-col gap-3 p-4">
          <label className="block">
            <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Manter os últimos</span>
            <select
              value={days}
              onChange={e => { setDays(Number(e.target.value)); reset() }}
              className="mt-1 min-h-[44px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 md:min-h-0"
            >
              {options.map(option => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <div className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] ${accentClasses.info}`}>
            <Clock size={13} className="mt-0.5 shrink-0" />
            <span>{infoText}</span>
          </div>

          {error && (
            <div className="flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}

          {preview && <PreviewPanel preview={preview} />}
          {result && <ResultPanel result={result} onReset={reset} />}

          <div className="mt-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePreview}
              disabled={loading || !!result}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40 md:min-h-0 sm:flex-none"
            >
              {loading ? <Loader2 size={13} className="animate-spin" /> : <History size={13} />}
              {loading ? 'Contando…' : 'Pré-visualizar'}
            </button>

            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={!preview || preview.total === 0 || !canPurge || purging}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-40 md:min-h-0 sm:flex-none"
            >
              <Trash2 size={13} /> Excluir registros
            </button>

            {!canPurge && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                <Lock size={11} /> requer audit.delete
              </span>
            )}
          </div>
        </div>
      </div>

      <ConfirmPurgeDialog
        open={confirmOpen}
        target={target}
        summary={
          <>
            Serão excluídos <strong>{preview?.total.toLocaleString('pt-BR') || 0}</strong> {noun} anteriores a{' '}
            <strong>{formatDateTimeBR(preview?.cutoff)}</strong> (retenção de {preview?.days || days} dias).
          </>
        }
        confirmText={confirmText}
        setConfirmText={setConfirmText}
        busy={purging}
        canConfirm={confirmText.trim().toUpperCase() === 'APAGAR'}
        onCancel={() => { setConfirmOpen(false); setConfirmText('') }}
        onConfirm={handlePurge}
      />
    </>
  )
}

function AccessRetentionCard() {
  return (
    <DaysRetentionCard
      target="access"
      title="Logs de Acesso"
      subtitle="Trilha imutável de acessos (access_events), por retenção."
      icon={Fingerprint}
      accent="blue"
      defaultDays={365}
      options={[
        { value: 90, label: '90 dias (mínimo LGPD)' },
        { value: 180, label: '180 dias' },
        { value: 365, label: '365 dias (padrão)' },
        { value: 730, label: '730 dias (2 anos)' },
      ]}
      infoText={<>Só o <strong>prefixo mais antigo</strong> da trilha é eliminado. A cadeia de hash continua verificável na aba Integridade da Central de Acessos.</>}
      noun="evento(s) de acesso"
    />
  )
}

function SessionsRetentionCard() {
  return (
    <DaysRetentionCard
      target="sessions"
      title="Sessões de Usuário"
      subtitle="Histórico de sessões (user_sessions), por retenção."
      icon={Monitor}
      accent="violet"
      defaultDays={90}
      options={[
        { value: 30, label: '30 dias (mínimo)' },
        { value: 90, label: '90 dias (padrão)' },
        { value: 180, label: '180 dias' },
        { value: 365, label: '365 dias' },
      ]}
      infoText={<>Somente sessões <strong>já encerradas ou expiradas</strong> são eliminadas. Sessões ativas nunca são tocadas - ninguém é desconectado.</>}
      noun="sessão(ões) inativa(s)"
    />
  )
}

export function RetentionCenter() {
  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 p-3.5 text-white shadow-[0_18px_40px_-18px_rgba(15,23,42,.6)] sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-cyan-400/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-blue-500/10 blur-2xl" />

        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-cyan-300/80">
              <ShieldCheck size={13} /> Retenção & Expurgo
            </div>
            <h3 className="mt-1 text-lg font-black tracking-tight sm:text-xl">Higiene de dados com prova de eliminação</h3>
            <p className="mt-1 text-sm leading-relaxed text-white/65">
              Guarde pelo tempo necessário, apague com critério e comprove o que foi apagado. Prévia obrigatória, escopo por empresa e cada expurgo registrado na trilha imutável.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {['LGPD art. 15/16', 'Prévia obrigatória', 'Confirmação por digitação', 'Expurgo auditado'].map(label => (
                <span key={label} className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] font-bold text-white/70">{label}</span>
              ))}
            </div>
          </div>
          <div className="hidden shrink-0 sm:grid">
            <div className="grid h-24 w-24 place-items-center rounded-3xl border border-white/10 bg-white/5">
              <ShieldCheck size={44} className="text-cyan-300/80" />
            </div>
          </div>
        </div>
      </div>

      {/* As duas seções */}
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <AuditRetentionCard />
        <AccessRetentionCard />
        <SessionsRetentionCard />
      </div>

      {/* Política LGPD */}
      <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
        <div className="flex items-center gap-2 border-b border-[#eef2f9] px-4 py-3">
          <ScrollText size={15} className="text-slate-500" />
          <h4 className="text-sm font-bold text-slate-800">Política de retenção (LGPD)</h4>
          <span className="syn-pill bg-slate-100 text-slate-500">informativo</span>
        </div>
        <div className="grid gap-2.5 p-3.5 sm:gap-3 sm:p-4 md:grid-cols-3">
          {[
            {
              icon: Database,
              title: 'Necessidade (art. 15/16)',
              text: 'Os logs são mantidos apenas pelo tempo necessário às finalidades de segurança, prevenção a fraude e exercício regular de direitos. Padrão: 365 dias para acessos; 180 dias para auditoria.',
            },
            {
              icon: ShieldCheck,
              title: 'Segurança (art. 46)',
              text: 'A trilha de acessos é append-only, encadeada por hash e lida apenas por RPC com permissão. O expurgo só ocorre após prévia e confirmação explícita.',
            },
            {
              icon: History,
              title: 'Prestação de contas (art. 37)',
              text: 'Cada expurgo gera o evento retention_purged com autor, alvo, período e quantidade eliminada, comprovando a eliminação (art. 16/18).',
            },
          ].map(item => (
            <div key={item.title} className="rounded-xl border border-slate-100 bg-[#fbfdff] p-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <item.icon size={13} className="text-blue-600" /> {item.title}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{item.text}</p>
            </div>
          ))}
        </div>
        <div className="border-t border-[#eef2f9] px-4 py-2.5 text-[11px] text-slate-400">
          Este painel é operacional e não substitui parecer jurídico. Valide os prazos de retenção com o encarregado (DPO) da organização.
        </div>
      </div>
    </div>
  )
}
