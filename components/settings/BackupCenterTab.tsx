'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  FileArchive,
  FolderOpen,
  HardDrive,
  History,
  Loader2,
  Mail,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import { Card } from '../ui/Card'
import { BtnAcao } from '@/components/BtnAcao'
import {
  BTN_PRIMARY,
  BTN_PRIMARY_FOOTER,
  BTN_SECONDARY,
  BTN_SECONDARY_SM,
  BTN_OUTLINE,
  BTN_ICON,
  BTN_ICON_DANGER,
  BTN_CHIP,
  BTN_CHIP_ACTIVE,
  BTN_TILE_INFO,
} from '@/lib/button-styles'
import {
  FormSection,
  ModalFooter,
  SETTINGS_INPUT,
  SETTINGS_LABEL,
  SETTINGS_SECTION_ICON,
} from './SettingsForm'
import { useAuth } from '@/lib/auth'
import { BACKUP_NOT_RESTORED_NOTICE } from '@/lib/backup-tables'
import { useSettings } from '../providers/SettingsProvider'
import { toast } from 'sonner'
import {
  normalizeBackupPreferences,
  toRequestOptions,
  type BackupPreferences,
} from '@/lib/backup-preferences'
import {
  BACKUP_SCHEDULE_DAY_LABELS,
  BACKUP_SCHEDULE_DAY_LETTERS,
  BACKUP_SCHEDULE_MODES,
  BACKUP_SCHEDULE_PRESETS,
  findNearScheduleConflict,
  formatScheduleWhen,
  isLegacyScheduleList,
  nextScheduleRuns,
  normalizeBackupSchedules,
  scheduleConflicts,
  scheduleDaysLabel,
  toStoredSchedules,
  weeklyScheduleCounts,
  type BackupSchedule,
  type BackupScheduleMode,
} from '@/lib/backup-schedules'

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
  plaintext_size?: number | null
  plaintext_sha256?: string | null
  encrypted?: boolean | null
  encryption_key_id?: string | null
  encryption_algorithm?: string | null
  schedule_id?: string | null
  schedule_name?: string | null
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

type ScheduleDraft = BackupSchedule

const SCHEDULE_MODE_LABELS: Record<BackupScheduleMode, string> = {
  padrao: 'Padrão',
  completo: 'Completo',
  banco: 'Somente banco',
  storage: 'Somente Storage',
}

const SCHEDULE_MODE_TONES: Record<
  BackupScheduleMode,
  'slate' | 'emerald' | 'blue' | 'amber'
