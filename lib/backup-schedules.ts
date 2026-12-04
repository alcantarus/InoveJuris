/**
 * Agenda multipla de backups.
 *
 * A lista fica em `system_settings.backup_schedules` e e lida tanto pela UI
 * quanto pelo agente local. Cada item tem horario, dias, tipo e um interruptor
 * proprio. O agente executa no fuso America/Sao_Paulo.
 *
 * Compatibilidade: regras antigas (com `cron` e/ou `days` como texto) continuam
 * sendo lidas e convertidas para o mesmo formato. Nao ha migracao de schema.
 */

export type BackupScheduleMode = 'padrao' | 'completo' | 'banco' | 'storage'

export type BackupSchedule = {
  id: string
  name: string
  /** HH:MM no fuso do agente. */
  time: string
  /** 0 = domingo ... 6 = sabado. */
  days: number[]
  mode: BackupScheduleMode
  enabled: boolean
  /** Expressao original de regras antigas; nao e gravada pelo editor novo. */
  legacyCron?: string
}

export type BackupScheduleInput = Partial<BackupSchedule> & {
  time?: string
  days?: Array<number | string>
  cron?: string
  enabled?: boolean | string
}

export const BACKUP_SCHEDULE_MODES: BackupScheduleMode[] = [
  'padrao',
  'completo',
  'banco',
  'storage',
]

export const BACKUP_SCHEDULE_DAY_LABELS = [
  'Domingo',
  'Segunda',
  'Terca',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sabado',
] as const

export const BACKUP_SCHEDULE_DAY_LETTERS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const

export const BACKUP_SCHEDULE_PRESETS: Array<{
  id: string
  label: string
  items: Array<Omit<BackupSchedule, 'id'>>
}> = [
  {
    id: 'uteis',
    label: '+ Dias uteis 12:00',
    items: [
      {
        name: 'Meio-dia',
        time: '12:00',
        days: [1, 2, 3, 4, 5],
        mode: 'banco',
        enabled: true,
      },
    ],
  },
  {
    id: 'tres',
    label: '+ 3x ao dia',
    items: [
      { name: 'Manha', time: '06:00', days: [0, 1, 2, 3, 4, 5, 6], mode: 'completo', enabled: true },
      { name: 'Meio-dia', time: '12:00', days: [0, 1, 2, 3, 4, 5, 6], mode: 'banco', enabled: true },
      { name: 'Fim do dia', time: '18:00', days: [0, 1, 2, 3, 4, 5, 6], mode: 'completo', enabled: true },
    ],
  },
  {
    id: 'fim',
    label: '+ Fim de semana',
    items: [
      { name: 'Fim de semana', time: '08:00', days: [0, 6], mode: 'completo', enabled: true },
    ],
  },
]

function asRecord(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  if (value && typeof value === 'object' && Array.isArray((value as any).items)) {
    return (value as any).items
  }
  return []
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    if (value.toLowerCase() === 'true') return true
    if (value.toLowerCase() === 'false') return false
  }
  return fallback
}

export function normalizeTime(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/)
  return match ? match[0] : null
}

export function normalizeDays(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const days = new Set<number>()
  for (const item of value) {
    const day = Number(item)
    if (!Number.isFinite(day)) continue
    const normalized = ((Math.trunc(day) % 7) + 7) % 7
    days.add(normalized)
  }
  return [...days].sort((a, b) => a - b)
}

function parseCronNumberList(token: string, min: number, max: number): number[] | null {
  if (!token || token === '*') return null
  const out = new Set<number>()
  for (const part of token.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const stepMatch = trimmed.match(/^(\d+)-(\d+)\/(\d+)$/)
    if (stepMatch) {
      const start = Number(stepMatch[1])
      const end = Number(stepMatch[2])
      const step = Number(stepMatch[3])
      if (step <= 0) return null
      for (let value = start; value <= end; value += step) {
        if (value < min || value > max) return null
        out.add(value)
      }
      continue
    }
    const rangeMatch = trimmed.match(/^(\d+)-(\d+)$/)
    if (rangeMatch) {
      const start = Number(rangeMatch[1])
      const end = Number(rangeMatch[2])
      if (start > end) return null
      for (let value = start; value <= end; value += 1) {
        if (value < min || value > max) return null
        out.add(value)
      }
      continue
    }
    const value = Number(trimmed)
    if (!Number.isFinite(value) || value < min || value > max) return null
    out.add(value)
  }
  return out.size ? [...out].sort((a, b) => a - b) : null
}

