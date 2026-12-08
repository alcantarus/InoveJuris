/**
 * Central de Acessos v2 - tipos e utilitários puros.
 *
 * A leitura principal vem da RPC `app_get_access_center` (multiambiente,
 * trilha append-only). Quando a migração ainda não foi aplicada na base,
 * o painel degrada para a RPC antiga `app_get_security_data` através de
 * `fromLegacySecurityData`.
 */

export type AccessEnvironment = 'production' | 'test'

export interface AccessEvent {
  id: number
  occurred_at: string
  event_type: string
  outcome: string
  severity: 'info' | 'warning' | 'critical' | string
  user_id: number | null
  user_name: string | null
  user_email: string | null
  organization_id: string | null
  organization_name: string | null
  environment: string | null
  session_id: string | null
  ip_address: string | null
  user_agent: string | null
  location: string | null
  reason: string | null
  metadata: Record<string, unknown>
  prev_hash?: string | null
  event_hash?: string | null
}

export interface AccessSession {
  id: string
  user_id: number | null
  user_name: string | null
  user_email: string | null
  organization_id: string | null
  organization_name: string | null
  environment: string | null
  ip_address: string | null
  user_agent: string | null
  login_at: string
  last_seen_at: string
  logout_at: string | null
  is_active: boolean
}

export interface AccessAttempt {
  id: string | number
  email: string
  ip_address: string
  user_agent: string
  reason: string
  attempted_at: string
  environment: string | null
}

export interface AccessDevice {
  id: string
  user_id: number | null
  user_name: string | null
  device_name: string | null
  user_agent: string | null
  ip_address: string | null
  location: string | null
  environment: string | null
  trusted_at: string
  last_used_at: string
}

export interface AccessCenterData {
  generated_at: string
  scope: {
    all_environments: boolean
    environment: string | null
    all_organizations: boolean
    permission: string
  }
  totals: {
    events: number
    today: number
    logins: number
    failed: number
    critical: number
    unique_users: number
    unique_ips: number
  }
  by_event: { event_type: string; count: number }[]
  by_environment: { environment: string; count: number }[]
  by_day: { day: string; logins: number; failed: number; accesses: number }[]
  events: AccessEvent[]
  events_total: number
  events_limit: number
  events_offset: number
  sessions: AccessSession[]
  attempts: AccessAttempt[]
  devices: AccessDevice[]
}

export interface AccessCenterFilters {
  environment: AccessEnvironment | 'all'
  from?: string
  to?: string
  eventType?: string
  search?: string
  limit?: number
  offset?: number
}

export interface EventMeta {
  label: string
  tone: 'blue' | 'emerald' | 'amber' | 'rose' | 'violet' | 'slate'
  description: string
}

const EVENT_META: Record<string, EventMeta> = {
  login: { label: 'Login', tone: 'emerald', description: 'Sessão iniciada com sucesso.' },
  logout: { label: 'Logout', tone: 'slate', description: 'Sessão encerrada.' },
  session_access: { label: 'Acesso', tone: 'blue', description: 'Atividade em sessão existente (heartbeat).' },
  login_failed: { label: 'Falha de login', tone: 'amber', description: 'Tentativa de autenticação recusada.' },
  session_deleted: { label: 'Sessão apagada', tone: 'rose', description: 'Registro de sessão removido da base.' },
  environment_switch: { label: 'Troca de ambiente', tone: 'violet', description: 'A sessão mudou entre produção e homologação.' },
  organization_switch: { label: 'Troca de empresa', tone: 'violet', description: 'A sessão passou a operar outra organização.' },
  device_trusted: { label: 'Dispositivo confiável', tone: 'blue', description: 'Dispositivo marcado como confiável.' },
  device_revoked: { label: 'Dispositivo revogado', tone: 'amber', description: 'Dispositivo confiável removido.' },
  impersonation: { label: 'Impersonação', tone: 'rose', description: 'Administrador assumiu a conta de outro usuário.' },
  module_installed: { label: 'Módulo instalado', tone: 'violet', description: 'Marco de instalação da Central de Acessos.' },
  retention_purged: { label: 'Expurgo de logs', tone: 'amber', description: 'Logs antigos eliminados pela rotina de retenção.' },
}

