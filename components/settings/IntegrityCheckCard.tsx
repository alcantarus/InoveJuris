'use client'

import React, { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Table2,
} from 'lucide-react'
import { BTN_OUTLINE, BTN_PRIMARY } from '@/lib/button-styles'

type OrphanRow = { table: string; foreign_key: string; parent: string; orphans: number }

type StageData = {
  tables?: { tables_total: number; tables_without_rls: number }
  policies?: { policies_total: number; permissive: number }
  functions?: { definer_functions: number }
  orphans?: { orphans: OrphanRow[] }
  links?: { onboarding: number; indicator: number; invites: number }
  size?: { database_bytes: number }
}

const STAGES: Array<{ id: keyof StageData; label: string }> = [
  { id: 'tables', label: 'Tabelas e RLS' },
  { id: 'policies', label: 'Policies' },
  { id: 'functions', label: 'Funções' },
  { id: 'orphans', label: 'Registros órfãos' },
  { id: 'links', label: 'Links públicos' },
  { id: 'size', label: 'Tamanho do banco' },
]

function formatBytes(bytes: number): string {
  if (!bytes) return '—'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`
}

function StageCard({
  icon: Icon,
  label,
  value,
  hint,
  tone = 'ok',
  loading,
}: {
  icon: React.ComponentType<{ size?: number | string }>
  label: string
  value: string
  hint?: string
  tone?: 'ok' | 'warn' | 'idle'
  loading?: boolean
}) {
  return (
    <div
      className={`rounded-xl border p-3 ${
        loading
          ? 'border-[#e3e8f2] bg-white'
          : tone === 'warn'
            ? 'border-amber-200 bg-amber-50/50'
            : tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50/40'
              : 'border-[#e3e8f2] bg-[#f9fbfe]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`grid h-7 w-7 place-items-center rounded-lg text-white ${
            loading
              ? 'bg-slate-300'
              : tone === 'warn'
                ? 'bg-gradient-to-br from-amber-500 to-orange-400'
                : 'bg-gradient-to-br from-blue-600 to-cyan-500'
          }`}
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Icon size={14} />}
        </span>
        <span className="min-w-0 break-words text-right text-base font-extrabold tracking-tight text-slate-900">{value}</span>
      </div>
      <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">{label}</p>
      {hint && <p className="mt-0.5 text-[11px] text-slate-400">{hint}</p>}
    </div>
  )
}

/**
 * Verificação de integridade com varredura completa no servidor.
 * Cada etapa é uma chamada real; a barra reflete as etapas concluídas.
 */
export function IntegrityCheckCard() {
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stageLabel, setStageLabel] = useState('')
  const [report, setReport] = useState<StageData>({})
  const [error, setError] = useState('')
  const [lastRun, setLastRun] = useState<Date | null>(null)

  const orphanRows = report.orphans?.orphans ?? []
  const orphanTotal = orphanRows.reduce((acc, row) => acc + Number(row.orphans || 0), 0)

  const run = async () => {
    setRunning(true)
    setReport({})
    setError('')
    setProgress(0)
    const acc: StageData = {}
    try {
      for (let i = 0; i < STAGES.length; i++) {
        const stage = STAGES[i]
        setStageLabel(stage.label)
        const response = await fetch('/api/db/integrity', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stage: stage.id }),
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok || data?.success === false) {
          throw new Error(data?.error || 'Falha na verificação.')
        }
        acc[stage.id] = data.data
        setReport({ ...acc })
        setProgress(Math.round(((i + 1) / STAGES.length) * 100))
      }
      setLastRun(new Date())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na verificação.')
    } finally {
      setRunning(false)
      setStageLabel('')
    }
  }

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ generated_at: lastRun?.toISOString(), report }, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `integridade-banco-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eef2f9] p-3.5 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
            <Database size={18} />
          </span>
          <div>
            <h3 className="text-base font-extrabold tracking-tight text-slate-900">Verificação de Integridade</h3>
            <p className="text-xs text-slate-500">Varredura completa do schema público, permissões e vínculos.</p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto [&_button]:w-full sm:[&_button]:w-auto">
          {lastRun && !running && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
              <CheckCircle2 size={11} /> Concluída às {lastRun.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button type="button" onClick={() => void run()} disabled={running} className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}>
            {running ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            {running ? 'Verificando…' : 'Executar varredura completa'}
          </button>
        </div>
      </div>

      <div className="p-3.5 sm:p-5">
        {(running || progress > 0) && (
          <div className="mb-4">
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>{running ? `Verificando ${stageLabel.toLowerCase()}…` : 'Varredura concluída'}</span>
              <span className="font-mono text-slate-500">{progress}%</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" /> <span className="min-w-0 break-words">{error}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
          <StageCard
            icon={Table2}
            label="Tabelas"
            loading={running && !report.tables}
            tone={report.tables ? (report.tables.tables_without_rls > 0 ? 'warn' : 'ok') : 'idle'}
            value={report.tables ? `${report.tables.tables_total - report.tables.tables_without_rls}/${report.tables.tables_total}` : '—'}
            hint={report.tables ? `${report.tables.tables_without_rls} sem RLS` : 'aguardando'}
          />
          <StageCard
            icon={ShieldCheck}
            label="Policies"
            loading={running && !report.policies}
            tone={report.policies ? (report.policies.permissive > 0 ? 'warn' : 'ok') : 'idle'}
            value={report.policies ? String(report.policies.policies_total) : '—'}
            hint={report.policies ? `${report.policies.permissive} permissivas` : 'aguardando'}
          />
          <StageCard
            icon={KeyRound}
            label="Funções"
            loading={running && !report.functions}
            tone="ok"
            value={report.functions ? String(report.functions.definer_functions) : '—'}
            hint="SECURITY DEFINER"
          />
          <StageCard
            icon={AlertTriangle}
            label="Órfãos"
            loading={running && !report.orphans}
            tone={report.orphans ? (orphanTotal > 0 ? 'warn' : 'ok') : 'idle'}
            value={report.orphans ? String(orphanTotal) : '—'}
            hint={report.orphans ? (orphanTotal > 0 ? 'ver detalhes abaixo' : 'nenhum registro') : 'aguardando'}
          />
          <StageCard
            icon={Link2}
            label="Links públicos"
            loading={running && !report.links}
            tone="ok"
            value={
              report.links
                ? String(report.links.onboarding + report.links.indicator + report.links.invites)
                : '—'
            }
            hint={
              report.links
                ? `${report.links.onboarding} onboarding · ${report.links.indicator} portal · ${report.links.invites} convites`
                : 'aguardando'
            }
          />
          <StageCard
            icon={Database}
            label="Tamanho"
            loading={running && !report.size}
            tone="ok"
            value={report.size ? formatBytes(report.size.database_bytes) : '—'}
            hint="banco de dados"
          />
        </div>

        {orphanRows.length > 0 && (
          <div className="mt-4 overflow-hidden rounded-xl border border-amber-200">
            <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-800">
              <AlertTriangle size={14} /> {orphanTotal} registro(s) órfão(s) encontrados
            </div>
            <ul className="divide-y divide-slate-100 bg-white md:hidden">
              {orphanRows.map((row) => (
                <li key={`${row.table}-${row.foreign_key}`} className="space-y-1.5 px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="ij-break min-w-0 font-semibold text-slate-800">{row.table}</span>
                    <span className="shrink-0 font-bold text-amber-600">{row.orphans} registro(s)</span>
                  </div>
                  <div className="ij-break font-mono text-[11px] text-slate-600">Vínculo: {row.foreign_key}</div>
                  <div className="break-words text-slate-600">Referência: {row.parent}</div>
                </li>
              ))}
            </ul>
            <div className="ij-table-wrap syn-scroll hidden overflow-x-auto md:block"><table className="w-full min-w-[560px] text-xs">
              <thead className="bg-white text-[10px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-4 py-2 text-left font-semibold">Tabela</th>
                  <th className="px-4 py-2 text-left font-semibold">Vínculo</th>
                  <th className="px-4 py-2 text-left font-semibold">Referência</th>
                  <th className="px-4 py-2 text-right font-semibold">Registros</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {orphanRows.map((row) => (
                  <tr key={`${row.table}-${row.foreign_key}`}>
                    <td className="px-4 py-2 font-semibold">{row.table}</td>
                    <td className="px-4 py-2 font-mono text-[11px]">{row.foreign_key}</td>
                    <td className="px-4 py-2">{row.parent}</td>
                    <td className="px-4 py-2 text-right font-bold text-amber-600">{row.orphans}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eef2f9] bg-slate-50/60 px-4 py-3 text-[11px] text-slate-500 sm:px-5">
        <span>
          {lastRun
            ? `Última varredura: ${lastRun.toLocaleString('pt-BR')}`
            : 'Nenhuma varredura executada nesta sessão.'}
        </span>
        <button type="button" onClick={exportJson} disabled={!lastRun} className={BTN_OUTLINE + ' disabled:cursor-not-allowed disabled:opacity-40 min-h-[44px] md:min-h-0'}>
          <Download size={14} /> Exportar relatório (JSON)
        </button>
      </div>
    </div>
  )
}