> = {
  padrao: 'slate',
  completo: 'emerald',
  banco: 'blue',
  storage: 'amber',
}

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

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
  tone: 'emerald' | 'red' | 'amber' | 'slate' | 'blue' | 'orange'
  children: React.ReactNode
}) {
  const tones: Record<string, string> = {
    emerald: 'bg-[#eaf8ef] text-[#16a34a] border-[#c9eed6]',
    red: 'bg-[#fff0f2] text-[#ef4444] border-[#ffd6dc]',
    amber: 'bg-[#fff7e6] text-[#d97706] border-[#fde7bd]',
    slate: 'bg-[#f1f5f9] text-[#475569] border-[#e2e8f0]',
    blue: 'bg-[#e8f1ff] text-[#2563eb] border-[#cfe2ff]',
    orange: 'bg-[#e6fbff] text-[#0891b2] border-[#c5f2fa]',
  }
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-bold uppercase tracking-[0.08em] ${tones[tone]}`}
    >
      {children}
    </span>
  )
}

function HistoryStatusPill({ item }: { item: HistoryItem }) {
  const st = String(item.status || '').toLowerCase()
  if (st === 'error') {
    return (
      <span title={item.message || ''}>
        <Pill tone="red">Falha</Pill>
      </span>
    )
  }
  if (st === 'success') return <Pill tone="emerald">Sucesso</Pill>
  return <Pill tone="slate">{item.status || '-'}</Pill>
}

function HistoryIntegrity({ item }: { item: HistoryItem }) {
  if (item.integrity_verified) {
    return <span className="text-emerald-700 font-semibold">SHA-256 OK</span>
  }
  if (item.sha256) {
    return <span className="text-slate-600">SHA-256</span>
  }
  return (
    <span className="text-slate-400" title="Sem SHA-256 registrado (nada para verificar)">
      -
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

  const [scheduleList, setScheduleList] = useState<BackupSchedule[]>(() =>
    normalizeBackupSchedules(settings.backup_schedules)
  )
  const [schedulesDirty, setSchedulesDirty] = useState(false)
  const [savingSchedules, setSavingSchedules] = useState(false)
  const [scheduleEditorOpen, setScheduleEditorOpen] = useState(false)
  const [scheduleDraft, setScheduleDraft] = useState<ScheduleDraft | null>(null)
  const [presetOpen, setPresetOpen] = useState(false)

  const backupStatus = (settings.backup_status || {}) as any
  const prefsPersisted = Boolean(settings.backup_preferences)
  const legacySchedules = useMemo(
    () => isLegacyScheduleList(settings.backup_schedules),
    [settings.backup_schedules]
  )
  const conflictIds = useMemo(() => scheduleConflicts(scheduleList), [scheduleList])
  const nextRuns = useMemo(
    () => nextScheduleRuns(scheduleList, prefs.schedule_enabled, 6),
    [scheduleList, prefs.schedule_enabled]
  )
  const weekCounts = useMemo(
    () => weeklyScheduleCounts(scheduleList, prefs.schedule_enabled),
    [scheduleList, prefs.schedule_enabled]
  )
  const activeSchedules = scheduleList.filter((schedule) => schedule.enabled)

  useEffect(() => {
    const next = normalizeBackupPreferences(settings.backup_preferences)
    prefsRef.current = next
    setPrefs(next)
    setEmailDraft(next.alert_email)
  }, [settings.backup_preferences])

  // Nao sobrescreve o que o usuario esta editando. Quando a gravacao termina,
  // `schedulesDirty` volta a false e a lista do servidor assume.
  useEffect(() => {
    if (schedulesDirty) return
    setScheduleList(normalizeBackupSchedules(settings.backup_schedules))
  }, [settings.backup_schedules, schedulesDirty])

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
    const active = request?.status === 'pending' || request?.status === 'running'
    if (active) setShowProgress(true)
    // Poll sempre: rápido durante execução, lento em repouso para detectar
    // backups agendados disparados pelo agente (sem clique manual na UI).
    const timer = setInterval(() => void loadRequest(), active ? 3000 : 15000)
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

  const persistSchedules = useCallback(
    async (list: BackupSchedule[], message = 'Agenda salva.') => {
      setScheduleList(list)
      setSchedulesDirty(true)
      setSavingSchedules(true)
      try {
        await updateSetting('backup_schedules', toStoredSchedules(list))
        setSchedulesDirty(false)
        toast.success(message)
      } catch (error: any) {
        setSchedulesDirty(false)
        toast.error(error?.message || 'Falha ao salvar a agenda')
      } finally {
        setSavingSchedules(false)
      }
    },
    [updateSetting]
  )

  const toggleMaster = () => {
    const next = normalizeBackupPreferences({
      ...prefsRef.current,
      schedule_enabled: !prefsRef.current.schedule_enabled,
    })
    void persistPrefs(next)
  }

  const newScheduleId = () => {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID()
    }
    return `sched-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
  }

  const openNewSchedule = () => {
    setScheduleDraft({
      id: newScheduleId(),
      name: '',
      time: '12:00',
      days: [1, 2, 3, 4, 5],
      mode: 'padrao',
      enabled: true,
    })
    setScheduleEditorOpen(true)
  }

  const openEditSchedule = (schedule: BackupSchedule) => {
    setScheduleDraft({ ...schedule, days: [...schedule.days] })
    setScheduleEditorOpen(true)
  }

  const closeScheduleEditor = () => {
    setScheduleEditorOpen(false)
    setScheduleDraft(null)
  }

  const saveScheduleDraft = () => {
    if (!scheduleDraft) return
    if (!scheduleDraft.time || scheduleDraft.days.length === 0) {
      toast.error('Informe o horário e pelo menos um dia da semana.')
      return
    }
    const name =
      scheduleDraft.name.trim() || `Backup ${scheduleDraft.time}`
    const cleaned: BackupSchedule = {
      ...scheduleDraft,
      name: name.slice(0, 40),
      days: [...scheduleDraft.days].sort((a, b) => a - b),
    }
    const exists = scheduleList.some((item) => item.id === cleaned.id)
    const next = exists
      ? scheduleList.map((item) => (item.id === cleaned.id ? cleaned : item))
      : [...scheduleList, cleaned]
    void persistSchedules(next, exists ? 'Horário atualizado.' : 'Horário adicionado.')
    closeScheduleEditor()
  }

  const removeSchedule = (schedule: BackupSchedule) => {
    if (
      !window.confirm(
        `Remover o horário "${schedule.name}" (${schedule.time})? O backup já feito não é apagado.`
      )
    ) {
      return
    }
    void persistSchedules(
      scheduleList.filter((item) => item.id !== schedule.id),
      'Horário removido.'
    )
  }

  const toggleSchedule = (schedule: BackupSchedule) => {
    void persistSchedules(
      scheduleList.map((item) =>
        item.id === schedule.id ? { ...item, enabled: !item.enabled } : item
      ),
      schedule.enabled ? 'Horário pausado.' : 'Horário ativado.'
    )
  }

  const applyPreset = (presetId: string) => {
    const preset = BACKUP_SCHEDULE_PRESETS.find((item) => item.id === presetId)
    if (!preset) return
    const additions = preset.items.map((item) => ({
      ...item,
      id: newScheduleId(),
      days: [...item.days],
      mode: item.mode,
    }))
    setPresetOpen(false)
    void persistSchedules(
      [...scheduleList, ...additions],
      `${additions.length} horário(s) adicionado(s).`
    )
  }

  const importLegacySchedules = () => {
    if (
      !window.confirm(
        'Importar as regras antigas para o novo editor? Elas passam a ser gravadas no formato novo, sem mudar os horários.'
      )
    ) {
      return
    }
    void persistSchedules(
      scheduleList,
      'Regras antigas importadas para o novo editor.'
    )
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

  const encryptionOk =
    lastSuccess?.encrypted === true || backupStatus?.encrypted === true
  const encryptionKeyId =
    lastSuccess?.encryption_key_id ||
    backupStatus?.encryption_key_id ||
    '—'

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

  const draftConflicts = scheduleDraft
    ? scheduleList.filter(
        (item) =>
          item.id !== scheduleDraft.id &&
          item.enabled &&
          item.time === scheduleDraft.time &&
          item.days.some((day) => scheduleDraft.days.includes(day))
      )
    : []
  const draftNear = scheduleDraft
    ? findNearScheduleConflict(
        scheduleDraft,
        scheduleList.filter((item) => item.enabled)
      )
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
      <div className="mt-5 rounded-xl border border-[#e3e8f2] bg-white p-4">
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
              isError ? 'text-red-600' : isDone ? 'text-emerald-600' : 'text-blue-600'
            }`}
          >
            {progressPercent}%
          </div>
        </div>
        <div className="h-3 bg-slate-200 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isError ? 'bg-red-500' : isDone ? 'bg-emerald-500' : 'bg-gradient-to-r from-[#2563eb] to-[#06b6d4]'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <div className="mt-2 flex flex-col gap-1 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span className="min-w-0 break-words">
            {STAGE_LABELS[activeStage] || activeStage}
            {request.message ? ` · ${request.message}` : ''}
          </span>
          <span className="min-w-0 break-all font-mono">{request.progress?.detail || ''}</span>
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
                        ? 'bg-blue-500 ring-4 ring-blue-100'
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
          <div className="mt-3 p-2 rounded-lg bg-slate-900 text-slate-200 text-[11px] font-mono h-20 overflow-y-auto break-all">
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
    <>
    {/* Celular: cards empilhados; a tabela de 640px só rolava de lado. */}
    <div className="divide-y divide-slate-100 md:hidden">
      {history.slice(0, limit).map((item, index) => (
        <div key={item.id || `${item.file_name}-${index}`} className="space-y-2 px-1 py-3">
          <p className="break-all font-mono text-xs font-semibold text-slate-800">{item.file_name || '-'}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <Pill tone={item.type === 'manual' ? 'slate' : 'blue'}>
              {TYPE_LABELS[String(item.type || '').toLowerCase()] || item.type || '-'}
            </Pill>
            <span>{fmtBytes(item.size_bytes)}</span>
            <span>{item.integrity_verified ? 'SHA-256 OK' : item.sha256 ? 'SHA-256' : 'Sem integridade'}</span>
            <span>
              {Array.isArray(item.destinations) && item.destinations.length
                ? item.destinations.map((d) => (d === 'google_drive' ? 'Drive' : d === 'local' ? 'Local' : d)).join(' + ')
                : '-'}
            </span>
          </div>
        </div>
      ))}
      {history.length === 0 && (
        <p className="px-3 py-4 sm:py-6 text-center text-sm text-slate-500">
          {historyLoading ? 'Carregando...' : 'Nenhum backup registrado ainda. Solicite o primeiro backup.'}
        </p>
      )}
    </div>
    <div className="ij-table-wrap syn-scroll hidden overflow-x-auto md:block">
      <table className="w-full min-w-[640px] text-sm">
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
                <Pill tone={item.type === 'manual' ? 'slate' : 'blue'}>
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
    </>
  )

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4 sm:space-y-6"
    >
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-4">
        <div className="col-span-2 rounded-2xl p-3.5 sm:p-5 bg-[#16263f] text-white relative overflow-hidden">
          <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-cyan-500/20" />
          <div className="absolute right-20 -bottom-16 w-40 h-40 rounded-full bg-blue-500/25" />
          <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-[#2563eb] via-[#06b6d4] to-transparent" />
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
            <div className="mt-3 text-xl sm:text-2xl font-bold">Último backup completo</div>
            <div className="ij-break mt-1 text-slate-300">
              {heroDate ? `${fmtDate(heroDate)}${heroFile ? ` · ${heroFile}` : ''}` : 'Nenhum backup realizado ainda'}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4 sm:gap-3">
              <div className="rounded-xl border border-white/10 bg-white/10 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#9fb4d0]">Banco</div>
                <div className="font-semibold">{fmtBytes(heroSize)}</div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/10 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#9fb4d0]">Storage</div>
                <div className="font-semibold">{fmtBytes(heroStorage)}</div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/10 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#9fb4d0]">Integridade</div>
                <div className={`font-semibold ${integrityOk ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {integrityOk ? 'Verificada' : 'Pendente'}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/10 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#9fb4d0]">Destinos</div>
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

        <div className="rounded-2xl p-3.5 sm:p-5 bg-white border border-[#e3e8f2] shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-400">
              Próximo agendado
            </div>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[#2563eb] to-[#06b6d4] text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,0.6)]">
              <CalendarClock size={15} />
            </span>
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-slate-900">
            {!prefs.schedule_enabled
              ? 'Desligado'
              : nextRuns[0]
                ? formatScheduleWhen(nextRuns[0].date)
                : 'Sem horários'}
          </div>
          <div className="text-sm text-slate-500 mt-1">
            {!prefs.schedule_enabled
              ? 'Ative na aba Agendamento'
              : nextRuns[0]
                ? `${nextRuns[0].schedule.name} · ${
                    SCHEDULE_MODE_LABELS[nextRuns[0].schedule.mode]
                  }`
                : 'Adicione um horário na agenda'}
          </div>
          <div className="mt-2 text-xs text-slate-400">
            {activeSchedules.length} horário(s) ativo(s)
            {conflictIds.size > 0 ? ` · ${conflictIds.size} em conflito` : ''}
          </div>
          <div className="mt-3 h-1 w-14 rounded-full bg-gradient-to-r from-[#2563eb] to-[#06b6d4]" />
          <div
            className={`mt-3 flex items-center gap-2 text-xs rounded-lg px-3 py-2 font-semibold ${
              prefsPersisted
                ? 'text-emerald-700 bg-emerald-50'
                : 'text-slate-600 bg-slate-100'
            }`}
          >
            <CheckCircle2 size={14} />{' '}
            {prefsPersisted ? 'Preferências salvas' : 'Padrões em uso'}
          </div>
        </div>

        <div className="rounded-2xl p-3.5 sm:p-5 bg-white border border-[#e3e8f2] shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-400">
              Retenção inteligente
            </div>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[#2563eb] to-[#06b6d4] text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,0.6)]">
              <ShieldCheck size={15} />
            </span>
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-black text-slate-900">
            {prefs.retention === 'gfs' ? '7 + 4 + 12' : `${prefs.retention.replace('d', '')} dias`}
          </div>
          <div className="text-sm text-slate-500 mt-1">
            {retentionLabel(prefs.retention)}
          </div>
          <div className="mt-3 h-2 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full w-[46%] rounded-full bg-gradient-to-r from-[#2563eb] to-[#06b6d4]" />
          </div>
          <div className="text-xs text-slate-400 mt-1">{history.length} backups no catálogo</div>
        </div>
      </div>

      <div role="tablist" aria-label="Seções de backup" className="ij-tabbar flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:flex-wrap">
        {tabs.map((item) => {
          const Icon = item.icon
          const ativo = tab === item.id
          return (
            <button
              key={item.id}
              role="tab"
              aria-selected={ativo}
              onClick={() => setTab(item.id)}
              className={`flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-3 py-2 text-sm font-semibold transition sm:justify-start sm:px-4 ${
                ativo
                  ? 'border-transparent text-white shadow-[0_8px_20px_-8px_rgba(37,99,235,0.55)] bg-gradient-to-br from-[#2563eb] to-[#06b6d4]'
                  : 'bg-white text-[#556a80] border-[#e3e8f2] hover:border-[#cfe2ff] hover:text-[#2563eb] hover:bg-[#f6faff]'
              }`}
            >
              <Icon size={15} className="shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          )
        })}
      </div>

      {tab === 'visao' && (
        <div className="space-y-4">
          <div className="grid lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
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

              <div className="rounded-xl border border-[#e3e8f2] bg-slate-50 p-4">
                <div className="grid sm:grid-cols-2 gap-3 text-sm">
                  <label className="flex items-start gap-3 p-3 rounded-lg bg-white border border-[#e3e8f2]">
                    <input type="checkbox" checked disabled className="mt-1 accent-emerald-600" />
                    <div>
                      <div className="font-semibold">Banco completo</div>
                      <div className="text-slate-500 text-xs">
                        Schema, dados, funções, triggers, views e RLS
                      </div>
                    </div>
                  </label>
                  <label className="flex items-start gap-3 p-3 rounded-lg bg-white border border-[#e3e8f2]">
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
                  <label className="flex items-start gap-3 p-3 rounded-lg bg-white border border-[#e3e8f2]">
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
                  <label className="flex items-start gap-3 p-3 rounded-lg bg-white border border-[#e3e8f2]">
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
                    Padrão: <span className="ij-break font-mono text-slate-700">backup-DD-MM-AAAA-HH-mm-completo.dump.enc</span>
                  </div>
                  <BtnAcao
                    slug="backup.create"
                    onClick={requestBackup}
                    disabled={!canManage || requesting || request?.status === 'pending' || request?.status === 'running'}
                    className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}
                  >
                    {requesting || request?.status === 'pending' || request?.status === 'running' ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Play size={16} />
                    )}
                    Solicitar backup completo
                  </BtnAcao>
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

            <div className="rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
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

                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-[#e3e8f2]">
                  <div>
                    <div className="font-semibold text-sm">Integridade</div>
                    <div className="text-xs text-slate-500">SHA-256 + leitura do arquivo</div>
                  </div>
                  <span className={`font-bold text-sm ${integrityOk ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {integrityOk ? 'OK' : 'Pendente'}
                  </span>
                </div>

                <div
                  className={`flex items-center justify-between p-3 rounded-xl border ${
                    encryptionOk
                      ? 'bg-emerald-50 border-emerald-100'
                      : 'bg-slate-50 border-[#e3e8f2]'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-sm flex items-center gap-1.5">
                      <ShieldCheck size={14} /> Criptografia LGPD
                    </div>
                    <div className="text-xs text-slate-500">
                      AES-256-GCM · chave {encryptionKeyId}
                    </div>
                  </div>
                  <span
                    className={`font-bold text-sm ${
                      encryptionOk ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {encryptionOk ? 'OK' : 'Pendente'}
                  </span>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-[#e3e8f2]">
                  <div>
                    <div className="font-semibold text-sm">Google Drive</div>
                    <div className="ij-break text-xs text-slate-500">
                      {drive?.connected ? drive?.folder || 'InoveJuris/Backups' : 'não conectado'}
                    </div>
                  </div>
                  <span className={`font-bold text-sm ${drive?.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {drive?.connected ? 'OK' : 'Aviso'}
                  </span>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-[#e3e8f2]">
                  <div>
                    <div className="font-semibold text-sm">Cópia local</div>
                    <div className="ij-break text-xs text-slate-500">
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
                        <div key={index} className="ij-break">
                          {warning}
                        </div>
                      ))}
                      {storageWarnings.length > 3 && <div>+{storageWarnings.length - 3} aviso(s)</div>}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-4 p-3 rounded-xl bg-[#16263f] text-white text-sm">
                <div className="font-semibold">Preferências salvas</div>
                <div className="text-slate-300 text-xs mt-1">
                  {MODE_LABELS[prefs.mode]} · Drive {prefs.upload_drive ? 'ligado' : 'desligado'} ·
                  integridade sempre · {prefs.email_on_failure ? 'alerta em falha' : 'sem alerta'} ·{' '}
                  {prefs.retry_failures ? `${prefs.retry_limit} tentativas` : 'sem re-tentativa'}.
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="font-bold text-lg text-slate-900">Últimos backups</h2>
                <p className="text-sm text-slate-500">Catálogo com integridade, tamanho e destinos.</p>
              </div>
              <button
                onClick={() => setTab('historico')}
                className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}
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
            <div className="lg:col-span-2 rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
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
                        : 'border-[#e3e8f2]'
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
                <label className="flex items-center gap-2 text-sm font-semibold p-3 rounded-xl border border-[#e3e8f2]">
                  <input
                    type="checkbox"
                    checked={prefs.upload_drive}
                    onChange={(event) => setPref({ upload_drive: event.target.checked })}
                    className="accent-emerald-600"
                  />
                  Enviar ao Google Drive
                </label>
                <label className="flex items-center gap-2 text-sm font-semibold p-3 rounded-xl border border-[#e3e8f2] bg-slate-50">
                  <input type="checkbox" checked disabled className="accent-emerald-600" />
                  Verificar integridade (sempre)
                </label>
                <label className="flex items-center gap-2 text-sm font-semibold p-3 rounded-xl border border-[#e3e8f2]">
                  <input
                    type="checkbox"
                    checked={prefs.email_on_failure}
                    onChange={(event) => setPref({ email_on_failure: event.target.checked })}
                    className="accent-emerald-600"
                  />
                  Avisar por e-mail em falha
                </label>
                <label className="flex items-center gap-2 text-sm font-semibold p-3 rounded-xl border border-[#e3e8f2]">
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
                    className="ml-auto min-h-[44px] w-20 shrink-0 rounded-lg border border-[#e3e8f2] px-2 py-1 text-sm md:min-h-0 md:w-16"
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
                      className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] pl-9 pr-3 py-2.5 text-sm md:min-h-0"
                    />
                  </div>
                </div>
              </label>

              <div className="mt-5 flex flex-wrap gap-2">
                <BtnAcao
                  slug="backup.create"
                  onClick={requestBackup}
                  disabled={!canManage || requesting || request?.status === 'pending' || request?.status === 'running'}
                  className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}
                >
                  {requesting || request?.status === 'pending' || request?.status === 'running' ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Play size={16} />
                  )}
                  Solicitar backup
                </BtnAcao>
                <button
                  onClick={() => setTab('historico')}
                  className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
                >
                  Ver último resultado
                </button>
              </div>

              <div className="mt-4 p-4 rounded-xl bg-blue-50 border border-blue-100 text-sm text-blue-900">
                <b>Fila segura:</b> a UI grava{' '}
                <span className="font-mono bg-white/70 px-1 rounded">backup_request</span> com as
                opções escolhidas; o agente pega em até 30s, executa, reporta o progresso e devolve o
                status. Nenhuma porta precisa ser aberta no cliente.
              </div>

              {renderProgress()}
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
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

              <div className="rounded-2xl bg-[#16263f] text-white p-3.5 sm:p-5">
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

          <div className="rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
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
                    ['*.dump.enc', 'dump do banco criptografado'],
                    ['*.globais.sql.enc', 'roles e permissões'],
                    ['*.storage.zip.enc', 'arquivos dos buckets'],
                    ['manifesto.json', 'hashes e versões (sem caminhos)'],
                    ['CHECKSUMS.sha256', 'conferência do ciphertext'],
                    ['descriptografar.js', 'Node.js 18+'],
                    ['RESTAURAR.ps1', 'script guiado'],
                  ].map(([name, description]) => (
                    <div
                      key={name}
                      className="p-2.5 rounded-lg bg-slate-50 border border-[#e3e8f2]"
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
              <div className="w-full md:w-72 shrink-0 rounded-xl border border-[#e3e8f2] p-4">
                <div className="text-xs text-slate-500">Backup de origem</div>
                <select
                  value={kitSource}
                  onChange={(event) => setKitSource(event.target.value)}
                  className="mt-1 min-h-[44px] w-full min-w-0 rounded-lg border border-[#e3e8f2] px-2 py-2 text-xs md:min-h-0"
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
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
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
                <BtnAcao
                  slug="backup.create"
                  onClick={() => generateKit()}
                  disabled={!canManage || kitLoading || kit?.status === 'pending' || kit?.status === 'running'}
                  className={BTN_PRIMARY + ' mt-3 w-full min-h-[44px] md:min-h-0'}
                >
                  {kitLoading ? <Loader2 size={15} className="animate-spin" /> : <FileArchive size={15} />}
                  Gerar kit (.zip) e enviar ao Drive
                </BtnAcao>
                <div className="text-[10px] text-slate-400 mt-2 text-center">
                  Download único · funciona offline
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'agendamento' && (
        <div className="space-y-4">
          {legacySchedules && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div className="text-sm text-amber-900">
                <b>Regras antigas detectadas.</b> Elas continuam valendo no agente.
                Importe para o novo editor para editar horário, dias e tipo de cada uma.
              </div>
              <BtnAcao
                slug="backup.create"
                onClick={importLegacySchedules}
                disabled={!canManage || savingSchedules}
                className={BTN_PRIMARY + ' shrink-0 min-h-[44px] md:min-h-0'}
              >
                Importar para o novo editor
              </BtnAcao>
            </div>
          )}

          <div className="grid lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <h2 className="font-bold text-lg text-slate-900">Horários programados</h2>
                  <p className="text-sm text-slate-500">
                    Cada horário tem dias, tipo e estado próprios.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <button
                      onClick={() => setPresetOpen((open) => !open)}
                      disabled={!canManage}
                      className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
                    >
                      + Presets
                    </button>
                    {presetOpen && (
                      <div className="absolute left-0 top-full z-20 mt-1 w-56 max-w-[calc(100vw-3rem)] rounded-xl border border-[#e3e8f2] bg-white p-1.5 shadow-lg sm:left-auto sm:right-0">
                        {BACKUP_SCHEDULE_PRESETS.map((preset) => (
                          <BtnAcao
                            slug="backup.create"
                            key={preset.id}
                            onClick={() => applyPreset(preset.id)}
                            className="flex min-h-[44px] w-full flex-col justify-center text-left px-3 py-2 rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-100 md:min-h-0"
                          >
                            {preset.label}
                            <span className="block text-[11px] font-normal text-slate-400">
                              {preset.items
                                .map((item) => `${item.time} ${scheduleDaysLabel(item.days)}`)
                                .join(' · ')}
                            </span>
                          </BtnAcao>
                        ))}
                      </div>
                    )}
                  </div>
                  <BtnAcao
                    slug="backup.create"
                    onClick={openNewSchedule}
                    disabled={!canManage}
                    className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}
                  >
                    <Plus size={14} /> Adicionar horário
                  </BtnAcao>
                  <label className="flex items-center gap-2 text-sm font-semibold text-slate-600">
                    <span>Agenda ativa</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.schedule_enabled}
                      aria-label="Agenda ativa"
                      onClick={toggleMaster}
                      disabled={!canManage}
                      className={`relative h-6 w-11 shrink-0 rounded-full transition before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] disabled:opacity-50 ${
                        prefs.schedule_enabled ? 'bg-emerald-500' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                          prefs.schedule_enabled ? 'translate-x-[22px]' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </label>
                </div>
              </div>

              {!prefs.schedule_enabled && (
                <div className="mt-4 p-3 rounded-xl bg-slate-100 border border-[#e3e8f2] text-sm text-slate-600 flex items-center gap-2">
                  <AlertTriangle size={15} className="text-amber-600" />
                  Agenda pausada. Nenhum horário será executado até religar o interruptor.
                </div>
              )}
              {conflictIds.size > 0 && (
                <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex items-start gap-2">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                  <span>
                    {conflictIds.size} horário(s) com o mesmo horário e dias sobrepostos. O
                    agente agrupa a execução, mas o ideal é manter um horário por vez.
                  </span>
                </div>
              )}

              <div className="mt-4 space-y-2">
                {scheduleList.length === 0 && (
                  <div className="rounded-xl border border-dashed border-[#e3e8f2] p-4 sm:p-8 text-center">
                    <CalendarClock size={28} className="mx-auto text-slate-300" />
                    <div className="mt-2 font-bold text-slate-700">Nenhum horário na agenda</div>
                    <p className="text-sm text-slate-500 mt-1">
                      Adicione um horário ou use um preset para começar.
                    </p>
                    <BtnAcao
                      slug="backup.create"
                      onClick={openNewSchedule}
                      disabled={!canManage}
                      className={BTN_PRIMARY + ' mt-3 min-h-[44px] md:min-h-0'}
                    >
                      + Adicionar horário
                    </BtnAcao>
                  </div>
                )}

                {scheduleList.map((schedule) => {
                  const conflict = conflictIds.has(schedule.id)
                  const next = prefs.schedule_enabled
                    ? nextScheduleRuns([schedule], true, 1)[0]
                    : undefined
                  return (
                    <div
                      key={schedule.id}
                      className={`rounded-xl border p-3.5 ${
                        conflict
                          ? 'border-amber-300 bg-amber-50/40'
                          : !schedule.enabled
                            ? 'border-[#e3e8f2] bg-slate-50'
                            : 'border-[#e3e8f2] bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-start gap-3">
                        <div className="w-[62px] shrink-0 text-xl font-black tabular-nums text-slate-900 leading-tight">
                          {schedule.time}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="min-w-0 break-words font-bold text-slate-900">
                              {schedule.name}
                            </span>
                            <Pill tone={SCHEDULE_MODE_TONES[schedule.mode]}>
                              {SCHEDULE_MODE_LABELS[schedule.mode]}
                            </Pill>
                            {conflict && (
                              <Pill tone="amber">
                                <AlertTriangle size={10} /> conflito
                              </Pill>
                            )}
                            {!schedule.enabled && <Pill tone="slate">Pausado</Pill>}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {scheduleDaysLabel(schedule.days)} ·{' '}
                            {!schedule.enabled
                              ? 'não será executado'
                              : !prefs.schedule_enabled
                                ? 'agenda pausada'
                                : `próximo ${formatScheduleWhen(next?.date || null)}`}
                          </div>
                          {schedule.legacyCron && (
                            <div className="ij-break text-[10px] text-slate-400 font-mono mt-0.5">
                              legado: {schedule.legacyCron}
                            </div>
                          )}
                        </div>
                        <div className="flex w-full shrink-0 items-center justify-between gap-2 sm:w-auto sm:justify-start">
                          <div className="flex min-h-[44px] items-center gap-2 rounded-lg border border-[#e3e8f2] bg-slate-50/70 px-2 py-1 md:min-h-0">
                            <span className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
                              {schedule.enabled ? 'Ativo' : 'Pausado'}
                            </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={schedule.enabled}
                            aria-label={`Ativar ${schedule.name}`}
                            onClick={() => toggleSchedule(schedule)}
                            disabled={!canManage}
                            className={`relative h-5 w-9 shrink-0 rounded-full transition before:absolute before:-inset-3 before:content-[''] disabled:opacity-50 ${
                              schedule.enabled ? 'bg-emerald-500' : 'bg-slate-300'
                            }`}
                          >
                            <span
                              className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${
                                schedule.enabled ? 'translate-x-[18px]' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                          </div>
                          <div className="flex items-center gap-0.5 border-l border-[#e3e8f2] pl-2">
                          <button
                            onClick={() => openEditSchedule(schedule)}
                            disabled={!canManage}
                            title="Editar horário"
                            className={BTN_ICON + ' grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto'}
                          >
                            <Pencil size={14} />
                          </button>
                          <BtnAcao
                            slug="backup.create"
                            onClick={() => removeSchedule(schedule)}
                            disabled={!canManage}
                            title="Remover horário"
                            className={BTN_ICON_DANGER + ' grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto'}
                          >
                            <Trash2 size={14} />
                          </BtnAcao>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="mt-4 rounded-xl bg-slate-50 border border-[#e3e8f2] p-3">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">
                  <span>Densidade semanal</span>
                  <span className="normal-case tracking-normal font-semibold text-slate-500">
                    {activeSchedules.length} ativo(s)
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {WEEKDAY_SHORT.map((label, day) => (
                    <div key={`${label}-${day}`} className="text-center">
                      <div className="text-[10px] font-bold text-slate-500">{label}</div>
                      <div
                        className={`mt-1 h-7 rounded-md grid place-items-center text-xs font-bold ${
                          weekCounts[day]
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-white border border-[#e3e8f2] text-slate-300'
                        }`}
                      >
                        {weekCounts[day] || '·'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-2 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <span className="inline-flex items-center gap-1.5">
                  {savingSchedules ? (
                    <>
                      <Loader2 size={12} className="animate-spin" /> Salvando...
                    </>
                  ) : schedulesDirty ? (
                    'Alterações pendentes'
                  ) : (
                    <>
                      <CheckCircle2 size={12} className="text-emerald-600" /> Tudo salvo no
                      servidor
                    </>
                  )}
                </span>
                <button
                  onClick={() => setTab('backup')}
                  className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}
                >
                  Ver preferências do backup
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
                <h3 className="font-bold text-slate-900 mb-1">Próximas execuções</h3>
                <p className="text-xs text-slate-500 mb-3">
                  Fuso do agente: America/Sao_Paulo.
                </p>
                {nextRuns.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    {prefs.schedule_enabled
                      ? 'Nenhum horário ativo. Adicione um horário para ver a prévia.'
                      : 'Agenda pausada pelo interruptor mestre.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {nextRuns.map((run) => (
                      <div
                        key={`${run.schedule.id}-${run.date.getTime()}`}
                        className="flex items-center gap-3 p-2.5 rounded-xl border border-[#e3e8f2]"
                      >
                        <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 grid place-items-center shrink-0">
                          <CalendarDays size={16} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {run.schedule.name}
                          </div>
                          <div className="text-xs text-slate-500">
                            {formatScheduleWhen(run.date)}
                          </div>
                        </div>
                        <Pill tone={SCHEDULE_MODE_TONES[run.schedule.mode]}>
                          {run.schedule.mode === 'padrao'
                            ? MODE_LABELS[prefs.mode] || 'Padrão'
                            : SCHEDULE_MODE_LABELS[run.schedule.mode]}
                        </Pill>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-[#16263f] text-white p-3.5 sm:p-5">
                <h3 className="font-bold">Como a agenda funciona</h3>
                <div className="mt-3 space-y-2.5 text-sm text-slate-300">
                  <p>
                    <b className="text-white">Fila única.</b> Se já houver backup rodando, o
                    próximo horário espera em vez de ser descartado.
                  </p>
                  <p>
                    <b className="text-white">Tipo por horário.</b> “Padrão” usa as preferências
                    da aba Backup; os demais sobrescrevem só aquele disparo.
                  </p>
                  <p>
                    <b className="text-white">Interruptor mestre.</b> Pausa a agenda inteira sem
                    apagar nenhum horário.
                  </p>
                  <p>
                    <b className="text-white">Criptografia.</b> Todo arquivo sai do agente em
                    AES-256-GCM e o manifesto não expõe caminhos do Storage.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
                <h3 className="font-bold text-slate-900 mb-2">Resumo da agenda</h3>
                <ul className="text-sm space-y-2 text-slate-600">
                  <li className="flex justify-between">
                    <span>Horários cadastrados</span>
                    <b>{scheduleList.length}</b>
                  </li>
                  <li className="flex justify-between">
                    <span>Ativos</span>
                    <b>{activeSchedules.length}</b>
                  </li>
                  <li className="flex justify-between">
                    <span>Estado</span>
                    <b>{prefs.schedule_enabled ? 'Ligada' : 'Pausada'}</b>
                  </li>
                  <li className="flex justify-between">
                    <span>Retenção</span>
                    <b>{retentionLabel(prefs.retention)}</b>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          {scheduleEditorOpen && scheduleDraft && (
            <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
              <div
                className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
                onClick={closeScheduleEditor}
              />
              <div className="relative flex max-h-[calc(100dvh-1rem)] w-full flex-col sm:max-h-[calc(100dvh-2rem)] overflow-hidden rounded-t-2xl border border-[#e3e8f2] bg-white shadow-2xl sm:max-w-2xl sm:rounded-2xl">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-3.5 sm:p-5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={SETTINGS_SECTION_ICON}>
                      <CalendarClock size={16} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-lg font-bold text-slate-900">
                        {scheduleList.some((item) => item.id === scheduleDraft.id)
                          ? 'Editar horário'
                          : 'Novo horário'}
                      </h3>
                      <p className="text-xs text-slate-500">
                        O agente executa no fuso America/Sao_Paulo.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={closeScheduleEditor}
                    className={BTN_ICON + ' grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto'}
                    aria-label="Fechar"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
                  <FormSection title="Identificação" icon={CalendarClock}>
                    <div>
                      <label className={SETTINGS_LABEL}>
                        Nome
                      </label>
                      <input
                        type="text"
                        value={scheduleDraft.name}
                        maxLength={40}
                        placeholder={`Backup ${scheduleDraft.time}`}
                        onChange={(event) =>
                          setScheduleDraft((prev) =>
                            prev ? { ...prev, name: event.target.value } : prev
                          )
                        }
                        className={SETTINGS_INPUT}
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className={SETTINGS_LABEL}>
                          Horário
                        </label>
                        <input
                          type="time"
                          value={scheduleDraft.time}
                          onChange={(event) =>
                            setScheduleDraft((prev) =>
                              prev ? { ...prev, time: event.target.value } : prev
                            )
                          }
                          className={SETTINGS_INPUT}
                        />
                      </div>
                      <div>
                        <div className={SETTINGS_LABEL}>
                          Estado
                        </div>
                        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-[#e3e8f2] p-2.5 md:min-h-0">
                          <input
                            type="checkbox"
                            checked={scheduleDraft.enabled}
                            onChange={(event) =>
                              setScheduleDraft((prev) =>
                                prev ? { ...prev, enabled: event.target.checked } : prev
                              )
                            }
                            className="accent-emerald-600"
                          />
                          <span className="text-sm font-semibold text-slate-700">
                            {scheduleDraft.enabled ? 'Ativo' : 'Pausado'}
                          </span>
                        </label>
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="Recorrência" icon={CalendarDays}>
                    <div>
                      <div className={SETTINGS_LABEL}>
                        Dias da semana
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                      {BACKUP_SCHEDULE_DAY_LETTERS.map((letter, day) => {
                        const active = scheduleDraft.days.includes(day)
                        return (
                          <button
                            key={`${letter}-${day}`}
                            type="button"
                            aria-pressed={active}
                            title={BACKUP_SCHEDULE_DAY_LABELS[day]}
                            onClick={() =>
                              setScheduleDraft((prev) => {
                                if (!prev) return prev
                                const days = active
                                  ? prev.days.filter((value) => value !== day)
                                  : [...prev.days, day]
                                return { ...prev, days }
                              })
                            }
                            className={`${active ? BTN_CHIP_ACTIVE : BTN_CHIP} h-11 w-11 justify-center px-0 md:h-9 md:w-9`}
                          >
                            {letter}
                          </button>
                        )
                      })}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                      {[
                        ['Todos', [0, 1, 2, 3, 4, 5, 6]],
                        ['Dias úteis', [1, 2, 3, 4, 5]],
                        ['Fim de semana', [0, 6]],
                      ].map(([label, days]) => (
                        <button
                          key={label as string}
                          type="button"
                          onClick={() =>
                            setScheduleDraft((prev) =>
                              prev ? { ...prev, days: days as number[] } : prev
                            )
                          }
                          className="inline-flex min-h-[44px] items-center rounded-md bg-slate-100 px-3 py-1 font-semibold text-slate-600 hover:bg-slate-200 md:min-h-0 md:px-2"
                        >
                          {label as string}
                        </button>
                      ))}
                      <span className="ml-auto text-slate-400 self-center">
                        {scheduleDraft.days.length === 0
                          ? 'Escolha pelo menos um dia'
                          : scheduleDaysLabel(scheduleDraft.days)}
                      </span>
                    </div>
                    </div>
                  </FormSection>

                  <FormSection title="Conteúdo do backup" icon={FileArchive}>
                    <div>
                      <div className={SETTINGS_LABEL}>
                        Tipo deste horário
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {BACKUP_SCHEDULE_MODES.map((mode) => (
                        <label
                          key={mode}
                          className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer ${
                            scheduleDraft.mode === mode
                              ? 'border-emerald-300 bg-emerald-50/50'
                              : 'border-[#e3e8f2]'
                          }`}
                        >
                          <input
                            type="radio"
                            name="schedule-mode"
                            value={mode}
                            checked={scheduleDraft.mode === mode}
                            onChange={() =>
                              setScheduleDraft((prev) =>
                                prev ? { ...prev, mode } : prev
                              )
                            }
                            className="mt-1 accent-emerald-600"
                          />
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              {SCHEDULE_MODE_LABELS[mode]}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {mode === 'padrao'
                                ? 'Usa as preferências da aba Backup'
                                : mode === 'completo'
                                  ? 'Banco + Storage'
                                  : mode === 'banco'
                                    ? 'Só o dump do banco'
                                    : 'Só o ZIP do Storage'}
                            </div>
                          </div>
                        </label>
                      ))}
                    </div>
                    </div>
                  </FormSection>

                  {draftConflicts.length > 0 && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
                      <b>Conflito:</b> já existe horário ativo às {scheduleDraft.time} em{' '}
                      {draftConflicts.map((item) => item.name).join(', ')}. O agente agrupa, mas
                      revise para evitar execução duplicada.
                    </div>
                  )}
                  {draftConflicts.length === 0 && draftNear && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-[#e3e8f2] text-sm text-slate-600">
                      Perto de <b>{draftNear.name}</b> ({draftNear.time}). O agente pode enfileirar
                      um logo após o outro.
                    </div>
                  )}
                </div>

                <ModalFooter className="px-4 sm:px-5">
                  <button
                    onClick={closeScheduleEditor}
                    className={BTN_SECONDARY + ' min-h-[44px] md:min-h-0'}
                  >
                    <X size={16} />
                    Cancelar
                  </button>
                  <BtnAcao
                    slug="backup.create"
                    onClick={saveScheduleDraft}
                    disabled={!canManage || savingSchedules}
                    className={BTN_PRIMARY_FOOTER + ' min-h-[44px] md:min-h-0'}
                  >
                    {savingSchedules ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={16} />
                    )}
                    Salvar
                  </BtnAcao>
                </ModalFooter>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'destinos' && (
        <div className="space-y-4">
          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-white border border-[#e3e8f2] flex items-center justify-center">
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
                <div className="ij-break mt-2 text-xs text-emerald-700 font-semibold">{drive.email}</div>
              )}
              {drive?.error && (
                <div className="ij-break mt-2 text-xs text-amber-700">{drive.error}</div>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <BtnAcao
                  slug="settings.update"
                  onClick={connectDrive}
                  className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}
                >
                  {drive?.connected ? 'Reconectar' : 'Conectar Google Drive'}
                </BtnAcao>
                <button
                  onClick={testDrive}
                  disabled={testingDrive || !drive?.connected}
                  className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
                >
                  {testingDrive ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  Testar envio
                </button>
                <BtnAcao
                  slug="settings.update"
                  onClick={repairDrive}
                  disabled={repairingDrive || !drive?.connected}
                  className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
                >
                  {repairingDrive ? <Loader2 size={14} className="animate-spin" /> : <RotateCw size={14} />}
                  Corrigir pastas
                </BtnAcao>
                {folderUrl && (
                  <a
                    href={folderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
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

            <div className="rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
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

            <div className="rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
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

            <div className="rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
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
        <div className="rounded-2xl bg-white border border-[#e3e8f2] overflow-hidden min-w-0">
          <div className="p-3.5 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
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
                className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[#e3e8f2] px-3 py-2 text-sm md:min-h-0 sm:flex-none"
              >
                <option value="todos">Todos os status</option>
                <option value="success">Sucesso</option>
                <option value="error">Falha</option>
              </select>
              <select
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value as 'todos' | 'manual' | 'auto')}
                className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[#e3e8f2] px-3 py-2 text-sm md:min-h-0 sm:flex-none"
              >
                <option value="todos">Todos os tipos</option>
                <option value="auto">Automático</option>
                <option value="manual">Manual</option>
              </select>
              <button
                onClick={exportCsv}
                className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
              >
                Exportar CSV
              </button>
              <button
                onClick={() => void loadHistory()}
                className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
              >
                <RefreshCw size={14} className={historyLoading ? 'animate-spin' : ''} /> Atualizar
              </button>
            </div>
          </div>
          {/* Mobile: cards empilhados (a tabela cortava as colunas) */}
          <div className="divide-y divide-slate-100 lg:hidden">
            {filteredHistory.map((item, index) => (
              <div key={item.id || `${item.file_name}-${index}`} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-xs break-all" title={item.file_name || ''}>
                    {item.file_name || '-'}
                  </span>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <HistoryStatusPill item={item} />
                    <Pill tone={item.type === 'manual' ? 'slate' : 'blue'}>
                      {TYPE_LABELS[String(item.type || '').toLowerCase()] || item.type || '-'}
                    </Pill>
                  </div>
                </div>
                <div className="text-xs text-slate-500">{fmtDate(item.created_at)}</div>
                <div className="grid grid-cols-3 gap-2 text-xs [&>div]:min-w-0 [&_div]:break-words">
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400">Tamanho</div>
                    <div className="font-medium text-slate-700">{fmtBytes(item.size_bytes)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400">Integridade</div>
                    <div className="font-medium">
                      <HistoryIntegrity item={item} />
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400">Destinos</div>
                    <div className="font-medium text-slate-700">
                      {Array.isArray(item.destinations) && item.destinations.length
                        ? item.destinations
                            .map((d) =>
                              d === 'google_drive' ? 'Drive' : d === 'local' ? 'Local' : d
                            )
                            .join(' + ')
                        : '-'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {item.drive_link && (
                    <a
                      href={item.drive_link}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-blue-600 hover:underline md:min-h-0"
                    >
                      <ExternalLink size={12} /> Drive
                    </a>
                  )}
                  {item.status === 'success' && item.file_name && (
                    <BtnAcao
                      slug="backup.create"
                      onClick={() => {
                        setKitSource(item.file_name || '')
                        setTab('backup')
                        void generateKit(item.file_name || '')
                      }}
                      disabled={kit?.status === 'pending' || kit?.status === 'running'}
                      className={BTN_TILE_INFO + ' min-h-[44px] md:min-h-[40px]'}
                    >
                      Kit portátil
                    </BtnAcao>
                  )}
                </div>
              </div>
            ))}
            {filteredHistory.length === 0 && (
              <div className="px-4 py-4 sm:py-8 text-center text-slate-500 text-sm">
                {historyLoading
                  ? 'Carregando...'
                  : 'Nenhum backup encontrado com os filtros atuais.'}
              </div>
            )}
          </div>
          {/* Desktop/tablet: tabela com largura minima e rolagem horizontal */}
          <div className="ij-table-wrap syn-scroll hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wide">
                <tr>
                  <th className="px-4 py-3 text-left">Arquivo</th>
                  <th className="px-4 py-3 text-left">Data</th>
                  <th className="px-4 py-3 text-left">Status</th>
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
                    <td
                      className="px-4 py-3 font-mono text-xs whitespace-nowrap"
                      title={item.file_name || ''}
                    >
                      {item.file_name || '-'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{fmtDate(item.created_at)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <HistoryStatusPill item={item} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Pill tone={item.type === 'manual' ? 'slate' : 'blue'}>
                        {TYPE_LABELS[String(item.type || '').toLowerCase()] || item.type || '-'}
                      </Pill>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{fmtBytes(item.size_bytes)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <HistoryIntegrity item={item} />
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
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
                          className="text-blue-600 font-semibold mr-3 hover:underline inline-flex items-center gap-1"
                        >
                          <ExternalLink size={12} /> Drive
                        </a>
                      )}
                      {item.status === 'success' && item.file_name && (
                        <BtnAcao
                          slug="backup.create"
                          onClick={() => {
                            setKitSource(item.file_name || '')
                            setTab('backup')
                            void generateKit(item.file_name || '')
                          }}
                          disabled={kit?.status === 'pending' || kit?.status === 'running'}
                          className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}
                        >
                          Kit portátil
                        </BtnAcao>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredHistory.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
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
            <div className="lg:col-span-2 rounded-2xl bg-white border border-[#e3e8f2] p-3.5 sm:p-5">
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
                      index === 0 ? 'border-emerald-200 bg-emerald-50' : 'border-[#e3e8f2]'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm ${
                        index === 0 ? 'bg-gradient-to-br from-[#2563eb] to-[#06b6d4] text-white' : 'bg-slate-200 text-slate-700'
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
              <div className="mt-3 p-4 rounded-xl bg-slate-50 border border-[#e3e8f2] text-sm text-slate-700">
                <b>O que o backup de dados não reconstrói:</b> {BACKUP_NOT_RESTORED_NOTICE}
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
                    className="block min-h-[44px] w-full min-w-0 py-2 text-sm md:min-h-0"
                  />
                  <BtnAcao
                    slug="backup.restore"
                    onClick={runRestore}
                    disabled={!canRestore || restoreLoading || !restoreFile}
                    className={BTN_PRIMARY + ' whitespace-nowrap min-h-[44px] md:min-h-0'}
                  >
                    {restoreLoading ? <Loader2 size={15} className="animate-spin" /> : <UploadCloud size={15} />}
                    Restaurar
                  </BtnAcao>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[#16263f] text-white p-3.5 sm:p-5">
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
