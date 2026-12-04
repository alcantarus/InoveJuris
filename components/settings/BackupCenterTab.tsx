'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Cloud,
  Database,
  Download,
  ExternalLink,
  FileArchive,
  FolderOpen,
  HardDrive,
  History,
  Loader2,
  Mail,
  Play,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  UploadCloud,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react'
import { Card } from '../ui/Card'
import { BtnAcao } from '@/components/BtnAcao'
import { useAuth } from '@/lib/auth'
import { useSettings } from '../providers/SettingsProvider'
import { toast } from 'sonner'
import {
  DEFAULT_BACKUP_PREFERENCES,
  normalizeBackupPreferences,
  toRequestOptions,
  type BackupFrequency,
  type BackupPreferences,
} from '@/lib/backup-preferences'

type TabId = 'visao' | 'backup' | 'agendamento' | 'destinos' | 'historico' | 'restore'

type HistoryItem = {
  id?: string | number
  file_name?: string | null
  status?: string | null
  message?: string | null
  created_at?: string | null
  environment?: string | null
  organization_id?: string | null
  size_bytes?: number | null
  sha256?: string | null
  integrity_verified?: boolean | null
  destinations?: string[] | null
  type?: string | null
  mode?: string | null
  drive_link?: string | null
  storage_files?: number | null
  storage_bytes?: number | null
}

type BackupProgress = {
  stage?: string
  percent?: number
  detail?: string
  updated_at?: string
}

type BackupRequestState = {
  status?: 'pending' | 'running' | 'done' | 'error'
  requested_at?: string
  started_at?: string
  finished_at?: string
  message?: string
  file_name?: string | null
  drive_link?: string | null
  complete?: boolean
  integrity_verified?: boolean
  drive_verified?: boolean
  md5_failed?: number
  mode?: string
  attempts?: number
  warnings?: string[]
  progress?: BackupProgress
}

type AgentState = {
  online: boolean
  hostname?: string | null
  last_seen?: string | null
  version?: string | null
  local_backup?: {
    folder?: string | null
    file?: string | null
    size?: number | null
    free_bytes?: number | null
    updated_at?: string | null
  } | null
}

type KitRequestState = {
  status?: 'pending' | 'running' | 'done' | 'error'
  source_file?: string | null
  requested_at?: string
  finished_at?: string
  message?: string | null
  kit_name?: string | null
  kit_link?: string | null
  size_bytes?: number | null
  error?: string | null
}

type DriveState = {
  connected: boolean
  email?: string | null
  needsReconnect?: boolean
  error?: string | null
  folder?: string
  folder_id?: string | null
}

type ScheduleRule = {
  id?: number | string
  days?: string[]
  time?: string
  frequency?: string
  cron?: string
}

const STAGES = [
  { id: 'prep', label: 'Conexão' },
  { id: 'dump', label: 'Dump do banco' },
  { id: 'storage', label: 'Storage' },
  { id: 'integrity', label: 'Integridade' },
  { id: 'upload', label: 'Google Drive' },
  { id: 'done', label: 'Concluído' },
] as const

const STAGE_LABELS: Record<string, string> = {
  queued: 'Na fila',
  prep: 'Preparando',
  dump: 'Dump do banco',
  storage: 'Storage',
  integrity: 'Integridade',
  upload: 'Google Drive',
  done: 'Concluído',
  error: 'Erro',
}

const MODE_LABELS: Record<string, string> = {
  completo: 'Completo',
  banco: 'Somente banco',
  storage: 'Somente Storage',
}

const TYPE_LABELS: Record<string, string> = {
  manual: 'Manual',
  auto: 'Automático',
  scheduled: 'Automático',
}

function fmtBytes(n?: number | null) {
  if (!n || n <= 0) return '-'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = n
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`
}

function fmtDate(value?: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString('pt-BR')
}

function fmtTime(value?: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleTimeString('pt-BR')
}

function relative(value?: string | null) {
  if (!value) return ''
  const diff = Date.now() - Date.parse(value)
  if (!Number.isFinite(diff) || diff < 0) return ''
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'agora'
  if (minutes < 60) return `${minutes} min atrás`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h atrás`
  const days = Math.floor(hours / 24)
  return `${days} d atrás`
}

function cronFor(frequency: BackupFrequency, time: string) {
  const [rawHour, rawMinute] = time.split(':').map(Number)
  const hour = Number.isFinite(rawHour) ? rawHour : 2
  const minute = Number.isFinite(rawMinute) ? rawMinute : 0
  const pad = (n: number) => String(n).padStart(2, '0')
  if (frequency === '12h') return `${pad(minute)} ${hour},${pad((hour + 12) % 24)} * * *`
  if (frequency === 'semanal') return `${pad(minute)} ${hour} * * 1`
  if (frequency === 'mensal') return `${pad(minute)} ${hour} 1 * *`
  return `${pad(minute)} ${hour} * * *`
}

function nextRunLabel(frequency: BackupFrequency, time: string) {
  const [rawHour, rawMinute] = time.split(':').map(Number)
  const hour = Number.isFinite(rawHour) ? rawHour : 2
  const minute = Number.isFinite(rawMinute) ? rawMinute : 0
  const now = new Date()

  const at = (dayOffset = 0, h = hour) => {
    const d = new Date(now)
    d.setDate(d.getDate() + dayOffset)
    d.setHours(h, minute, 0, 0)
    return d
  }

  let next: Date
  if (frequency === '12h') {
    const secondHour = (hour + 12) % 24
    const options = [at(0, hour), at(0, secondHour), at(1, hour), at(1, secondHour)]
      .filter((d) => d > now)
      .sort((a, b) => a.getTime() - b.getTime())
    next = options[0] || at(1, hour)
  } else if (frequency === 'semanal') {
    const base = at(0)
    const diff = (1 - base.getDay() + 7) % 7
    base.setDate(base.getDate() + (diff === 0 && base <= now ? 7 : diff))
    next = base
  } else if (frequency === 'mensal') {
    const base = new Date(now.getFullYear(), now.getMonth(), 1, hour, minute, 0, 0)
    if (base <= now) base.setMonth(base.getMonth() + 1)
    next = base
  } else {
    const base = at(0)
    next = base <= now ? at(1) : base
  }

  return next.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function retentionLabel(retention: BackupPreferences['retention']) {
  if (retention === 'gfs') return '7 diários + 4 semanais + 12 mensais'
  if (retention === '30d') return '30 dias corridos'
  if (retention === '90d') return '90 dias corridos'
  return '365 dias corridos'
}

function stageTone(stage?: string, id?: string) {
  if (!stage || !id) return 'pending'
  const order = ['prep', 'dump', 'storage', 'integrity', 'upload', 'done']
  const current = order.indexOf(stage)
  const position = order.indexOf(id)
  if (stage === 'done') return 'done'
  if (stage === 'error') return position <= 1 ? 'done' : 'pending'
  if (current < 0) return 'pending'
  if (position < current) return 'done'
  if (position === current) return 'active'
  return 'pending'
}

function Pill({
  tone,
  children,
}: {
  tone: 'emerald' | 'red' | 'amber' | 'slate' | 'indigo' | 'orange'
  children: React.ReactNode
}) {
  const tones: Record<string, string> = {
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    red: 'bg-red-50 text-red-700 border-red-100',
    amber: 'bg-amber-50 text-amber-800 border-amber-100',
    slate: 'bg-slate-100 text-slate-600 border-slate-200',
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-100',
    orange: 'bg-orange-50 text-orange-700 border-orange-100',
  }
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  )
}

