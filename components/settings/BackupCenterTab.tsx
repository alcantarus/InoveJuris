'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import {
  AlertTriangle, CalendarClock, CheckCircle2, Cloud, Database, Download, HardDrive,
  History, Loader2, Play, RefreshCw, Settings2, ShieldCheck, UploadCloud,
} from 'lucide-react'
import { Card } from '../ui/Card'
import { BtnAcao } from '@/components/BtnAcao'
import { useAuth } from '@/lib/auth'
import { useSettings } from '../providers/SettingsProvider'
import { toast } from 'sonner'

type BackupHistoryItem = {
  id?: string | number
  file_name: string
  status: 'success' | 'error' | string
  message?: string | null
  created_at?: string
  environment?: string
  size_bytes?: number | null
  sha256?: string | null
  destinations?: string[] | null
  type?: string | null
}

type Destination = 'local' | 'google_drive' | 'onedrive'

const fmtBytes = (n?: number | null) => {
  if (!n || n <= 0) return '-'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n; let i = 0
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`
}

export function BackupCenterTab() {
  const { settings, updateSetting, refreshSettings } = useSettings()
  const { can } = useAuth()
  const canManage = can('settings.update') || can('backup.create')
  const canRestore = can('backup.restore') || can('settings.update')

  const [tab, setTab] = useState<'visao' | 'agendamento' | 'destinos' | 'historico' | 'restore'>('visao')
  const [loading, setLoading] = useState(false)
  const [history, setHistory] = useState<BackupHistoryItem[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [progress, setProgress] = useState<{ step: string; pct: number; done: boolean; error?: string } | null>(null)
  const [restoreFile, setRestoreFile] = useState<File | null>(null)
  const [restoreLoading, setRestoreLoading] = useState(false)
  const [driveStatus, setDriveStatus] = useState<{
    connected: boolean
    email?: string | null
    needsReconnect?: boolean
    error?: string | null
    folder?: string
  } | null>(null)
  const [driveChecking, setDriveChecking] = useState(false)
  const [backupRequest, setBackupRequest] = useState<any>(null)
  const [agentStatus, setAgentStatus] = useState<{ online: boolean; hostname?: string | null; last_seen?: string | null } | null>(null)
  const [requestingBackup, setRequestingBackup] = useState(false)
  const [repairingDrive, setRepairingDrive] = useState(false)

  const schedules = (settings.backup_schedules || []) as Array<{ id: number; days: string[]; time: string }>
  const backupStatus = settings.backup_status as any
  const backupConfig = (settings.backup_config || {}) as any

  const [config, setConfig] = useState({
    format: backupConfig.format || 'dump', // dump | zip
    includeStructure: backupConfig.includeStructure ?? true,
    includeData: backupConfig.includeData ?? true,
    includeRoutines: backupConfig.includeRoutines ?? true,
    verifyIntegrity: backupConfig.verifyIntegrity ?? true,
    sendEmail: backupConfig.sendEmail ?? false,
    destinations: (backupConfig.destinations || ['local']) as Destination[],
    retentionDays: backupConfig.retentionDays || 30,
    scheduleEnabled: backupConfig.scheduleEnabled ?? (schedules.length > 0),
    googleDriveConnected: backupConfig.googleDriveConnected ?? false,
    googleDriveEmail: backupConfig.googleDriveEmail || '',
    oneDriveConnected: backupConfig.oneDriveConnected ?? false,
  })

  useEffect(() => {
    setConfig(c => ({
      ...c,
      format: backupConfig.format || c.format,
      destinations: (backupConfig.destinations || c.destinations),
      retentionDays: backupConfig.retentionDays || c.retentionDays,
      scheduleEnabled: backupConfig.scheduleEnabled ?? c.scheduleEnabled,
      googleDriveConnected: backupConfig.googleDriveConnected ?? c.googleDriveConnected,
      googleDriveEmail: backupConfig.googleDriveEmail || c.googleDriveEmail,
      oneDriveConnected: backupConfig.oneDriveConnected ?? c.oneDriveConnected,
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.backup_config])

  const lastBackupLabel = useMemo(() => {
    if (!backupStatus?.last_backup_date) return 'Nenhum backup realizado'
    const d = new Date(backupStatus.last_backup_date)
    return d.toLocaleString('pt-BR')
  }, [backupStatus])

  // O status vindo da API do Drive vence o flag salvo em backup_config.
  const driveConnected = driveStatus ? driveStatus.connected : config.googleDriveConnected
  const driveEmail = driveStatus?.email || config.googleDriveEmail
  const driveNeedsReconnect = Boolean(driveStatus?.needsReconnect)
  const driveConnectionError = driveStatus?.error || ''

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true)
    try {
      const res = await fetch('/api/backup/history', { cache: 'no-store' })
      if (!res.ok) throw new Error('Falha ao carregar histórico')
      const data = await res.json()
      setHistory(data.items || [])
    } catch {
      // fallback silencioso: usa backup_logs se endpoint ainda não existir
      setHistory([])
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => { void loadHistory() }, [loadHistory])

  const loadDriveStatus = useCallback(async () => {
    setDriveChecking(true)
    try {
      const res = await fetch('/api/backup/google/status', { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      setDriveStatus({
        connected: Boolean(data.connected),
        email: data.email || '',
        needsReconnect: Boolean(data.needsReconnect),
        error: data.error || null,
        folder: data.folder || '',
      })
      setConfig(prev => ({
        ...prev,
        googleDriveConnected: Boolean(data.connected),
        googleDriveEmail: data.email || '',
        ...(Array.isArray(data.destinations) ? { destinations: data.destinations } : {}),
      }))
    } catch {
      // silencioso: mantem o ultimo estado conhecido
    } finally {
      setDriveChecking(false)
    }
  }, [])

  const loadBackupRequest = useCallback(async () => {
    try {
      const res = await fetch('/api/backup/request', { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      setBackupRequest(data.request || null)
      setAgentStatus(data.agent || null)
    } catch {
      // silencioso
    }
  }, [])

  useEffect(() => { void loadDriveStatus() }, [loadDriveStatus])
  useEffect(() => { void loadBackupRequest() }, [loadBackupRequest])

  useEffect(() => {
    if (backupRequest?.status !== 'pending' && backupRequest?.status !== 'running') return
    const timer = setInterval(() => { void loadBackupRequest() }, 5000)
    return () => clearInterval(timer)
  }, [backupRequest?.status, loadBackupRequest])

  useEffect(() => {
    if (backupRequest?.status === 'done' || backupRequest?.status === 'error') {
      void refreshSettings()
      void loadHistory()
      void loadDriveStatus()
    }
  }, [backupRequest?.status, refreshSettings, loadHistory, loadDriveStatus])

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const oauth = sp.get('backup_oauth')
    if (oauth === 'success') {
      toast.success(`Google Drive conectado: ${sp.get('email') || ''}`)
      refreshSettings()
      void loadDriveStatus()
    }
    if (oauth === 'error') { toast.error(`Falha ao conectar Google Drive: ${sp.get('msg') || ''}`) }
  }, [refreshSettings, loadDriveStatus])

  const saveConfig = async (next = config) => {
    await updateSetting('backup_config', next)
    toast.success('Configurações de backup salvas.')
  }

  const toggleDestination = (d: Destination) => {
    if (d === 'local') return
    setConfig(prev => {
      const has = prev.destinations.includes(d)
      const destinations = has ? prev.destinations.filter(x => x !== d) : [...prev.destinations, d]
      return { ...prev, destinations }
    })
  }

  const runBackup = async () => {
    setLoading(true)
    setProgress({ step: 'Preparando backup...', pct: 5, done: false })
    try {
      const steps = ['Exportando estrutura...', 'Exportando dados...', 'Gerando arquivo...', 'Verificando integridade...', 'Finalizando...']
      let i = 0
      const timer = setInterval(() => {
        i = Math.min(i + 1, steps.length - 1)
        setProgress(p => p ? { ...p, step: steps[i], pct: Math.min(90, 15 + i * 18) } : p)
      }, 900)

      const res = await fetch('/api/backup/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sendEmail: config.sendEmail,
          format: config.format,
          verifyIntegrity: config.verifyIntegrity,
          destinations: config.destinations,
        }),
      })
      clearInterval(timer)
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Falha ao gerar backup')
      }
      const actualFormat = res.headers.get('x-backup-format')
      const driveStatus = res.headers.get('x-backup-drive')
      const blob = await res.blob()
      const cd = res.headers.get('content-disposition') || ''
      const match = cd.match(/filename="([^"]+)"/)
      const fileName = match?.[1] || `backup-${new Date().toISOString().slice(0,16).replace(/[:T]/g,'-')}-completo.${config.format === 'dump' ? 'dump' : 'zip'}`
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove()
      URL.revokeObjectURL(url)
      setProgress({ step: 'Concluído', pct: 100, done: true })
      if (config.format === 'dump' && actualFormat === 'zip') {
        toast.info('Cópia portátil gerada em ZIP/JSON (sem pg_dump no servidor). Para backup integral real, use "Solicitar backup completo (agente local)".')
      } else if (driveStatus === 'uploaded') {
        toast.success('Backup gerado e enviado ao Google Drive.')
      } else if (driveStatus === 'failed') {
        toast.warning('Backup gerado, mas o envio ao Google Drive falhou. Veja o histórico para o motivo.')
      } else {
        toast.success('Backup gerado com sucesso.')
      }
      await refreshSettings()
      await loadHistory()
    } catch (e: any) {
      setProgress({ step: 'Falha', pct: 100, done: true, error: e.message || 'Erro ao gerar backup' })
      toast.error(e.message || 'Erro ao gerar backup')
    } finally {
      setLoading(false)
    }
  }

  const connectGoogleDrive = async () => {
    try {
      const res = await fetch('/api/backup/google/auth-url')
      const data = await res.json()
      if (!res.ok || !data.url) throw new Error(data.error || 'Configure GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET/GOOGLE_REDIRECT_URI no servidor.')
      window.location.href = data.url
    } catch (e: any) {
      toast.error(e.message || 'Não foi possível conectar Google Drive.')
    }
  }

  const requestFullBackup = async () => {
    setRequestingBackup(true)
    try {
      const res = await fetch('/api/backup/request', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Falha ao solicitar backup')
      setBackupRequest(data.request || null)
      toast.success(
        data.already_queued
          ? 'Já existe um backup na fila do agente local.'
          : 'Backup solicitado. O agente local vai executar o pg_dump real.'
      )
      await loadBackupRequest()
    } catch (e: any) {
      toast.error(e.message || 'Falha ao solicitar backup')
    } finally {
      setRequestingBackup(false)
    }
  }

  const repairDrive = async () => {
    setRepairingDrive(true)
    try {
      const res = await fetch('/api/backup/google/repair', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Falha ao reparar pastas')
      toast.success(
        `Pastas consolidadas: ${data.mergedFiles || 0} arquivo(s) movido(s), ${data.trashedFolders || 0} pasta(s) removida(s).`
      )
      await loadDriveStatus()
    } catch (e: any) {
      toast.error(e.message || 'Falha ao reparar pastas do Drive')
    } finally {
      setRepairingDrive(false)
    }
  }

  const runRestore = async () => {
    if (!restoreFile) { toast.error('Selecione um arquivo de backup.'); return }
    if (!window.confirm('Restaurar backup pode sobrescrever dados. Um backup pré-restore deve existir. Deseja continuar?')) return
    setRestoreLoading(true)
    try {
      const fd = new FormData()
      fd.append('file', restoreFile)
      const res = await fetch('/api/backup/restore', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Falha na restauração')
      toast.success(`Restauração concluída. ${data.results?.filter((r:any)=>r.status==='success').length || 0} tabela(s) restaurada(s).`)
    } catch (e: any) {
      toast.error(e.message || 'Erro ao restaurar')
    } finally {
      setRestoreLoading(false)
    }
  }

  const tabs = [
    { id: 'visao', label: 'Visão geral', icon: ShieldCheck },
    { id: 'agendamento', label: 'Agendamento', icon: CalendarClock },
    { id: 'destinos', label: 'Destinos', icon: Cloud },
    { id: 'historico', label: 'Histórico', icon: History },
    { id: 'restore', label: 'Restore', icon: UploadCloud },
  ] as const

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="grid md:grid-cols-4 gap-4">
        <div className="md:col-span-2 rounded-2xl p-5 bg-slate-900 text-white relative overflow-hidden">
          <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-emerald-500/20" />
          <div className="relative">
            <div className="flex items-center gap-2 text-emerald-300 text-sm font-semibold"><span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />Proteção {backupStatus?.status === 'FAILURE' ? 'com alerta' : 'ativa'}</div>
            <div className="mt-3 text-2xl font-bold">Último backup</div>
            <div className="text-slate-300 mt-1">{lastBackupLabel}</div>
            <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
              <div className="bg-white/10 rounded-xl p-3"><div className="text-slate-400 text-xs">Status</div><div className="font-semibold">{backupStatus?.status === 'SUCCESS' ? 'Sucesso' : backupStatus?.status === 'FAILURE' ? 'Falha' : '-'}</div></div>
              <div className="bg-white/10 rounded-xl p-3"><div className="text-slate-400 text-xs">Integridade</div><div className="font-semibold text-emerald-300">{backupStatus?.integrity_verified ? 'Verificada' : backupStatus?.sha256 ? 'SHA-256' : 'Pendente'}</div></div>
              <div className="bg-white/10 rounded-xl p-3"><div className="text-slate-400 text-xs">Destinos</div><div className="font-semibold">{config.destinations.length}</div></div>
            </div>
          </div>
        </div>
        <div className="rounded-2xl p-5 bg-white border border-slate-200">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Agendamento</div>
          <div className="mt-2 text-2xl font-black text-slate-900">{config.scheduleEnabled ? 'Ativo' : 'Desligado'}</div>
          <div className="text-sm text-slate-500 mt-1">{schedules[0] ? `Próxima regra: ${schedules[0].time}` : 'Sem regra configurada'}</div>
        </div>
        <div className="rounded-2xl p-5 bg-white border border-slate-200">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Retenção</div>
          <div className="mt-2 text-2xl font-black text-slate-900">{config.retentionDays} dias</div>
          <div className="text-sm text-slate-500 mt-1">Histórico e limpeza automática</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map(t => { const Icon = t.icon; return (
          <button key={t.id} onClick={() => setTab(t.id)} className={`px-4 py-2 rounded-xl text-sm font-semibold border ${tab===t.id?'bg-slate-900 text-white border-slate-900':'bg-white text-slate-700 border-slate-200'}`}>
            <span className="inline-flex items-center gap-2"><Icon size={15} />{t.label}</span>
          </button>
        )})}
      </div>

      {tab === 'visao' && (
        <div className="grid lg:grid-cols-3 gap-4">
          <Card title="Backup em 1 clique" description="Gera um arquivo único, completo e verificado." className="lg:col-span-2">
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3 text-sm">
                {[
                  ['includeStructure','Estrutura completa','Tabelas, índices, constraints, sequences'],
                  ['includeRoutines','Lógica do banco','Funções, triggers, views, procedures'],
                  ['includeData','Dados/registros','Todos os registros das tabelas permitidas'],
                  ['verifyIntegrity','Verificação de integridade','Checksum SHA-256 + teste de leitura'],
                ].map(([k,label,desc]) => (
                  <label key={k} className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <input type="checkbox" checked={(config as any)[k]} onChange={e => setConfig(p => ({...p, [k]: e.target.checked}))} className="mt-1 accent-emerald-600" />
                    <div><div className="font-semibold">{label}</div><div className="text-slate-500 text-xs">{desc}</div></div>
                  </label>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
                <div className="text-xs text-slate-500">
                  Padrão real (agente local): <span className="font-mono text-slate-700">backup-DD-MM-AAAA-HH-mm-completo.dump</span>, <span className="font-mono text-slate-700">...-globais.sql</span>, <span className="font-mono text-slate-700">...-storage.zip</span>, <span className="font-mono text-slate-700">...-manifesto.json</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <BtnAcao slug="settings.update" onClick={() => saveConfig()} disabled={!canManage} className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold disabled:opacity-50">Salvar config</BtnAcao>
                  <BtnAcao slug="backup.create" onClick={runBackup} disabled={loading} className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-2">
                    {loading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} Baixar cópia portátil (ZIP/JSON)
                  </BtnAcao>
                  <BtnAcao slug="backup.create" onClick={requestFullBackup} disabled={requestingBackup || backupRequest?.status === 'pending' || backupRequest?.status === 'running'} className="px-5 py-3 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-2">
                    {requestingBackup || backupRequest?.status === 'pending' || backupRequest?.status === 'running' ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />} Solicitar backup completo (agente local)
                  </BtnAcao>
                </div>
              </div>
              <div className="text-xs text-slate-500">
                Agente local: {agentStatus?.online ? <span className="text-emerald-700 font-semibold">online{agentStatus.hostname ? ` (${agentStatus.hostname})` : ''}</span> : <span className="text-amber-700 font-semibold">offline/aguardando</span>}
                {agentStatus?.last_seen ? ` • último sinal ${new Date(agentStatus.last_seen).toLocaleString('pt-BR')}` : ''}
              </div>
              {backupRequest && (
                <div className={`p-3 rounded-lg text-sm border ${backupRequest.status === 'done' ? 'bg-emerald-50 border-emerald-100 text-emerald-800' : backupRequest.status === 'error' ? 'bg-red-50 border-red-100 text-red-800' : 'bg-amber-50 border-amber-100 text-amber-800'}`}>
                  <div className="font-semibold">Solicitação ao agente: {backupRequest.status}</div>
                  <div className="text-xs mt-1">{backupRequest.message || 'Aguardando agente local.'}</div>
                  {backupRequest.file_name && <div className="text-xs mt-1 font-mono">{backupRequest.file_name}</div>}
                  {backupRequest.integrity_verified === true && (
                    <div className="text-xs mt-1 font-semibold text-emerald-700">Integridade verificada (SHA-256 + leitura do arquivo).</div>
                  )}
                  {backupRequest.integrity_verified === false && backupRequest.status === 'done' && (
                    <div className="text-xs mt-1 font-semibold text-amber-700">Integridade não confirmada — verifique o manifesto.</div>
                  )}
                  {backupRequest.drive_link && <a href={backupRequest.drive_link} target="_blank" rel="noreferrer" className="text-xs mt-1 inline-flex font-semibold underline">Abrir no Drive</a>}
                  {Array.isArray(backupRequest.warnings) && backupRequest.warnings.length > 0 && <div className="text-xs mt-1">Avisos: {backupRequest.warnings.join(' | ')}</div>}
                </div>
              )}
              {progress && (
                <div className="mt-2">
                  <div className="flex justify-between text-xs text-slate-500 mb-1"><span>{progress.step}</span><span>{progress.pct}%</span></div>
                  <div className="h-2.5 bg-slate-200 rounded-full overflow-hidden"><div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${progress.pct}%` }} /></div>
                  {progress.done && !progress.error && <div className="mt-3 p-3 rounded-lg bg-emerald-50 text-emerald-800 text-sm font-semibold">✓ Backup concluído e download iniciado.</div>}
                  {progress.error && <div className="mt-3 p-3 rounded-lg bg-red-50 text-red-800 text-sm font-semibold">Falha: {progress.error}</div>}
                </div>
              )}
            </div>
          </Card>

          <Card title="Saúde da proteção" description="Status rápido dos pré-requisitos.">
            <div className="space-y-3 text-sm">
              <div className={`p-3 rounded-xl border ${backupStatus?.status==='SUCCESS'?'bg-emerald-50 border-emerald-100':'bg-amber-50 border-amber-100'}`}><div className="font-semibold">Último backup</div><div className="text-xs text-slate-500">{lastBackupLabel}</div></div>
              <div className={`p-3 rounded-xl border ${driveConnected?'bg-emerald-50 border-emerald-100':driveNeedsReconnect?'bg-red-50 border-red-100':'bg-slate-50 border-slate-200'}`}>
                <div className="font-semibold flex items-center gap-2">Google Drive {driveConnected && <CheckCircle2 size={14} className="text-emerald-600" />}</div>
                <div className="text-xs text-slate-500">{driveConnected ? driveEmail || 'Conectado' : driveNeedsReconnect ? 'Reconecte a conta' : 'Não conectado'}</div>
                {driveChecking && <div className="text-[11px] text-slate-400 mt-1">Verificando conexão...</div>}
                {driveConnectionError && <div className="text-[11px] text-amber-700 mt-1">{driveConnectionError}</div>}
              </div>
              <div className={`p-3 rounded-xl border ${config.scheduleEnabled?'bg-emerald-50 border-emerald-100':'bg-amber-50 border-amber-100'}`}><div className="font-semibold">Agendamento</div><div className="text-xs text-slate-500">{config.scheduleEnabled ? 'Ativo' : 'Inativo'}</div></div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'agendamento' && (
        <Card title="Agendamento automático" description="Configure uma vez. A execução automática depende do cron/worker configurado no servidor.">
          <div className="space-y-4">
            <label className="flex items-center gap-3 text-sm font-semibold"><input type="checkbox" checked={config.scheduleEnabled} onChange={e => setConfig(p=>({...p,scheduleEnabled:e.target.checked}))} className="accent-emerald-600" />Agendamento ativo</label>
            <div className="grid md:grid-cols-3 gap-4">
              <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Retenção (dias)</div><input type="number" min={1} value={config.retentionDays} onChange={e=>setConfig(p=>({...p,retentionDays:Number(e.target.value||30)}))} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" /></label>
              <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Formato</div><select value={config.format} onChange={e=>setConfig(p=>({...p,format:e.target.value as any}))} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"><option value="dump">.dump (pg_dump custom)</option><option value="zip">.zip (JSON legado)</option></select></label>
              <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Verificação</div><select value={config.verifyIntegrity ? '1':'0'} onChange={e=>setConfig(p=>({...p,verifyIntegrity:e.target.value==='1'}))} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"><option value="1">SHA-256 + teste</option><option value="0">Desligada</option></select></label>
            </div>

            <div className="border-t pt-4">
              <div className="flex justify-between items-center mb-3">
                <h4 className="text-sm font-medium text-slate-900">Regras de horário</h4>
                <BtnAcao slug="settings.update" onClick={() => updateSetting('backup_schedules', [...schedules, { id: Date.now(), days: ['1','2','3','4','5'], time: '02:00' }])} className="text-sm text-indigo-600 font-semibold">+ Adicionar regra</BtnAcao>
              </div>
              <div className="space-y-3">
                {schedules.map((schedule, index) => (
                  <div key={schedule.id} className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-3">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-semibold text-slate-500 uppercase">Regra {index + 1}</label>
                      <BtnAcao slug="settings.update" onClick={() => updateSetting('backup_schedules', schedules.filter(s => s.id !== schedule.id))} className="text-red-500 text-xs">Remover</BtnAcao>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map((dia, dIndex) => {
                        const dayIndex = String(dIndex)
                        const isSelected = (schedule.days || []).includes(dayIndex)
                        return (
                          <BtnAcao slug="settings.update" key={dia} onClick={() => {
                            const next = schedules.map(s => s.id === schedule.id ? { ...s, days: isSelected ? s.days.filter(d => d !== dayIndex) : [...s.days, dayIndex] } : s)
                            updateSetting('backup_schedules', next)
                          }} className={`px-2 py-1 rounded text-xs font-medium ${isSelected ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-300 text-slate-700'}`}>{dia}</BtnAcao>
                        )
                      })}
                    </div>
                    <input type="time" value={schedule.time} onChange={e => updateSetting('backup_schedules', schedules.map(s => s.id === schedule.id ? { ...s, time: e.target.value } : s))} className="block w-32 text-sm border-slate-300 rounded-md py-1 px-2 border" />
                  </div>
                ))}
                {schedules.length === 0 && <p className="text-sm text-slate-500">Nenhuma regra. Adicione uma regra para habilitar backup automático.</p>}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-100 text-sm text-indigo-900 space-y-2">
              <p><b>Modo transparente:</b> o endpoint <code className="bg-white/60 px-1 rounded">/api/backup/run-scheduled</code> roda sem intervenção do usuário.</p>
              <p>Na Vercel, o cron fixo do <code className="bg-white/60 px-1 rounded">vercel.json</code> executa <b>diariamente às 02:00 (Brasília)</b> — 05:00 UTC. As regras de dia/hora acima são aplicadas pelo <b>agente local</b> (<code className="bg-white/60 px-1 rounded">local-agent.js</code>), que usa explicitamente o fuso <code className="bg-white/60 px-1 rounded">America/Sao_Paulo</code>.</p>
            </div>
            <div className="flex justify-end"><BtnAcao slug="settings.update" onClick={() => saveConfig()} disabled={!canManage} className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold disabled:opacity-50">Salvar agendamento</BtnAcao></div>
          </div>
        </Card>
      )}

      {tab === 'destinos' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-slate-500">Escolha para onde os próximos backups serão enviados. O download local continua sempre disponível.</p>
            <BtnAcao slug="settings.update" onClick={() => saveConfig()} disabled={!canManage} className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold disabled:opacity-50">Salvar destinos</BtnAcao>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <Card title="Este dispositivo / download" description="Computador, notebook, tablet ou celular.">
              <p className="text-sm text-slate-600">O arquivo é gerado e baixado no navegador. Você escolhe onde salvar (incluindo pendrive/HD externo).</p>
              <div className="mt-3 text-xs text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2 font-semibold inline-flex">Disponível</div>
            </Card>
            <Card title="Google Drive" description="Conta Google pessoal ou Workspace (inclui gratuita 15 GB).">
              <p className="text-sm text-slate-600 mb-3">Envia para <span className="font-mono text-xs bg-slate-100 px-1 rounded">InoveJuris/Backups</span> com nomes padrão: <span className="font-mono text-xs bg-slate-100 px-1 rounded">backup-DD-MM-AAAA-HH-mm-completo.dump</span>, <span className="font-mono text-xs bg-slate-100 px-1 rounded">...-globais.sql</span>, <span className="font-mono text-xs bg-slate-100 px-1 rounded">...-storage.zip</span>, <span className="font-mono text-xs bg-slate-100 px-1 rounded">...-manifesto.json</span>.</p>
              <div className="flex flex-wrap gap-2 items-center">
                <BtnAcao slug="settings.update" onClick={connectGoogleDrive} className={`px-3 py-2 rounded-lg text-white text-sm font-semibold inline-flex items-center gap-2 ${driveConnected ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-900'}`}>
                  {driveConnected && <CheckCircle2 size={15} />}
                  {driveConnected ? 'Google Drive conectado' : 'Conectar Google Drive'}
                </BtnAcao>
                {driveConnected && (
                  <>
                    <BtnAcao slug="settings.update" onClick={connectGoogleDrive} className="text-xs font-semibold text-slate-500 hover:underline">Reconectar</BtnAcao>
                    <BtnAcao slug="settings.update" onClick={repairDrive} disabled={repairingDrive} className="text-xs font-semibold text-slate-500 hover:underline disabled:opacity-50">
                      {repairingDrive ? 'Consolidando...' : 'Corrigir pastas duplicadas'}
                    </BtnAcao>
                  </>
                )}
                {driveChecking && <span className="text-xs text-slate-400">Verificando...</span>}
              </div>
              {driveConnected && <div className="mt-2 text-xs text-emerald-700 font-semibold">{driveEmail || 'Conta conectada'}</div>}
              {driveNeedsReconnect && <p className="mt-2 text-xs text-red-600">A conexão expirou ou foi revogada. Clique em Reconectar.</p>}
              {driveConnectionError && driveConnected && <p className="mt-2 text-xs text-amber-700">{driveConnectionError}</p>}
              <label className={`mt-3 flex items-center gap-2 text-sm font-semibold ${driveConnected ? 'text-slate-700' : 'text-slate-400'}`}>
                <input type="checkbox" checked={config.destinations.includes('google_drive')} disabled={!driveConnected} onChange={() => toggleDestination('google_drive')} className="accent-emerald-600" />
                Incluir nos próximos backups
              </label>
              {backupStatus?.drive_uploaded && backupStatus?.drive_link && (
                <a href={backupStatus.drive_link} target="_blank" rel="noreferrer" className="mt-3 inline-flex text-xs font-semibold text-indigo-600 hover:underline">
                  Abrir último backup no Drive
                </a>
              )}
              {backupStatus?.drive_error && (
                <p className="mt-2 text-xs text-red-600">Último envio falhou: {backupStatus.drive_error}</p>
              )}
              <p className="mt-3 text-xs text-slate-500">Requer <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code> e <code>GOOGLE_BACKUP_REDIRECT_URI</code> no servidor. Retenção: {config.retentionDays} dias.</p>
            </Card>
            <Card title="OneDrive / Hotmail" description="Conta Microsoft pessoal.">
              <p className="text-sm text-slate-600 mb-3">Integração planejada via OAuth Microsoft. Estrutura de destino já preparada.</p>
              <BtnAcao slug="settings.update" disabled className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold disabled:opacity-50">Em breve</BtnAcao>
            </Card>
            <Card title="S3 compatível / avançado" description="AWS S3, Backblaze B2, Wasabi, MinIO.">
              <p className="text-sm text-slate-600 mb-3">Destino avançado para escritórios com storage próprio. Configuração por endpoint/chave.</p>
              <BtnAcao slug="settings.update" disabled className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold disabled:opacity-50">Em breve</BtnAcao>
            </Card>
          </div>
        </div>
      )}

      {tab === 'historico' && (
        <Card title="Histórico de backups" description="Registros de geração/restauração.">
          <div className="flex justify-end mb-3"><BtnAcao slug="settings.read" onClick={loadHistory} className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold inline-flex items-center gap-2"><RefreshCw size={14} className={historyLoading?'animate-spin':''}/>Atualizar</BtnAcao></div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wide"><tr><th className="px-3 py-2 text-left">Arquivo</th><th className="px-3 py-2 text-left">Data</th><th className="px-3 py-2 text-left">Status</th><th className="px-3 py-2 text-left">Drive</th><th className="px-3 py-2 text-left">Detalhe</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((h, i) => {
                  const driveUrl = (h.message || '').match(/drive_url=(\S+)/)?.[1]
                  const driveFailed = /drive=failed/.test(h.message || '')
                  const detail = (h.message || '').replace(/\s*\|\s*drive=.*$/, '').trim()
                  return (
                    <tr key={h.id || i}>
                      <td className="px-3 py-2 font-mono text-xs">{h.file_name}</td>
                      <td className="px-3 py-2">{h.created_at ? new Date(h.created_at).toLocaleString('pt-BR') : '-'}</td>
                      <td className="px-3 py-2"><span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${h.status==='success'?'bg-emerald-50 text-emerald-700':'bg-red-50 text-red-700'}`}>{h.status==='success'?'OK':'Falha'}</span></td>
                      <td className="px-3 py-2 text-xs">
                        {driveUrl ? <a href={driveUrl} target="_blank" rel="noreferrer" className="font-semibold text-indigo-600 hover:underline">Abrir</a>
                          : driveFailed ? <span className="font-semibold text-red-600">Falhou</span>
                          : <span className="text-slate-400">-</span>}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-500">{detail || '-'}</td>
                    </tr>
                  )
                })}
                {history.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-500">{historyLoading ? 'Carregando...' : 'Nenhum backup registrado ainda. Gere um backup para iniciar o histórico.'}</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'restore' && (
        <div className="grid lg:grid-cols-3 gap-4">
          <Card title="Restaurar backup" description="Fluxo guiado com validação. Operação sensível." className="lg:col-span-2">
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900"><b>Atenção:</b> restore pode sobrescrever dados. Faça um backup atual antes de restaurar. Restauração completa de .dump (pg_restore) exige execução em ambiente com acesso ao banco/pg_restore.</div>
              <label className="block">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Arquivo (.zip legado ou .dump)</div>
                <input type="file" accept=".zip,.dump,.sql" onChange={e => setRestoreFile(e.target.files?.[0] || null)} className="block w-full text-sm" />
              </label>
              <div className="flex gap-2">
                <BtnAcao slug="backup.restore" onClick={runRestore} disabled={restoreLoading || !restoreFile} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold disabled:opacity-50 inline-flex items-center gap-2">
                  {restoreLoading ? <Loader2 size={16} className="animate-spin"/> : <UploadCloud size={16}/>} Restaurar
                </BtnAcao>
              </div>
              <p className="text-xs text-slate-500">O restore atual suporta o formato .zip (JSON por tabela) já usado pelo sistema. Para .dump completo, o worker/ambiente com pg_restore deve ser usado (próxima etapa de infraestrutura).</p>
            </div>
          </Card>
          <Card title="Proteções" description="Regras de segurança.">
            <ul className="text-sm text-slate-600 space-y-2">
              <li className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-600 mt-0.5"/>Validação de ambiente/org no manifesto.</li>
              <li className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-600 mt-0.5"/>Tabelas sensíveis bloqueadas no restore.</li>
              <li className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-600 mt-0.5"/>Auditoria registrada.</li>
              <li className="flex gap-2"><AlertTriangle size={16} className="text-amber-600 mt-0.5"/>Pré-restore automático: recomendado antes de aplicar.</li>
            </ul>
          </Card>
        </div>
      )}
    </motion.div>
  )
}