/**
 * Le expressoes cron simples (as usadas pelo editor antigo). Retorna uma
 * entrada por horario; `dow` aceita 0-6 e 7 (domingo).
 */
export function parseSimpleCron(cron: string): {
  times: Array<{ hour: number; minute: number }>
  days: number[]
} | null {
  const parts = String(cron || '').trim().split(/\s+/)
  if (parts.length < 5) return null
  const [minuteToken, hourToken, domToken, monthToken, dowToken] = parts
  if (domToken !== '*' || monthToken !== '*') return null

  const minutes = parseCronNumberList(minuteToken, 0, 59)
  const hours = parseCronNumberList(hourToken, 0, 23)
  if (!minutes || !hours) return null

  let days = [0, 1, 2, 3, 4, 5, 6]
  if (dowToken !== '*') {
    const parsed = parseCronNumberList(dowToken, 0, 7)
    if (!parsed) return null
    days = [...new Set(parsed.map((day) => (day === 7 ? 0 : day)))].sort((a, b) => a - b)
  }

  const times: Array<{ hour: number; minute: number }> = []
  for (const hour of hours) {
    for (const minute of minutes) times.push({ hour, minute })
  }
  return { times: times.sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute)), days }
}

function idFor(input: Record<string, unknown>, time: string, days: number[], index: number) {
  const raw = input.id
  if (typeof raw === 'string' && raw.trim()) return raw.trim().slice(0, 80)
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw)
  const cron = typeof input.cron === 'string' ? input.cron.trim() : ''
  if (cron) return `legacy:${cron}:${index}`
  return `sched:${time}:${days.join('')}:${index}`
}

function modeFor(value: unknown): BackupScheduleMode {
  return BACKUP_SCHEDULE_MODES.includes(value as BackupScheduleMode)
    ? (value as BackupScheduleMode)
    : 'padrao'
}

/**
 * Normaliza a lista vinda do banco. Uma regra antiga com cron de varios
 * horarios (ex.: 12h) vira varias regras, para o editor mostrar cada horario.
 */
export function normalizeBackupSchedules(value: unknown): BackupSchedule[] {
  const items = asArray(value)
  const result: BackupSchedule[] = []
  const usedIds = new Set<string>()

  items.forEach((item, index) => {
    const input = asRecord(item)
    const cron = typeof input.cron === 'string' ? input.cron.trim() : ''
    const storedTime = normalizeTime(input.time)
    const storedDays = normalizeDays(input.days)
    const enabled = asBoolean(input.enabled, true)
    const mode = modeFor(input.mode)
    const name =
      typeof input.name === 'string' && input.name.trim()
        ? input.name.trim().slice(0, 40)
        : ''

    const parsed = cron && (!storedTime || storedDays.length === 0) ? parseSimpleCron(cron) : null
    const times = parsed
      ? parsed.times
      : [{ hour: Number((storedTime || '02:00').slice(0, 2)), minute: Number((storedTime || '02:00').slice(3, 5)) }]
    const days = storedDays.length ? storedDays : parsed?.days?.length ? parsed.days : [0, 1, 2, 3, 4, 5, 6]

    for (const { hour, minute } of times) {
      if (!Number.isFinite(hour) || !Number.isFinite(minute)) continue
      const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
      let id = idFor(input, time, days, index)
      if (usedIds.has(id)) id = `${id}:${index}`
      usedIds.add(id)
      result.push({
        id,
        name: name || `Backup ${time}`,
        time,
        days: [...days].sort((a, b) => a - b),
        mode,
        enabled,
        ...(cron && parsed ? { legacyCron: cron } : {}),
      })
    }
  })

  return result.sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name))
}

/** Formato enxuto que o editor grava. */
export function toStoredSchedules(schedules: BackupSchedule[]) {
  return schedules
    .map((schedule) => ({
      id: schedule.id,
      name: schedule.name.trim().slice(0, 40) || `Backup ${schedule.time}`,
      time: normalizeTime(schedule.time) || '02:00',
      days: normalizeDays(schedule.days),
      mode: modeFor(schedule.mode),
      enabled: schedule.enabled !== false,
    }))
    .filter((schedule) => schedule.days.length > 0)
    .sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name))
}

/** Uma lista e "legada" quando ainda tem cron ou nao tem os campos do editor novo. */
export function isLegacyScheduleList(value: unknown): boolean {
  const items = asArray(value)
  return items.some((item) => {
    const input = asRecord(item)
    return (
      typeof input.cron === 'string' ||
      !Array.isArray(input.days) ||
      !('mode' in input) ||
      !('enabled' in input)
    )
  })
}