export function BackupCenterTab() {
  const { settings, updateSetting, refreshSettings } = useSettings()
  const { can } = useAuth()
  const canManage = can('settings.update') || can('backup.create')
  const canRestore = can('backup.restore') || can('settings.update')

  const [tab, setTab] = useState<TabId>('visao')
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'todos' | 'success' | 'error'>('todos')
  const [typeFilter, setTypeFilter] = useState<'todos' | 'manual' | 'auto'>('todos')

  const [drive, setDrive] = useState<DriveState | null>(null)
  const [driveChecking, setDriveChecking] = useState(false)
  const [testingDrive, setTestingDrive] = useState(false)
  const [repairingDrive, setRepairingDrive] = useState(false)
  const [driveTestAt, setDriveTestAt] = useState<string | null>(null)

  const [request, setRequest] = useState<BackupRequestState | null>(null)
  const [agent, setAgent] = useState<AgentState | null>(null)
  const [requesting, setRequesting] = useState(false)
  const [showProgress, setShowProgress] = useState(false)
  const [progressLog, setProgressLog] = useState<string[]>([])
  const lastProgressRef = useRef('')

  const [kit, setKit] = useState<KitRequestState | null>(null)
  const [kitLoading, setKitLoading] = useState(false)
  const [kitSource, setKitSource] = useState('')

  const [prefs, setPrefs] = useState<BackupPreferences>(() =>
    normalizeBackupPreferences(settings.backup_preferences)
  )
  const prefsRef = useRef(prefs)
  const [savingPrefs, setSavingPrefs] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [emailDraft, setEmailDraft] = useState(prefs.alert_email)

  const [restoreFile, setRestoreFile] = useState<File | null>(null)
  const [restoreLoading, setRestoreLoading] = useState(false)

  const schedules = (settings.backup_schedules || []) as ScheduleRule[]
  const backupStatus = (settings.backup_status || {}) as any
  const prefsPersisted = Boolean(settings.backup_preferences)
  // Regras antigas (days + time) continuam no agente enquanto as preferencias
  // novas nao forem salvas. A UI nao deve fingir uma unica agenda.
  const legacyScheduleCount = !prefsPersisted ? schedules.length : 0

  useEffect(() => {
    const next = normalizeBackupPreferences(settings.backup_preferences)
    // Mantem compatibilidade com regras antigas de backup_schedules.
    if (!settings.backup_preferences && schedules.length > 0) {
      next.schedule_enabled = true
      if (schedules[0]?.time) next.time = schedules[0].time
    }
    prefsRef.current = next
    setPrefs(next)
    setEmailDraft(next.alert_email)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.backup_preferences, settings.backup_schedules])

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true)
    try {
      const res = await fetch('/api/backup/history', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Falha ao carregar histórico')
      setHistory(Array.isArray(data.items) ? data.items : [])
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao carregar histórico')
      setHistory([])
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  const loadDrive = useCallback(async () => {
    setDriveChecking(true)
    try {
      const res = await fetch('/api/backup/google/status', { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      setDrive({
        connected: Boolean(data.connected),
        email: data.email || '',
        needsReconnect: Boolean(data.needsReconnect),
        error: data.error || null,
        folder: data.folder || '',
        folder_id: data.folder_id || null,
      })
    } catch {
      // mantem o ultimo estado conhecido
    } finally {
      setDriveChecking(false)
    }
  }, [])

  const loadRequest = useCallback(async () => {
    try {
      const res = await fetch('/api/backup/request', { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      setRequest(data.request || null)
      setAgent(data.agent || null)
    } catch {
      // silencioso
    }
  }, [])

  const loadKit = useCallback(async () => {
    try {
      const res = await fetch('/api/backup/kit', { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      setKit(data.request || null)
    } catch {
      // silencioso
    }
  }, [])

  useEffect(() => {
    void loadHistory()
    void loadDrive()
    void loadRequest()
    void loadKit()
  }, [loadHistory, loadDrive, loadRequest, loadKit])

  useEffect(() => {
    if (request?.status !== 'pending' && request?.status !== 'running') return
    setShowProgress(true)
    const timer = setInterval(() => void loadRequest(), 3000)
    return () => clearInterval(timer)
  }, [request?.status, loadRequest])

  useEffect(() => {
    if (kit?.status !== 'pending' && kit?.status !== 'running') return
    const timer = setInterval(() => void loadKit(), 5000)
    return () => clearInterval(timer)
  }, [kit?.status, loadKit])

  useEffect(() => {
    if (request?.status !== 'done' && request?.status !== 'error') return
    void refreshSettings()
    void loadHistory()
    void loadDrive()
    void loadKit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.status])

  useEffect(() => {
    const progress = request?.progress
    if (!progress) return
    const key = `${progress.stage}|${progress.percent}|${progress.detail}|${progress.updated_at}`
    if (key === lastProgressRef.current) return
    lastProgressRef.current = key
    const line = `[${fmtTime(progress.updated_at || new Date().toISOString())}] ${
      STAGE_LABELS[progress.stage || ''] || progress.stage || 'Etapa'
    } · ${Math.round(Number(progress.percent) || 0)}%${
      progress.detail ? ` · ${progress.detail}` : ''
    }`
    setProgressLog((prev) => [...prev.slice(-40), line])
  }, [request?.progress])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const oauth = params.get('backup_oauth')
    if (oauth === 'success') {
      toast.success(`Google Drive conectado: ${params.get('email') || ''}`)
      void refreshSettings()
      void loadDrive()
    }
    if (oauth === 'error') {
      toast.error(`Falha ao conectar Google Drive: ${params.get('msg') || ''}`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const persistPrefs = useCallback(
    async (next: BackupPreferences) => {
      prefsRef.current = next
      setPrefs(next)
      setSavingPrefs(true)
      try {
        await updateSetting('backup_preferences', {
          ...next,
          updated_at: new Date().toISOString(),
        })
        setSavedFlash(true)
        if (savedTimer.current) clearTimeout(savedTimer.current)
        savedTimer.current = setTimeout(() => setSavedFlash(false), 1800)
      } catch (error: any) {
        toast.error(error?.message || 'Falha ao salvar as preferências')
      } finally {
        setSavingPrefs(false)
      }
    },
    [updateSetting]
  )

  const setPref = (patch: Partial<BackupPreferences>) => {
    const next = normalizeBackupPreferences({ ...prefsRef.current, ...patch })
    void persistPrefs(next)
  }

  const applySchedule = useCallback(
    async (next: BackupPreferences) => {
      const list = next.schedule_enabled
        ? [
            {
              id: 1,
              frequency: next.frequency,
              time: next.time,
              cron: cronFor(next.frequency, next.time),
            },
          ]
        : []
      await updateSetting('backup_schedules', list)
    },
    [updateSetting]
  )

  const setSchedulePref = async (patch: Partial<BackupPreferences>) => {
    const next = normalizeBackupPreferences({ ...prefsRef.current, ...patch })
    await persistPrefs(next)
    try {
      await applySchedule(next)
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao salvar o agendamento')
    }
  }

  const requestBackup = async () => {
    if (!canManage) return
    setRequesting(true)
    setShowProgress(true)
    setProgressLog([])
    lastProgressRef.current = ''
    try {
      const res = await fetch('/api/backup/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ options: toRequestOptions(prefsRef.current) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Falha ao solicitar o backup')
      setRequest(data.request || null)
      toast.success(
        data.already_queued
          ? 'Já existe um backup na fila do agente local.'
          : 'Backup solicitado. O agente local vai executar o pg_dump real.'
      )
      await loadRequest()
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao solicitar o backup')
    } finally {
      setRequesting(false)
    }
  }

  const generateKit = async (source?: string) => {
    if (!canManage) return
    setKitLoading(true)
    try {
      const file = source || kitSource || lastSuccess?.file_name || ''
      const res = await fetch('/api/backup/kit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(file ? { file_name: file } : {}),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Falha ao solicitar o kit')
      setKit(data.request || null)
      toast.success(
        data.already_queued
          ? 'Já existe um kit na fila do agente local.'
          : 'Kit solicitado. O agente vai gerar o .zip e enviar ao Drive.'
      )
      await loadKit()
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao solicitar o kit portátil')
    } finally {
      setKitLoading(false)
    }
  }

  const connectDrive = async () => {
    try {
      const res = await fetch('/api/backup/google/auth-url')
      const data = await res.json()
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Configure as credenciais do Google no servidor.')
      }
      window.location.href = data.url
    } catch (error: any) {
      toast.error(error?.message || 'Não foi possível conectar o Google Drive.')
    }
  }

  const testDrive = async () => {
    setTestingDrive(true)
    try {
      const res = await fetch('/api/backup/google/test', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) throw new Error(data.error || 'Falha no teste de envio')
      setDriveTestAt(new Date().toISOString())
      toast.success(`Teste OK: arquivo gravado e removido em ${data.folder}.`)
      await loadDrive()
    } catch (error: any) {
      toast.error(error?.message || 'Falha no teste do Google Drive')
    } finally {
      setTestingDrive(false)
    }
  }

  const repairDrive = async () => {
    setRepairingDrive(true)
    try {
      const res = await fetch('/api/backup/google/repair', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Falha ao consolidar as pastas')
      toast.success(
        `Pastas consolidadas: ${data.mergedFiles || 0} arquivo(s) movido(s), ${
          data.trashedFolders || 0
        } pasta(s) removida(s).`
      )
      await loadDrive()
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao corrigir as pastas do Drive')
    } finally {
      setRepairingDrive(false)
    }
  }

  const runRestore = async () => {
    if (!restoreFile) {
      toast.error('Selecione um arquivo de backup.')
      return
    }
    if (
      !window.confirm(
        'Restaurar backup pode sobrescrever dados. Faça um backup atual antes. Deseja continuar?'
      )
    ) {
      return
    }
    setRestoreLoading(true)
    try {
      const form = new FormData()
      form.append('file', restoreFile)
      const res = await fetch('/api/backup/restore', { method: 'POST', body: form })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Falha na restauração')
      toast.success('Restauração concluída.')
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao restaurar')
    } finally {
      setRestoreLoading(false)
    }
  }

  const filteredHistory = useMemo(() => {
    return history.filter((item) => {
      const status = String(item.status || '').toLowerCase()
      if (statusFilter === 'success' && status !== 'success') return false
      if (statusFilter === 'error' && status === 'success') return false
      if (typeFilter !== 'todos') {
        const type = String(item.type || '').toLowerCase()
        if (typeFilter === 'manual' && type !== 'manual') return false
        if (typeFilter === 'auto' && type !== 'auto' && type !== 'scheduled') return false
      }
      return true
    })
  }, [history, statusFilter, typeFilter])

  const lastSuccess = useMemo(
    () => history.find((item) => item.status === 'success') || null,
    [history]
  )
  const agentOnline = Boolean(agent?.online)
  const localCopy = agent?.local_backup || backupStatus?.local_copy || null

  const warnings: string[] = useMemo(() => {
    const list = request?.warnings || backupStatus?.warnings || []
    return Array.isArray(list) ? list.map(String) : []
  }, [request?.warnings, backupStatus?.warnings])

  const storageWarnings = warnings.filter((item) =>
    /storage|NoSuchKey|missing|ausente|orfao|órfão/i.test(item)
  )

  const integrityOk =
    request?.integrity_verified === true ||
    lastSuccess?.integrity_verified === true ||
    backupStatus?.integrity_verified === true

  const heroFile = request?.file_name || lastSuccess?.file_name || backupStatus?.file_name || null
  const heroDate = request?.finished_at || lastSuccess?.created_at || backupStatus?.last_backup_date || null
  const heroSize = lastSuccess?.size_bytes || backupStatus?.size_bytes || null
  const heroStorage = lastSuccess?.storage_bytes || backupStatus?.storage_bytes || null
  const heroDestinations =
    (Array.isArray(lastSuccess?.destinations) && lastSuccess?.destinations) ||
    (Array.isArray(backupStatus?.destinations) && backupStatus?.destinations) ||
    []

  const progressPercent =
    request?.status === 'done'
      ? 100
      : Math.min(99, Math.max(0, Math.round(Number(request?.progress?.percent) || 0)))
  const activeStage =
    request?.status === 'done'
      ? 'done'
      : request?.status === 'error'
        ? 'error'
        : request?.progress?.stage || 'queued'

  const folderUrl = drive?.folder_id
    ? `https://drive.google.com/drive/folders/${drive.folder_id}`
    : drive?.folder
      ? `https://drive.google.com/drive/search?q=${encodeURIComponent(drive.folder)}`
      : null

  const exportCsv = () => {
    const header = [
      'arquivo',
      'data',
      'status',
      'tipo',
      'modo',
      'tamanho_bytes',
      'integridade',
      'destinos',
      'drive_link',
      'mensagem',
    ]
    const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`
    const lines = [header.join(';')]
    for (const item of filteredHistory) {
      lines.push(
        [
          item.file_name || '',
          item.created_at ? new Date(item.created_at).toLocaleString('pt-BR') : '',
          item.status || '',
          item.type || '',
          item.mode || '',
          item.size_bytes ?? '',
          item.integrity_verified ? 'verificada' : item.sha256 ? 'sha256' : 'pendente',
          Array.isArray(item.destinations) ? item.destinations.join(' + ') : '',
          item.drive_link || '',
          item.message || '',
        ]
          .map(escape)
          .join(';')
      )
    }
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `historico-backups-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  const tabs: Array<{ id: TabId; label: string; icon: typeof ShieldCheck }> = [
    { id: 'visao', label: 'Visão geral', icon: ShieldCheck },
    { id: 'backup', label: 'Backup', icon: Download },
    { id: 'agendamento', label: 'Agendamento', icon: CalendarClock },
    { id: 'destinos', label: 'Destinos', icon: Cloud },
    { id: 'historico', label: 'Histórico', icon: History },
    { id: 'restore', label: 'Restore', icon: UploadCloud },
  ]

  const renderProgress = () => {
    if (!showProgress || !request) return null
    const isError = request.status === 'error'
    const isDone = request.status === 'done'
    return (
      <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between mb-2">
          <div className="font-semibold text-sm text-slate-900">
            {isDone
              ? 'Backup concluído'
              : isError
                ? 'Backup interrompido'
                : 'Backup em andamento'}
          </div>
          <div
            className={`text-sm font-black ${
              isError ? 'text-red-600' : isDone ? 'text-emerald-600' : 'text-indigo-600'
            }`}
          >
            {progressPercent}%
          </div>
        </div>
        <div className="h-3 bg-slate-200 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isError ? 'bg-red-500' : isDone ? 'bg-emerald-500' : 'bg-indigo-500'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <div className="flex items-center justify-between mt-2 text-xs text-slate-500">
          <span>
            {STAGE_LABELS[activeStage] || activeStage}
            {request.message ? ` · ${request.message}` : ''}
          </span>
          <span className="font-mono">{request.progress?.detail || ''}</span>
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
          {STAGES.map((stage) => {
            const tone = stageTone(activeStage, stage.id)
            return (
              <div key={stage.id} className="flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    tone === 'done'
                      ? 'bg-emerald-500'
                      : tone === 'active'
                        ? 'bg-indigo-500 ring-4 ring-indigo-100'
                        : 'bg-slate-300'
                  }`}
                />
                <span
                  className={`font-semibold ${
                    tone === 'pending' ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  {stage.label}
                </span>
              </div>
            )
          })}
        </div>

        {progressLog.length > 0 && (
          <div className="mt-3 p-2 rounded-lg bg-slate-900 text-slate-200 text-[11px] font-mono h-20 overflow-y-auto">
            {progressLog.map((line, index) => (
              <div key={`${line}-${index}`}>{line}</div>
            ))}
          </div>
        )}

        {isDone && (
          <div className="mt-3 p-3 rounded-lg bg-emerald-50 text-emerald-800 text-sm font-semibold">
            ✓ Backup concluído aos 100%
            {request.integrity_verified ? ', integridade verificada' : ''}
            {request.drive_link ? ' e enviado ao Drive' : ''}.
          </div>
        )}
        {isError && (
          <div className="mt-3 p-3 rounded-lg bg-red-50 text-red-800 text-sm font-semibold">
            ✕ {request.message || 'Backup interrompido. O erro fica registrado no histórico.'}
          </div>
        )}
        {request.status === 'pending' && (
          <div className="mt-3 text-xs text-amber-700">
            Aguardando o agente local. A execução acontece na máquina do cliente.
          </div>
        )}
      </div>
    )
  }

  const renderLatestTable = (limit = 5) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wide">
          <tr>
            <th className="px-3 py-2 text-left">Arquivo</th>
            <th className="px-3 py-2 text-left">Tipo</th>
            <th className="px-3 py-2 text-left">Tamanho</th>
            <th className="px-3 py-2 text-left">Integridade</th>
            <th className="px-3 py-2 text-left">Destinos</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {history.slice(0, limit).map((item, index) => (
            <tr key={item.id || `${item.file_name}-${index}`}>
              <td className="px-3 py-2 font-mono text-xs">{item.file_name || '-'}</td>
              <td className="px-3 py-2">
                <Pill tone={item.type === 'manual' ? 'slate' : 'indigo'}>
                  {TYPE_LABELS[String(item.type || '').toLowerCase()] || item.type || '-'}
                </Pill>
              </td>
              <td className="px-3 py-2">{fmtBytes(item.size_bytes)}</td>
              <td className="px-3 py-2">
                {item.integrity_verified ? (
                  <span className="text-emerald-700 font-semibold">SHA-256 OK</span>
                ) : item.sha256 ? (
                  <span className="text-slate-600">SHA-256</span>
                ) : (
                  <span className="text-slate-400">-</span>
                )}
              </td>
              <td className="px-3 py-2 text-xs">
                {Array.isArray(item.destinations) && item.destinations.length
                  ? item.destinations
                      .map((d) => (d === 'google_drive' ? 'Drive' : d === 'local' ? 'Local' : d))
                      .join(' + ')
                  : '-'}
              </td>
            </tr>
          ))}
          {history.length === 0 && (
            <tr>
              <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                {historyLoading
                  ? 'Carregando...'
                  : 'Nenhum backup registrado ainda. Solicite o primeiro backup.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      <div className="grid md:grid-cols-4 gap-4">
        <div className="md:col-span-2 rounded-2xl p-5 bg-slate-900 text-white relative overflow-hidden">
          <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-emerald-500/20" />
          <div className="absolute right-20 -bottom-16 w-40 h-40 rounded-full bg-indigo-500/20" />
          <div className="relative">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span
                className={`w-2.5 h-2.5 rounded-full animate-pulse ${
                  agentOnline ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <span className={agentOnline ? 'text-emerald-300' : 'text-amber-300'}>
                {agentOnline ? 'Proteção ativa · agente online' : 'Aguardando o agente local'}
              </span>
            </div>
            <div className="mt-3 text-2xl font-bold">Último backup completo</div>
            <div className="text-slate-300 mt-1">
              {heroDate ? `${fmtDate(heroDate)}${heroFile ? ` · ${heroFile}` : ''}` : 'Nenhum backup realizado ainda'}
            </div>
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div className="bg-white/10 rounded-xl p-3">
                <div className="text-slate-400 text-xs">Banco</div>
                <div className="font-semibold">{fmtBytes(heroSize)}</div>
              </div>
              <div className="bg-white/10 rounded-xl p-3">
                <div className="text-slate-400 text-xs">Storage</div>
                <div className="font-semibold">{fmtBytes(heroStorage)}</div>
              </div>
              <div className="bg-white/10 rounded-xl p-3">
                <div className="text-slate-400 text-xs">Integridade</div>
                <div className={`font-semibold ${integrityOk ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {integrityOk ? 'Verificada' : 'Pendente'}
                </div>
              </div>
              <div className="bg-white/10 rounded-xl p-3">
                <div className="text-slate-400 text-xs">Destinos</div>
                <div className="font-semibold">
                  {heroDestinations.length
                    ? heroDestinations
                        .map((d: string) =>
                          d === 'google_drive' ? 'Drive' : d === 'local' ? 'Local' : d
                        )
                        .join(' + ')
                    : 'Local'}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl p-5 bg-white border border-slate-200">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">
            Próximo agendado
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900">
            {legacyScheduleCount > 0
              ? `${legacyScheduleCount} regras`
              : prefs.schedule_enabled
                ? nextRunLabel(prefs.frequency, prefs.time)
                : 'Desligado'}
          </div>
          <div className="text-sm text-slate-500 mt-1">
            {legacyScheduleCount > 0
              ? 'Agenda antiga ativa no agente'
              : prefs.schedule_enabled
                ? `${MODE_LABELS[prefs.mode]} · automático`
                : 'Ative na aba Agendamento'}
          </div>
          <div
            className={`mt-4 flex items-center gap-2 text-xs rounded-lg px-3 py-2 font-semibold ${
              prefsPersisted
                ? 'text-emerald-700 bg-emerald-50'
                : 'text-slate-600 bg-slate-100'
            }`}
          >
            <CheckCircle2 size={14} />{' '}
            {prefsPersisted ? 'Preferências salvas' : 'Padrões em uso'}
          </div>
        </div>

        <div className="rounded-2xl p-5 bg-white border border-slate-200">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">
            Retenção inteligente
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900">
            {prefs.retention === 'gfs' ? '7 + 4 + 12' : `${prefs.retention.replace('d', '')} dias`}
          </div>
          <div className="text-sm text-slate-500 mt-1">
            {retentionLabel(prefs.retention)}
          </div>
          <div className="mt-3 h-2 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full w-[46%] bg-indigo-500 rounded-full" />
          </div>
          <div className="text-xs text-slate-400 mt-1">{history.length} backups no catálogo</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`px-4 py-2 rounded-xl text-sm font-semibold border transition ${
                tab === item.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Icon size={15} />
                {item.label}
              </span>
            </button>
          )
        })}
      </div>

      {tab === 'visao' && (
        <div className="space-y-4">
          <div className="grid lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-2xl bg-white border border-slate-200 p-5">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-bold text-lg text-slate-900">Backup em 1 clique</h2>
                  <p className="text-sm text-slate-500">
                    O pedido vai para a fila e o agente local executa na máquina do cliente.
                  </p>
                </div>
                <Pill tone="orange">
                  <RotateCw size={11} /> Progresso real
                </Pill>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="grid sm:grid-cols-2 gap-3 text-sm">
                  <label className="flex items-start gap-3 p-3 rounded-lg bg-white border border-slate-200">
                    <input type="checkbox" checked disabled className="mt-1 accent-emerald-600" />
                    <div>
                      <div className="font-semibold">Banco completo</div>
                      <div className="text-slate-500 text-xs">
                        Schema, dados, funções, triggers, views e RLS
                      </div>
                    </div>
                  </label>
                  <label className="flex items-start gap-3 p-3 rounded-lg bg-white border border-slate-200">
                    <input
                      type="checkbox"
                      checked={prefs.include_storage}
                      disabled={prefs.mode === 'banco'}
                      onChange={(event) => setPref({ include_storage: event.target.checked })}
                      className="mt-1 accent-emerald-600"
                    />
                    <div>
                      <div className="font-semibold">Incluir Storage</div>
                      <div className="text-slate-500 text-xs">
                        ZIP dos buckets de documentos/templates
                      </div>
                    </div>
                  </label>
                  <label className="flex items-start gap-3 p-3 rounded-lg bg-white border border-slate-200">
                    <input
                      type="checkbox"
                      checked={prefs.upload_drive}
                      onChange={(event) => setPref({ upload_drive: event.target.checked })}
                      className="mt-1 accent-emerald-600"
                    />
                    <div>
                      <div className="font-semibold">Enviar ao Google Drive</div>
                      <div className="text-slate-500 text-xs">InoveJuris/Backups</div>
                    </div>
                  </label>
                  <label className="flex items-start gap-3 p-3 rounded-lg bg-white border border-slate-200">
                    <input type="checkbox" checked disabled className="mt-1 accent-emerald-600" />
                    <div>
                      <div className="font-semibold">Verificar integridade</div>
                      <div className="text-slate-500 text-xs">SHA-256 + leitura do dump + ZIP</div>
                    </div>
                  </label>
                </div>

                <div className="mt-3 text-xs text-slate-500 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Estas escolhas ficam salvas e valem também para os backups agendados.
                </div>

                <div className="mt-4 flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
                  <div className="text-xs text-slate-500">
                    Padrão: <span className="font-mono text-slate-700">backup-DD-MM-AAAA-HH-mm-completo.dump</span>
                  </div>
                  <button
                    onClick={requestBackup}
                    disabled={!canManage || requesting || request?.status === 'pending' || request?.status === 'running'}
                    className="px-5 py-3 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 shadow-lg shadow-emerald-600/20 disabled:opacity-50 inline-flex items-center gap-2"
                  >
                    {requesting || request?.status === 'pending' || request?.status === 'running' ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Play size={16} />
                    )}
                    Solicitar backup completo
                  </button>
                </div>
              </div>

              <div className="mt-3 text-[11px] text-slate-500 leading-relaxed">
                <b>Como o progresso é real:</b> o agente grava em{' '}
                <span className="font-mono bg-slate-100 px-1 rounded">backup_request.progress</span>{' '}
                a etapa, o percentual e os bytes. O dump avança conforme o arquivo é escrito, o
                Storage por arquivo e o upload por bytes enviados. A barra só chega a 100% quando o
                status final é <span className="font-mono bg-slate-100 px-1 rounded">done</span>.
              </div>

              {renderProgress()}
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <h2 className="font-bold text-lg mb-4 text-slate-900">Saúde da proteção</h2>
              <div className="space-y-3">
                <div
                  className={`flex items-center justify-between p-3 rounded-xl border ${
                    agentOnline
                      ? 'bg-emerald-50 border-emerald-100'
                      : 'bg-amber-50 border-amber-100'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-sm flex items-center gap-1.5">
                      {agentOnline ? <Wifi size={14} /> : <WifiOff size={14} />} Agente local
                    </div>
                    <div className="text-xs text-slate-500">
                      {agentOnline
                        ? `${agent?.hostname || 'máquina do cliente'} · ${
                            relative(agent?.last_seen) || 'sinal recente'
                          }`
                        : 'offline ou ainda não conectado'}
                    </div>
                  </div>
                  <span className={`font-bold text-sm ${agentOnline ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {agentOnline ? 'OK' : 'Aviso'}
                  </span>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <div className="font-semibold text-sm">Integridade</div>
                    <div className="text-xs text-slate-500">SHA-256 + leitura do arquivo</div>
                  </div>
                  <span className={`font-bold text-sm ${integrityOk ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {integrityOk ? 'OK' : 'Pendente'}
                  </span>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <div className="font-semibold text-sm">Google Drive</div>
                    <div className="text-xs text-slate-500 truncate max-w-[180px]">
                      {drive?.connected ? drive?.folder || 'InoveJuris/Backups' : 'não conectado'}
                    </div>
                  </div>
                  <span className={`font-bold text-sm ${drive?.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {drive?.connected ? 'OK' : 'Aviso'}
                  </span>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <div className="font-semibold text-sm">Cópia local</div>
                    <div className="text-xs text-slate-500 truncate max-w-[180px]">
                      {localCopy?.file ? `${localCopy.file} · ${fmtBytes(localCopy.size)}` : 'aguardando agente'}
                    </div>
                  </div>
                  <span className={`font-bold text-sm ${localCopy?.file ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {localCopy?.file ? 'OK' : '-'}
                  </span>
                </div>

                {storageWarnings.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-100">
                    <div className="font-semibold text-sm text-amber-800 flex items-center gap-1.5">
                      <AlertTriangle size={14} /> Avisos do Storage
                    </div>
                    <div className="text-xs text-amber-700 mt-1 space-y-0.5">
                      {storageWarnings.slice(0, 3).map((warning, index) => (
                        <div key={index} className="truncate">
                          {warning}
                        </div>
                      ))}
                      {storageWarnings.length > 3 && <div>+{storageWarnings.length - 3} aviso(s)</div>}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-4 p-3 rounded-xl bg-slate-900 text-white text-sm">
                <div className="font-semibold">Preferências salvas</div>
                <div className="text-slate-300 text-xs mt-1">
                  {MODE_LABELS[prefs.mode]} · Drive {prefs.upload_drive ? 'ligado' : 'desligado'} ·
                  integridade sempre · {prefs.email_on_failure ? 'alerta em falha' : 'sem alerta'} ·{' '}
                  {prefs.retry_failures ? `${prefs.retry_limit} tentativas` : 'sem re-tentativa'}.
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="font-bold text-lg text-slate-900">Últimos backups</h2>
                <p className="text-sm text-slate-500">Catálogo com integridade, tamanho e destinos.</p>
              </div>
              <button
                onClick={() => setTab('historico')}
                className="text-sm font-semibold text-indigo-600 hover:underline"
              >
                Ver todos
              </button>
            </div>
            {renderLatestTable(5)}
          </div>
        </div>
      )}

      {tab === 'backup' && (
        <div className="space-y-4">
          <div className="grid lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-2xl bg-white border border-slate-200 p-5">
              <div className="flex items-center justify-between mb-1">
                <h2 className="font-bold text-lg text-slate-900">Backup sob demanda</h2>
                <span
                  className={`text-xs font-semibold transition-opacity ${
                    savingPrefs
                      ? 'text-slate-500 opacity-100'
                      : savedFlash
                        ? 'text-emerald-700 opacity-100'
                        : 'opacity-0'
                  }`}
                >
                  {savingPrefs ? 'Salvando...' : '✓ Preferências salvas'}
                </span>
              </div>
              <p className="text-sm text-slate-500 mb-4">
                O pedido vai para a fila e o agente local executa. O que você marcar aqui fica salvo
                para o próximo backup.
              </p>

              <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">
                O que incluir
              </div>
              <div className="space-y-2">
                {[
                  ['completo', 'Completo (recomendado)', 'Banco + Storage + manifesto + envio ao Drive.'],
                  ['banco', 'Somente banco', 'Ideal para backup rápido; não inclui arquivos do Storage.'],
                  ['storage', 'Somente Storage', 'ZIP dos buckets, sem dump do banco.'],
                ].map(([mode, label, description]) => (
                  <label
                    key={mode}
                    className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer ${
                      prefs.mode === mode
                        ? 'border-emerald-300 bg-emerald-50/40'
                        : 'border-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="backup-mode"
                      value={mode}
                      checked={prefs.mode === mode}
                      onChange={() =>
                        setPref({
                          mode: mode as BackupPreferences['mode'],
                          include_storage: mode !== 'banco',
                        })
                      }
                      className="mt-1 accent-emerald-600"
                    />
                    <div>
                      <div className="font-semibold text-slate-900">{label}</div>
                      <div className="text-sm text-slate-500">{description}</div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mt-4 mb-2">
                Opções
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-2 text-sm font-semibold p-3 rounded-xl border border-slate-200">
                  <input
                    type="checkbox"
                    checked={prefs.upload_drive}
                    onChange={(event) => setPref({ upload_drive: event.target.checked })}
                    className="accent-emerald-600"
                  />
                  Enviar ao Google Drive
                </label>
                <label className="flex items-center gap-2 text-sm font-semibold p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <input type="checkbox" checked disabled className="accent-emerald-600" />
                  Verificar integridade (sempre)
                </label>
                <label className="flex items-center gap-2 text-sm font-semibold p-3 rounded-xl border border-slate-200">
                  <input
                    type="checkbox"
                    checked={prefs.email_on_failure}
                    onChange={(event) => setPref({ email_on_failure: event.target.checked })}
                    className="accent-emerald-600"
                  />
                  Avisar por e-mail em falha
                </label>
                <label className="flex items-center gap-2 text-sm font-semibold p-3 rounded-xl border border-slate-200">
                  <input
                    type="checkbox"
                    checked={prefs.retry_failures}
                    onChange={(event) => setPref({ retry_failures: event.target.checked })}
                    className="accent-emerald-600"
                  />
                  Re-tentar falhas
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={prefs.retry_limit}
                    disabled={!prefs.retry_failures}
                    onChange={(event) =>
                      setPref({ retry_limit: Number(event.target.value) || 1 })
                    }
                    className="ml-auto w-16 rounded-lg border border-slate-300 px-2 py-1 text-sm"
                  />
                </label>
              </div>

              <label className="block mt-3">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">
                  E-mail para alertas
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Mail
                      size={15}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="email"
                      value={emailDraft}
                      onChange={(event) => setEmailDraft(event.target.value)}
                      onBlur={() => setPref({ alert_email: emailDraft })}
                      placeholder="vazio = usa o e-mail do SMTP"
                      className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-sm"
                    />
                  </div>
                </div>
              </label>

              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  onClick={requestBackup}
                  disabled={!canManage || requesting || request?.status === 'pending' || request?.status === 'running'}
                  className="px-5 py-3 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {requesting || request?.status === 'pending' || request?.status === 'running' ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Play size={16} />
                  )}
                  Solicitar backup
                </button>
                <button
                  onClick={() => setTab('historico')}
                  className="px-5 py-3 rounded-xl border border-slate-300 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Ver último resultado
                </button>
              </div>

              <div className="mt-4 p-4 rounded-xl bg-indigo-50 border border-indigo-100 text-sm text-indigo-900">
                <b>Fila segura:</b> a UI grava{' '}
                <span className="font-mono bg-white/70 px-1 rounded">backup_request</span> com as
                opções escolhidas; o agente pega em até 30s, executa, reporta o progresso e devolve o
                status. Nenhuma porta precisa ser aberta no cliente.
              </div>

              {renderProgress()}
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl bg-white border border-slate-200 p-5">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-bold text-slate-900">Preferências atuais</h3>
                  <Pill tone={prefsPersisted ? 'emerald' : 'slate'}>
                    {prefsPersisted ? 'Salvas' : 'Padrões'}
                  </Pill>
                </div>
                <ul className="text-sm space-y-2 text-slate-600">
                  <li className="flex justify-between">
                    <span>Modo</span>
                    <b>{MODE_LABELS[prefs.mode]}</b>
                  </li>
                  <li className="flex justify-between">
                    <span>Google Drive</span>
                    <b>{prefs.upload_drive ? 'Ligado' : 'Desligado'}</b>
                  </li>
                  <li className="flex justify-between">
                    <span>Integridade</span>
                    <b>Sempre</b>
                  </li>
                  <li className="flex justify-between">
                    <span>Alerta por e-mail</span>
                    <b>{prefs.email_on_failure ? 'Ligado' : 'Desligado'}</b>
                  </li>
                  <li className="flex justify-between">
                    <span>Re-tentativas</span>
                    <b>{prefs.retry_failures ? prefs.retry_limit : 'Desligado'}</b>
                  </li>
                </ul>
                <p className="text-[11px] text-slate-400 mt-3">
                  Salvas automaticamente no servidor e reaplicadas no próximo backup, inclusive os
                  agendados.
                </p>
              </div>

              <div className="rounded-2xl bg-slate-900 text-white p-5">
                <h3 className="font-bold">O que entra no backup</h3>
                <div className="mt-4 space-y-3 text-sm">
                  <div className="p-3 rounded-xl bg-white/10">
                    <div className="font-semibold">Banco</div>
                    <div className="text-slate-300 text-xs mt-1">
                      pg_dump -Fc, schema, dados, funções, triggers, views, sequences, tipos e RLS.
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/10">
                    <div className="font-semibold">Globais</div>
                    <div className="text-slate-300 text-xs mt-1">
                      Roles/permissões com pg_dumpall --globals-only.
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/10">
                    <div className="font-semibold">Storage</div>
                    <div className="text-slate-300 text-xs mt-1">
                      client_documents, templates, marketing.
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/10">
                    <div className="font-semibold">Manifesto</div>
                    <div className="text-slate-300 text-xs mt-1">
                      Hashes, versões, integridade e avisos.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-orange-200 p-5 ring-1 ring-orange-100">
            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
              <div className="max-w-2xl">
                <div className="flex items-center gap-2 mb-1">
                  <h2 className="font-bold text-lg text-slate-900">Kit portátil de restauração</h2>
                  <Pill tone="orange">Novo</Pill>
                </div>
                <p className="text-sm text-slate-600">
                  Substitui o antigo “Baixar cópia portátil”. Gera <b>um único .zip</b> com tudo o que
                  é preciso para restaurar em outro computador ou levar num pen drive — inclusive o
                  script de restauração e a conferência de hashes.
                </p>
                <div className="mt-3 grid sm:grid-cols-2 gap-2 text-xs">
                  {[
                    ['banco.dump', 'dump completo'],
                    ['globais.sql', 'roles e permissões'],
                    ['storage.zip', 'arquivos dos buckets'],
                    ['manifesto.json', 'hashes e versões'],
                    ['CHECKSUMS.sha256', 'conferência'],
                    ['RESTAURAR.ps1', 'script guiado'],
                  ].map(([name, description]) => (
                    <div
                      key={name}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200"
                    >
                      <b>{name}</b> · {description}
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500 mt-3">
                  <b>Diferença do Drive:</b> o Drive é a cópia de segurança contínua do sistema. O kit
                  portátil é uma <b>exportação avulsa</b> para transporte/restauração offline, gerada
                  a partir de um backup já concluído e verificado.
                </p>
              </div>
              <div className="w-full md:w-72 shrink-0 rounded-xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Backup de origem</div>
                <select
                  value={kitSource}
                  onChange={(event) => setKitSource(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-xs"
                >
                  <option value="">Último backup disponível</option>
                  {history
                    .filter((item) => item.status === 'success' && item.file_name)
                    .slice(0, 15)
                    .map((item, index) => (
                      <option key={`${item.file_name}-${index}`} value={item.file_name || ''}>
                        {item.file_name}
                      </option>
                    ))}
                </select>
                <div className="mt-2 text-xs text-slate-500">Agente executor</div>
                <div className="text-xs font-semibold text-slate-700">
                  {agentOnline ? agent?.hostname || 'online' : 'offline'}
                </div>
                {kit?.status === 'done' && kit.kit_link && (
                  <a
                    href={kit.kit_link}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                  >
                    <ExternalLink size={12} /> Abrir kit no Drive
                  </a>
                )}
                {kit?.status === 'pending' || kit?.status === 'running' ? (
                  <div className="mt-2 text-xs text-amber-700 flex items-center gap-1.5">
                    <Loader2 size={12} className="animate-spin" /> Gerando kit...
                  </div>
                ) : null}
                {kit?.status === 'error' && (
                  <div className="mt-2 text-xs text-red-600">{kit.error || kit.message || 'Falha ao gerar o kit.'}</div>
                )}
                <button
                  onClick={() => generateKit()}
                  disabled={!canManage || kitLoading || kit?.status === 'pending' || kit?.status === 'running'}
                  className="mt-3 w-full px-4 py-3 rounded-xl bg-slate-900 text-white font-bold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  {kitLoading ? <Loader2 size={15} className="animate-spin" /> : <FileArchive size={15} />}
                  Gerar kit (.zip) e enviar ao Drive
                </button>
                <div className="text-[10px] text-slate-400 mt-2 text-center">
                  Download único · funciona offline
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'agendamento' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-5">
            <div>
              <h2 className="font-bold text-lg text-slate-900">Agendamento automático</h2>
              <p className="text-sm text-slate-500">
                Configure uma vez. O agente cuida do resto — com as mesmas preferências salvas.
              </p>
            </div>
            <label className="flex items-center gap-3 cursor-pointer">
              <span className="text-sm font-semibold text-slate-600">Agendamento ativo</span>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.schedule_enabled}
                onClick={() => void setSchedulePref({ schedule_enabled: !prefs.schedule_enabled })}
                className={`w-12 h-7 rounded-full relative transition ${
                  prefs.schedule_enabled ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`absolute top-1 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                    prefs.schedule_enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </label>
          </div>

          {legacyScheduleCount > 0 && (
            <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
              <b>{legacyScheduleCount} regras antigas</b> estão ativas no agente
              (dias + horário). Alterar qualquer campo abaixo e salvar substitui
              todas por uma única regra.
            </div>
          )}

          <div className="grid md:grid-cols-3 gap-4">
            <label className="block">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">
                Frequência
              </div>
              <select
                value={prefs.frequency}
                onChange={(event) =>
                  void setSchedulePref({ frequency: event.target.value as BackupFrequency })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              >
                <option value="diario">Diário</option>
                <option value="12h">A cada 12 horas</option>
                <option value="semanal">Semanal (segunda)</option>
                <option value="mensal">Mensal (dia 1)</option>
              </select>
            </label>
            <label className="block">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">
                Horário
              </div>
              <input
                type="time"
                value={prefs.time}
                onChange={(event) => void setSchedulePref({ time: event.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </label>
            <label className="block">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">
                Retenção inteligente
              </div>
              <select
                value={prefs.retention}
                onChange={(event) =>
                  setPref({ retention: event.target.value as BackupPreferences['retention'] })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              >
                <option value="gfs">7 diários + 4 semanais + 12 mensais</option>
                <option value="30d">30 dias corridos</option>
                <option value="90d">90 dias corridos</option>
                <option value="365d">365 dias corridos</option>
              </select>
            </label>
          </div>

          <div className="mt-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={prefs.upload_drive}
                onChange={(event) => setPref({ upload_drive: event.target.checked })}
                className="mt-1 accent-emerald-600"
              />
              <div>
                <div className="font-semibold text-sm">Enviar para nuvem</div>
                <div className="text-xs text-slate-500">Google Drive</div>
              </div>
            </label>
            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50">
              <input type="checkbox" checked disabled className="mt-1 accent-emerald-600" />
              <div>
                <div className="font-semibold text-sm">Verificar integridade</div>
                <div className="text-xs text-slate-500">Sempre ligado</div>
              </div>
            </label>
            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={prefs.email_on_failure}
                onChange={(event) => setPref({ email_on_failure: event.target.checked })}
                className="mt-1 accent-emerald-600"
              />
              <div>
                <div className="font-semibold text-sm">Avisar por e-mail</div>
                <div className="text-xs text-slate-500">Só em falha</div>
              </div>
            </label>
            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={prefs.retry_failures}
                onChange={(event) => setPref({ retry_failures: event.target.checked })}
                className="mt-1 accent-emerald-600"
              />
              <div>
                <div className="font-semibold text-sm">Re-tentar falhas</div>
                <div className="text-xs text-slate-500">
                  Até {prefs.retry_failures ? prefs.retry_limit : 0} vezes
                </div>
              </div>
            </label>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 p-3 rounded-xl bg-emerald-50 border border-emerald-100 text-sm text-emerald-900">
            <span>
              <b>Preferências salvas automaticamente.</b> O próximo backup — manual ou agendado — já
              usa exatamente estas opções.
            </span>
            <span
              className={`text-xs font-bold transition-opacity ${
                savedFlash ? 'opacity-100' : 'opacity-0'
              }`}
            >
              ✓ Salvo
            </span>
          </div>

          <div className="mt-4 p-4 rounded-xl bg-indigo-50 border border-indigo-100 text-sm text-indigo-900 space-y-1.5">
            <p>
              <b>Quem executa:</b> o agente local (<code className="bg-white/60 px-1 rounded">local-agent.js</code>)
              lê <code className="bg-white/60 px-1 rounded">backup_schedules</code> e dispara no fuso
              <code className="bg-white/60 px-1 rounded">America/Sao_Paulo</code>.
            </p>
            <p>
              <b>Próxima execução:</b>{' '}
              {legacyScheduleCount > 0
                ? `${legacyScheduleCount} regras antigas ativas`
                : prefs.schedule_enabled
                  ? nextRunLabel(prefs.frequency, prefs.time)
                  : 'agendamento desligado'}
              {legacyScheduleCount === 0 && (
                <>
                  {' · '}
                  {MODE_LABELS[prefs.mode]} · {retentionLabel(prefs.retention)}.
                </>
              )}
            </p>
            <p className="text-xs text-indigo-700">
              Se o agente estiver offline no horário, o backup não roda; ele não é enfileirado
              retroativamente. O status fica visível na Visão geral.
            </p>
          </div>
        </div>
      )}

      {tab === 'destinos' && (
        <div className="space-y-4">
          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white border border-emerald-200 p-5 ring-1 ring-emerald-100">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center">
                    <Cloud size={22} className="text-sky-600" />
                  </div>
                  <div>
                    <div className="font-bold text-slate-900">Google Drive</div>
                    <div className="text-xs text-slate-500">
                      {drive?.folder || 'InoveJuris/Backups'}
                    </div>
                  </div>
                </div>
                <Pill tone={drive?.connected ? 'emerald' : drive?.needsReconnect ? 'red' : 'amber'}>
                  {drive?.connected ? 'Conectado' : drive?.needsReconnect ? 'Reconectar' : 'Desconectado'}
                </Pill>
              </div>
              <p className="text-sm text-slate-600">
                Pasta única consolidada. Duplicatas como{' '}
                <span className="font-mono text-xs bg-slate-100 px-1 rounded">Backups (1)</span> são
                mescladas automaticamente.
              </p>
              {drive?.email && (
                <div className="mt-2 text-xs text-emerald-700 font-semibold">{drive.email}</div>
              )}
              {drive?.error && (
                <div className="mt-2 text-xs text-amber-700">{drive.error}</div>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <BtnAcao
                  slug="settings.update"
                  onClick={connectDrive}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold"
                >
                  {drive?.connected ? 'Reconectar' : 'Conectar Google Drive'}
                </BtnAcao>
                <button
                  onClick={testDrive}
                  disabled={testingDrive || !drive?.connected}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {testingDrive ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  Testar envio
                </button>
                <button
                  onClick={repairDrive}
                  disabled={repairingDrive || !drive?.connected}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {repairingDrive ? <Loader2 size={14} className="animate-spin" /> : <RotateCw size={14} />}
                  Corrigir pastas
                </button>
                {folderUrl && (
                  <a
                    href={folderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold inline-flex items-center gap-2 hover:bg-slate-50"
                  >
                    <FolderOpen size={14} /> Abrir pasta
                  </a>
                )}
              </div>
              {driveTestAt && (
                <div className="mt-3 text-xs text-emerald-700 font-semibold">
                  Último teste: OK · {fmtDate(driveTestAt)}
                </div>
              )}
              {driveChecking && <div className="mt-2 text-xs text-slate-400">Verificando conexão...</div>}
              <label className="mt-4 flex items-center gap-2 text-sm font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={prefs.upload_drive}
                  disabled={!drive?.connected}
                  onChange={(event) => setPref({ upload_drive: event.target.checked })}
                  className="accent-emerald-600"
                />
                Incluir nos próximos backups
              </label>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-700">
                    <HardDrive size={22} />
                  </div>
                  <div>
                    <div className="font-bold text-slate-900">Cópia local no agente</div>
                    <div className="text-xs text-slate-500">
                      {localCopy?.folder || 'pasta configurada no agente'}
                    </div>
                  </div>
                </div>
                <Pill tone={localCopy?.file ? 'emerald' : 'slate'}>
                  {localCopy?.file ? 'Ativa' : 'Aguardando'}
                </Pill>
              </div>
              <p className="text-sm text-slate-600">
                O agente mantém a cópia local antes de enviar ao Drive. O servidor não acessa essa
                pasta; o agente reporta o último arquivo e o espaço usado.
              </p>
              <div className="mt-4 p-3 rounded-xl bg-slate-50 text-xs text-slate-500">
                <b>Último local:</b>{' '}
                {localCopy?.file ? `${localCopy.file} · ${fmtBytes(localCopy.size)}` : 'nenhum ainda'}
                {localCopy?.free_bytes ? ` · ${fmtBytes(localCopy.free_bytes)} livres` : ''}
              </div>
              {agent?.last_seen && (
                <div className="mt-2 text-xs text-slate-400">
                  Heartbeat {relative(agent.last_seen)}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-sky-50 flex items-center justify-center text-sky-700">
                    <Cloud size={22} />
                  </div>
                  <div>
                    <div className="font-bold text-slate-900">OneDrive / Hotmail</div>
                    <div className="text-xs text-slate-500">Conta Microsoft pessoal</div>
                  </div>
                </div>
                <Pill tone="slate">Roadmap</Pill>
              </div>
              <p className="text-sm text-slate-600">
                Alternativa via OAuth Microsoft. Fica para uma fase posterior.
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-violet-50 flex items-center justify-center text-violet-700 font-black">
                    S3
                  </div>
                  <div>
                    <div className="font-bold text-slate-900">S3 compatível</div>
                    <div className="text-xs text-slate-500">AWS, B2, Wasabi, MinIO</div>
                  </div>
                </div>
                <Pill tone="slate">Roadmap</Pill>
              </div>
              <p className="text-sm text-slate-600">
                Destino avançado para escritórios com storage próprio. Fica para uma fase posterior.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'historico' && (
        <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h2 className="font-bold text-lg text-slate-900">Histórico e catálogo</h2>
              <p className="text-sm text-slate-500">
                Todos os backups com integridade, tamanho e destinos.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as 'todos' | 'success' | 'error')
                }
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="todos">Todos os status</option>
                <option value="success">Sucesso</option>
                <option value="error">Falha</option>
              </select>
              <select
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value as 'todos' | 'manual' | 'auto')}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="todos">Todos os tipos</option>
                <option value="auto">Automático</option>
                <option value="manual">Manual</option>
              </select>
              <button
                onClick={exportCsv}
                className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold hover:bg-slate-50"
              >
                Exportar CSV
              </button>
              <button
                onClick={() => void loadHistory()}
                className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold inline-flex items-center gap-2"
              >
                <RefreshCw size={14} className={historyLoading ? 'animate-spin' : ''} /> Atualizar
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wide">
                <tr>
                  <th className="px-4 py-3 text-left">Arquivo</th>
                  <th className="px-4 py-3 text-left">Data</th>
                  <th className="px-4 py-3 text-left">Tipo</th>
                  <th className="px-4 py-3 text-left">Tamanho</th>
                  <th className="px-4 py-3 text-left">Integridade</th>
                  <th className="px-4 py-3 text-left">Destinos</th>
                  <th className="px-4 py-3 text-left">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredHistory.map((item, index) => (
                  <tr key={item.id || `${item.file_name}-${index}`}>
                    <td className="px-4 py-3 font-mono text-xs max-w-[280px] truncate">
                      {item.file_name || '-'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{fmtDate(item.created_at)}</td>
                    <td className="px-4 py-3">
                      <Pill tone={item.type === 'manual' ? 'slate' : 'indigo'}>
                        {TYPE_LABELS[String(item.type || '').toLowerCase()] || item.type || '-'}
                      </Pill>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{fmtBytes(item.size_bytes)}</td>
                    <td className="px-4 py-3">
                      {item.integrity_verified ? (
                        <span className="text-emerald-700 font-semibold">SHA-256 OK</span>
                      ) : item.status === 'error' ? (
                        <span className="text-red-600 font-semibold">Falha</span>
                      ) : item.sha256 ? (
                        <span className="text-slate-600">SHA-256</span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {Array.isArray(item.destinations) && item.destinations.length
                        ? item.destinations
                            .map((d) =>
                              d === 'google_drive' ? 'Drive' : d === 'local' ? 'Local' : d
                            )
                            .join(' + ')
                        : '-'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {item.drive_link && (
                        <a
                          href={item.drive_link}
                          target="_blank"
                          rel="noreferrer"
                          className="text-indigo-600 font-semibold mr-3 hover:underline inline-flex items-center gap-1"
                        >
                          <ExternalLink size={12} /> Drive
                        </a>
                      )}
                      {item.status === 'success' && item.file_name && (
                        <button
                          onClick={() => {
                            setKitSource(item.file_name || '')
                            setTab('backup')
                            void generateKit(item.file_name || '')
                          }}
                          disabled={kit?.status === 'pending' || kit?.status === 'running'}
                          className="text-slate-600 font-semibold hover:underline disabled:opacity-50"
                        >
                          Kit portátil
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredHistory.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      {historyLoading
                        ? 'Carregando...'
                        : 'Nenhum backup encontrado com os filtros atuais.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="p-4 bg-slate-50 border-t border-slate-100 text-xs text-slate-500">
            <b>Detalhes do backup:</b> dump do banco · globais · ZIP do Storage · manifesto com
            hashes e checks. Cada arquivo tem SHA-256 e status de integridade.
          </div>
        </div>
      )}

      {tab === 'restore' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900">
            <b>⏳ Roadmap:</b> o restore guiado será implementado na próxima etapa, depois de validar
            o backup. O kit portátil já nasce com o script{' '}
            <span className="font-mono">RESTAURAR.ps1</span> para uso manual assistido.
          </div>
          <div className="grid lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-2xl bg-white border border-slate-200 p-5">
              <h2 className="font-bold text-lg text-slate-900">Restaurar backup</h2>
              <p className="text-sm text-slate-500 mb-4">
                Fluxo guiado, com validação antes de qualquer alteração.
              </p>
              <div className="space-y-3">
                {[
                  ['1', 'Selecionar origem', 'Histórico, Google Drive, kit portátil ou arquivo local.'],
                  ['2', 'Validar integridade', 'SHA-256, versão, compatibilidade e preview do conteúdo.'],
                  ['3', 'Escolher modo', 'Completo, somente estrutura ou tabelas selecionadas.'],
                  ['4', 'Confirmar com segurança', 'Confirmação explícita + backup pré-restore automático.'],
                ].map(([step, title, description], index) => (
                  <div
                    key={step}
                    className={`flex gap-3 p-4 rounded-xl border ${
                      index === 0 ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm ${
                        index === 0 ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {step}
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900">{title}</div>
                      <div className="text-sm text-slate-600">{description}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
                <b>Proteção:</b> antes de restaurar, o agente gera um backup de segurança
                pré-restore. Se algo falhar, há ponto de retorno.
              </div>

              <div className="mt-5 border-t border-slate-100 pt-4">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">
                  Restauração legada (.zip/.dump)
                </div>
                <p className="text-xs text-slate-500 mb-2">
                  Mantida para compatibilidade. O fluxo guiado acima substitui este formulário na
                  próxima etapa.
                </p>
                <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                  <input
                    type="file"
                    accept=".zip,.dump,.sql"
                    onChange={(event) => setRestoreFile(event.target.files?.[0] || null)}
                    className="block w-full text-sm"
                  />
                  <button
                    onClick={runRestore}
                    disabled={!canRestore || restoreLoading || !restoreFile}
                    className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    {restoreLoading ? <Loader2 size={15} className="animate-spin" /> : <UploadCloud size={15} />}
                    Restaurar
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-900 text-white p-5">
              <h3 className="font-bold">Modos de restore</h3>
              <div className="mt-4 space-y-3 text-sm">
                <div className="p-3 rounded-xl bg-white/10">
                  <div className="font-semibold">Completo</div>
                  <div className="text-slate-300 text-xs mt-1">
                    Estrutura + dados + funções + triggers + views.
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-white/10">
                  <div className="font-semibold">Somente estrutura</div>
                  <div className="text-slate-300 text-xs mt-1">
                    Recria schema sem sobrescrever registros.
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-white/10">
                  <div className="font-semibold">Seletivo</div>
                  <div className="text-slate-300 text-xs mt-1">
                    Escolha tabelas específicas para restaurar.
                  </div>
                </div>
              </div>
              <div className="mt-4 p-3 rounded-xl bg-white/10 text-xs text-slate-200">
                <b>Kit portátil:</b> use a aba Backup para gerar o .zip com{' '}
                <span className="font-mono">RESTAURAR.ps1</span> e checksums.
              </div>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  )
}