export function eventMeta(type: string): EventMeta {
  return EVENT_META[type] || {
    label: type.replace(/_/g, ' '),
    tone: 'slate',
    description: 'Evento de acesso registrado.',
  }
}

export function eventTypes(): string[] {
  return Object.keys(EVENT_META)
}

export function envLabel(env?: string | null): string {
  if (env === 'production') return 'Produção'
  if (env === 'test') return 'Homologação'
  return 'Todos os ambientes'
}

export function envBadgeClass(env?: string | null): string {
  if (env === 'production') return 'border-indigo-200 bg-indigo-50 text-indigo-700'
  if (env === 'test') return 'border-amber-200 bg-amber-50 text-amber-700'
  return 'border-slate-200 bg-slate-50 text-slate-600'
}

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

export function formatDateTimeBR(value?: string | null): string {
  if (!value) return '—'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? '—' : dateTimeFormatter.format(parsed)
}

export function relativeTimeBR(value?: string | null, now: number = Date.now()): string {
  if (!value) return '—'
  const parsed = new Date(value).getTime()
  if (Number.isNaN(parsed)) return '—'
  const diffMin = Math.floor((now - parsed) / 60000)
  if (diffMin < 1) return 'agora'
  if (diffMin < 60) return `há ${diffMin} min`
  const hours = Math.floor(diffMin / 60)
  if (hours < 24) return hours === 1 ? 'há 1 h' : `há ${hours} h`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'ontem' : `há ${days} dias`
}

export function initials(name?: string | null): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function severityClass(severity?: string | null): string {
  if (severity === 'critical') return 'border-rose-300 bg-rose-50 text-rose-700'
  if (severity === 'warning') return 'border-amber-300 bg-amber-50 text-amber-700'
  return 'border-slate-200 bg-slate-50 text-slate-600'
}