export function scheduleCron(schedule: Pick<BackupSchedule, 'time' | 'days'>): string {
  const [rawHour, rawMinute] = schedule.time.split(':').map(Number)
  const hour = Number.isFinite(rawHour) ? rawHour : 2
  const minute = Number.isFinite(rawMinute) ? rawMinute : 0
  const days = normalizeDays(schedule.days)
  const dow = days.length === 7 || days.length === 0 ? '*' : days.join(',')
  return `${String(minute).padStart(2, '0')} ${String(hour).padStart(2, '0')} * * ${dow}`
}

export function scheduleDaysLabel(days: number[]): string {
  const set = normalizeDays(days)
  if (set.length === 7) return 'Todos os dias'
  if (set.length === 5 && [1, 2, 3, 4, 5].every((day) => set.includes(day))) return 'Dias uteis'
  if (set.length === 2 && set.includes(0) && set.includes(6)) return 'Fim de semana'
  if (set.length === 0) return 'Nenhum dia'
  return set.map((day) => BACKUP_SCHEDULE_DAY_LABELS[day].slice(0, 3)).join(', ')
}

/** Ocorrencias futuras de uma regra, no fuso local do navegador/agente. */
export function nextScheduleOccurrences(
  schedule: Pick<BackupSchedule, 'time' | 'days'>,
  count = 3,
  from = new Date()
): Date[] {
  const [hour, minute] = schedule.time.split(':').map(Number)
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return []
  const days = normalizeDays(schedule.days)
  if (days.length === 0) return []

  const out: Date[] = []
  for (let offset = 0; offset < 56 && out.length < count; offset += 1) {
    const date = new Date(
      from.getFullYear(),
      from.getMonth(),
      from.getDate() + offset,
      hour,
      minute,
      0,
      0
    )
    if (date <= from) continue
    if (!days.includes(date.getDay())) continue
    out.push(date)
  }
  return out
}

export function nextScheduleRuns(
  schedules: BackupSchedule[],
  masterEnabled: boolean,
  limit = 6,
  from = new Date()
): Array<{ date: Date; schedule: BackupSchedule }> {
  if (!masterEnabled) return []
  const items: Array<{ date: Date; schedule: BackupSchedule }> = []
  for (const schedule of schedules) {
    if (!schedule.enabled) continue
    for (const date of nextScheduleOccurrences(schedule, 2, from)) {
      items.push({ date, schedule })
    }
  }
  return items.sort((a, b) => a.date.getTime() - b.date.getTime()).slice(0, limit)
}

/** IDs de regras ativas com mesmo horario e dias sobrepostos. */
export function scheduleConflicts(schedules: BackupSchedule[]): Set<string> {
  const conflicts = new Set<string>()
  const enabled = schedules.filter((schedule) => schedule.enabled)
  for (let i = 0; i < enabled.length; i += 1) {
    for (let j = i + 1; j < enabled.length; j += 1) {
      const a = enabled[i]
      const b = enabled[j]
      if (a.time !== b.time) continue
      if (!a.days.some((day) => b.days.includes(day))) continue
      conflicts.add(a.id)
      conflicts.add(b.id)
    }
  }
  return conflicts
}

export function findNearScheduleConflict(
  schedule: BackupSchedule,
  schedules: BackupSchedule[],
  minutes = 10
): BackupSchedule | null {
  const [hour, minute] = schedule.time.split(':').map(Number)
  const target = hour * 60 + minute
  for (const other of schedules) {
    if (other.id === schedule.id || !other.enabled) continue
    if (other.time === schedule.time) continue
    const [otherHour, otherMinute] = other.time.split(':').map(Number)
    const distance = Math.abs(otherHour * 60 + otherMinute - target)
    if (distance <= minutes) return other
  }
  return null
}

export function weeklyScheduleCounts(
  schedules: BackupSchedule[],
  masterEnabled: boolean
): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0]
  if (!masterEnabled) return counts
  for (const schedule of schedules) {
    if (!schedule.enabled) continue
    for (const day of schedule.days) counts[day] += 1
  }
  return counts
}

export function formatScheduleWhen(date: Date | null): string {
  if (!date) return '—'
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(date)
  target.setHours(0, 0, 0, 0)
  const diff = Math.round((target.getTime() - today.getTime()) / 86400000)
  const prefix =
    diff === 0
      ? 'Hoje'
      : diff === 1
        ? 'Amanha'
        : date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  return `${prefix}, ${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes()
  ).padStart(2, '0')}`
}