/** CSV seguro: aspas duplicadas, quebras de linha normalizadas. */
export function csvEscape(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return `"${text.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers.map(csvEscape).join(','), ...rows.map(row => row.map(csvEscape).join(','))].join('\n')
}

export function eventsToCsv(events: AccessEvent[]): string {
  return toCsv(
    ['Data/Hora', 'Evento', 'Gravidade', 'Usuário', 'E-mail', 'Empresa', 'Ambiente', 'IP', 'Localização', 'Navegador/Dispositivo', 'Motivo', 'Sessão'],
    events.map(e => [
      formatDateTimeBR(e.occurred_at), eventMeta(e.event_type).label, e.severity,
      e.user_name || '', e.user_email || '', e.organization_name || '',
      envLabel(e.environment), e.ip_address || '', e.location || '',
      e.user_agent || '', e.reason || '', e.session_id || '',
    ])
  )
}

export function sessionsToCsv(sessions: AccessSession[]): string {
  return toCsv(
    ['Usuário', 'E-mail', 'Empresa', 'Ambiente', 'Status', 'Login', 'Último acesso', 'Logout', 'IP', 'Navegador/Dispositivo'],
    sessions.map(s => [
      s.user_name || '', s.user_email || '', s.organization_name || '', envLabel(s.environment),
      s.is_active ? 'Ativa' : s.logout_at ? 'Encerrada' : 'Expirada',
      formatDateTimeBR(s.login_at), formatDateTimeBR(s.last_seen_at), s.logout_at ? formatDateTimeBR(s.logout_at) : '',
      s.ip_address || '', s.user_agent || '',
    ])
  )
}

export function attemptsToCsv(attempts: AccessAttempt[]): string {
  return toCsv(
    ['E-mail', 'Data/Hora', 'IP', 'Motivo', 'Ambiente', 'Navegador/Dispositivo'],
    attempts.map(a => [a.email, formatDateTimeBR(a.attempted_at), a.ip_address, a.reason, envLabel(a.environment), a.user_agent])
  )
}

/**
 * Converte a resposta da RPC antiga (`app_get_security_data`) no formato v2,
 * para o painel continuar funcionando antes da migração ser aplicada.
 */
export function fromLegacySecurityData(raw: unknown, environment: string): AccessCenterData {
  const legacy = (raw || {}) as Record<string, any>
  const sessions: AccessSession[] = (legacy.sessions || []).map((s: any) => ({
    id: String(s.id),
    user_id: s.user_id ?? null,
    user_name: s.user?.name ?? null,
    user_email: s.user?.email ?? null,
    organization_id: null,
    organization_name: null,
    environment: s.environment ?? environment,
    ip_address: s.ip_address ?? null,
    user_agent: s.user_agent ?? null,
    login_at: s.login_at,
    last_seen_at: s.last_seen_at,
    logout_at: s.logout_at ?? null,
    is_active: !s.logout_at && Date.now() - new Date(s.last_seen_at).getTime() < 30 * 60 * 1000,
  }))

  const attempts: AccessAttempt[] = (legacy.failed || []).map((a: any) => ({
    id: a.id,
    email: a.email,
    ip_address: a.ip_address,
    user_agent: a.user_agent,
    reason: a.reason,
    attempted_at: a.attempted_at,
    environment: environment,
  }))

  const events: AccessEvent[] = [
    ...sessions.map(s => ({
      id: hashString(s.id),
      occurred_at: s.login_at,
      event_type: 'login',
      outcome: 'success',
      severity: 'info',
      user_id: s.user_id,
      user_name: s.user_name,
      user_email: s.user_email,
      organization_id: null,
      organization_name: null,
      environment: s.environment,
      session_id: s.id,
      ip_address: s.ip_address,
      user_agent: s.user_agent,
      location: null,
      reason: null,
      metadata: { source: 'legacy' },
    })),
    ...attempts.map(a => ({
      id: hashString(`${a.id}-${a.attempted_at}`),
      occurred_at: a.attempted_at,
      event_type: 'login_failed',
      outcome: 'denied',
      severity: 'warning',
      user_id: null,
      user_name: null,
      user_email: a.email,
      organization_id: null,
      organization_name: null,
      environment: a.environment,
      session_id: null,
      ip_address: a.ip_address,
      user_agent: a.user_agent,
      location: null,
      reason: a.reason,
      metadata: { source: 'legacy' },
    })),
  ].sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())

  const devices: AccessDevice[] = (legacy.devices || []).map((d: any) => ({
    id: String(d.id),
    user_id: d.user_id ?? null,
    user_name: null,
    device_name: d.device_name ?? null,
    user_agent: d.user_agent ?? null,
    ip_address: d.ip_address ?? null,
    location: d.location ?? null,
    environment: d.environment ?? environment,
    trusted_at: d.trusted_at,
    last_used_at: d.last_used_at,
  }))

  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)

  return {
    generated_at: new Date().toISOString(),
    scope: {
      all_environments: false,
      environment,
      all_organizations: true,
      permission: 'audit.read',
    },
    totals: {
      events: events.length,
      today: events.filter(e => new Date(e.occurred_at) >= todayStart).length,
      logins: sessions.length,
      failed: attempts.length,
      critical: 0,
      unique_users: new Set(sessions.map(s => s.user_id).filter(x => x !== null)).size,
      unique_ips: new Set([...sessions, ...attempts].map(x => x.ip_address).filter(Boolean)).size,
    },
    by_event: [],
    by_environment: [{ environment, count: events.length }],
    by_day: [],
    events,
    events_total: events.length,
    events_limit: events.length,
    events_offset: 0,
    sessions,
    attempts,
    devices,
  }
}

function hashString(value: string): number {
  let hash = 0
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}
