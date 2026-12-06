'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  Inbox,
  MailPlus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { Modal } from '@/components/Modal'
import { BtnAcao } from '@/components/BtnAcao'
import { useAuth } from '@/lib/auth'

export type InviteCompany = { id: string; name: string; is_demo: boolean }
export type InviteProfile = { id: number; name: string; environment: string }
export type InvitePerson = { id: number; name: string; email: string }

type StoredStatus = 'pending' | 'accepted' | 'revoked'
type InviteStatus = StoredStatus | 'expired'
type StatusFilter = 'all' | InviteStatus

type StoredInvite = {
  id: string
  email: string
  profile: string
  organizationId: string
  organizationName: string
  environment: 'production' | 'test'
  status: StoredStatus
  sentAt: string
  expiresAt: string
  acceptedAt: string | null
  revokedAt: string | null
}

type ConvitesTabProps = {
  companies: InviteCompany[]
  profiles: InviteProfile[]
  people: InvitePerson[]
  defaultOrganizationId: string
  currentUserId?: number
  inviteOpen: boolean
  onInviteOpenChange: (open: boolean) => void
  highlightInviteId?: string | null
  onMembershipChanged?: (organizationId: string) => void
}

const STORAGE_PREFIX = 'inovejuris:organizacao:convites:v1'
const INVITE_VALID_DAYS = 7
const DAY_MS = 86_400_000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const INVITE_PROFILES = ['Administrador', 'Sócio', 'Advogado', 'Financeiro', 'Estagiário'] as const
type InviteProfileName = (typeof INVITE_PROFILES)[number]

/**
 * Cargos legados aceitos por app_org_invite_member. O perfil escolhido no
 * convite é aplicado depois via app_unified_set_member_profile quando existe
 * um perfil com o mesmo nome no ambiente da organização.
 */
const PROFILE_ROLE_KEY: Record<InviteProfileName, 'admin' | 'lawyer' | 'assistant' | 'viewer'> = {
  Administrador: 'admin',
  'Sócio': 'lawyer',
  Advogado: 'lawyer',
  Financeiro: 'viewer',
  'Estagiário': 'assistant',
}

const STATUS_META: Record<InviteStatus, { label: string; pill: string; dot: string }> = {
  pending: { label: 'Pendente', pill: 'border-amber-200 bg-amber-50 text-amber-700', dot: 'bg-amber-500' },
  accepted: { label: 'Aceito', pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  expired: { label: 'Expirado', pill: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  revoked: { label: 'Revogado', pill: 'border-slate-200 bg-slate-100 text-slate-500', dot: 'bg-slate-400' },
}

const ICON_BTN =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400'
const ICON_BTN_WARN =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-amber-50 hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400'
const ICON_BTN_DANGER =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400'

const MOBILE_BTN =
  'inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#e3e8f2] bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#e3e8f2] disabled:hover:bg-white disabled:hover:text-slate-600'
const MOBILE_BTN_WARN =
  'inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#e3e8f2] bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-amber-200 hover:bg-amber-50 hover:text-amber-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#e3e8f2] disabled:hover:bg-white disabled:hover:text-slate-600'
const MOBILE_BTN_DANGER =
  'inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#e3e8f2] bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#e3e8f2] disabled:hover:bg-white disabled:hover:text-slate-600'

function newInviteId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `convite-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function addDays(from: Date, days: number): Date {
  const next = new Date(from)
  next.setDate(next.getDate() + days)
  return next
}

function effectiveStatus(invite: StoredInvite, now: number): InviteStatus {
  if (invite.status !== 'pending') return invite.status
  return new Date(invite.expiresAt).getTime() < now ? 'expired' : 'pending'
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function relativeExpiry(iso: string, now: number): string {
  const target = new Date(iso).getTime()
  if (Number.isNaN(target)) return ''
  const diff = target - now
  const days = Math.ceil(Math.abs(diff) / DAY_MS)
  if (diff < 0) return days <= 1 ? 'expirou hoje' : `expirou há ${days} dias`
  if (days <= 0) return 'expira hoje'
  return days === 1 ? 'expira em 1 dia' : `expira em ${days} dias`
}

function initials(value: string): string {
  const local = value.split('@')[0] || value
  const parts = local.split(/[._\-\s]+/).filter(Boolean)
  const fromParts = parts.slice(0, 2).map((part) => part[0]).join('')
  return (fromParts || local.slice(0, 2) || 'C').toUpperCase()
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.focus()
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

async function postJson(url: string, body: Record<string, unknown>) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data?.error || 'Falha na operação.')
  return data
}

const membersApi = (action: string, payload: Record<string, unknown> = {}) =>
  postJson('/api/organization/members', { action, ...payload })

const unifiedApi = (action: string, payload: Record<string, unknown> = {}) =>
  postJson('/api/organization/unified', { action, ...payload })

function parseStoredInvites(raw: string | null): StoredInvite[] {
  if (!raw) return []
  try {
    const data: unknown = JSON.parse(raw)
    if (!Array.isArray(data)) return []
    const rows: StoredInvite[] = []
    for (const item of data) {
      if (!item || typeof item !== 'object') continue
      const row = item as Record<string, unknown>
      if (typeof row.id !== 'string' || typeof row.email !== 'string') continue
      const status: StoredStatus =
        row.status === 'accepted' || row.status === 'revoked' ? row.status : 'pending'
      rows.push({
        id: row.id,
        email: row.email,
        profile: typeof row.profile === 'string' ? row.profile : 'Advogado',
        organizationId: typeof row.organizationId === 'string' ? row.organizationId : '',
        organizationName: typeof row.organizationName === 'string' ? row.organizationName : 'Organização',
        environment: row.environment === 'test' ? 'test' : 'production',
        status,
        sentAt: typeof row.sentAt === 'string' ? row.sentAt : new Date().toISOString(),
        expiresAt:
          typeof row.expiresAt === 'string'
            ? row.expiresAt
            : addDays(new Date(), INVITE_VALID_DAYS).toISOString(),
        acceptedAt: typeof row.acceptedAt === 'string' ? row.acceptedAt : null,
        revokedAt: typeof row.revokedAt === 'string' ? row.revokedAt : null,
      })
    }
    return rows
  } catch {
    return []
  }
}

function KpiCard({
  label,
  value,
  icon: Icon,
  iconClass,
}: {
  label: string
  value: number
  icon: LucideIcon
  iconClass: string
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] transition-shadow hover:shadow-[0_14px_34px_rgba(20,35,70,.10)]">
      <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
      <div className="flex items-center gap-3">
        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] text-white shadow-sm ${iconClass}`}>
          <Icon size={19} />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">{label}</p>
          <p className="text-2xl font-extrabold leading-tight tracking-tight text-slate-900">{value}</p>
        </div>
      </div>
    </div>
  )
}

function StatusPill({ status }: { status: InviteStatus }) {
  const meta = STATUS_META[status]
  return (
    <span className={`syn-pill border ${meta.pill}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  )
}

function EmptyInvites({ onInvite }: { onInvite: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 px-4 py-12 text-center sm:py-16">
      <div className="relative grid h-24 w-24 place-items-center">
        <span className="absolute inset-0 rounded-full bg-gradient-to-br from-blue-100 via-cyan-50 to-white" />
        <span className="absolute inset-2 rounded-full border border-dashed border-blue-200" />
        <MailPlus size={36} className="relative text-blue-600" />
        <span className="absolute right-0 top-1 grid h-7 w-7 place-items-center rounded-full border border-blue-100 bg-white text-cyan-500 shadow-sm">
          <Send size={13} />
        </span>
        <span className="absolute bottom-0 left-0 grid h-7 w-7 place-items-center rounded-full border border-emerald-100 bg-white text-emerald-500 shadow-sm">
          <CheckCircle2 size={13} />
        </span>
      </div>
      <div>
        <p className="text-sm font-bold text-slate-900">Nenhum convite por aqui ainda</p>
        <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
          Convide alguém por e-mail, acompanhe pendências e expirações, e reenvie ou revogue quando precisar.
        </p>
      </div>
      <BtnAcao
        slug="members.manage"
        onClick={onInvite}
        className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:from-blue-700 hover:to-cyan-600"
      >
        <MailPlus size={15} /> Convidar primeira pessoa
      </BtnAcao>
    </div>
  )
}

export function ConvitesTab({
  companies,
  profiles,
  people,
  defaultOrganizationId,
  currentUserId,
  inviteOpen,
  onInviteOpenChange,
  highlightInviteId,
  onMembershipChanged,
}: ConvitesTabProps) {
  const { can } = useAuth()
  const canManage = can('members.manage')
  const storageKey = `${STORAGE_PREFIX}:${currentUserId ?? 'anon'}`

  const [invites, setInvites] = useState<StoredInvite[]>([])
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [form, setForm] = useState<{ email: string; profile: InviteProfileName; organizationId: string }>({
    email: '',
    profile: 'Advogado',
    organizationId: defaultOrganizationId,
  })
  const [formError, setFormError] = useState('')
  const [confirmAction, setConfirmAction] = useState<{ kind: 'revoke' | 'delete'; invite: StoredInvite } | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  // Carrega a fila local do usuário e só depois permite gravar, evitando
  // sobrescrever a chave de outro usuário com o estado da sessão anterior.
  useEffect(() => {
    let rows: StoredInvite[] = []
    try {
      rows = parseStoredInvites(window.localStorage.getItem(storageKey))
    } catch {
      rows = []
    }
    setInvites(rows)
    setLoadedKey(storageKey)
  }, [storageKey])

  useEffect(() => {
    if (loadedKey !== storageKey) return
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(invites))
    } catch {
      /* localStorage indisponível (modo privado/cota): mantém só em memória */
    }
  }, [invites, loadedKey, storageKey])

  // Reavalia expirações sem exigir recarregar a página.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!inviteOpen) return
    setFormError('')
    setForm((prev) => ({
      ...prev,
      organizationId: companies.some((c) => c.id === prev.organizationId)
        ? prev.organizationId
        : defaultOrganizationId || companies[0]?.id || '',
    }))
  }, [inviteOpen, defaultOrganizationId, companies])

  const counts = useMemo(() => {
    const base: Record<InviteStatus, number> = { pending: 0, accepted: 0, expired: 0, revoked: 0 }
    invites.forEach((invite) => {
      base[effectiveStatus(invite, now)] += 1
    })
    return { ...base, total: invites.length }
  }, [invites, now])

  const orgFor = useCallback(
    (invite: StoredInvite): InviteCompany =>
      companies.find((company) => company.id === invite.organizationId) || {
        id: invite.organizationId,
        name: invite.organizationName,
        is_demo: invite.environment === 'test',
      },
    [companies]
  )

  const personFor = useCallback(
    (email: string) => people.find((person) => person.email.toLowerCase() === email.toLowerCase()),
    [people]
  )

  const filteredInvites = useMemo(() => {
    const query = search.trim().toLowerCase()
    return invites
      .filter((invite) => statusFilter === 'all' || effectiveStatus(invite, now) === statusFilter)
      .filter((invite) => {
        if (!query) return true
        const org = companies.find((company) => company.id === invite.organizationId)?.name || invite.organizationName
        return `${invite.email} ${invite.profile} ${org}`.toLowerCase().includes(query)
      })
      .slice()
      .sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime())
  }, [invites, search, statusFilter, now, companies])

  const formOrg = companies.find((company) => company.id === form.organizationId)
  const filterOptions: Array<{ id: StatusFilter; label: string; count: number }> = [
    { id: 'all', label: 'Todos', count: counts.total },
    { id: 'pending', label: 'Pendentes', count: counts.pending },
    { id: 'accepted', label: 'Aceitos', count: counts.accepted },
    { id: 'expired', label: 'Expirados', count: counts.expired },
    { id: 'revoked', label: 'Revogados', count: counts.revoked },
  ]

  const submitInvite = () => {
    const email = form.email.trim().toLowerCase()
    if (!EMAIL_RE.test(email)) {
      setFormError('Informe um e-mail válido (ex.: nome@escritorio.com).')
      return
    }
    if (!form.organizationId) {
      setFormError('Selecione a organização do convite.')
      return
    }
    const org = companies.find((company) => company.id === form.organizationId)
    if (!org) {
      setFormError('Organização não encontrada. Recarregue a página.')
      return
    }
    const duplicated = invites.some(
      (invite) =>
        invite.email.toLowerCase() === email &&
        invite.organizationId === form.organizationId &&
        effectiveStatus(invite, now) === 'pending'
    )
    if (duplicated) {
      setFormError('Já existe um convite pendente para este e-mail nesta organização.')
      return
    }

    const sentAt = new Date()
    const invite: StoredInvite = {
      id: newInviteId(),
      email,
      profile: form.profile,
      organizationId: org.id,
      organizationName: org.name,
      environment: org.is_demo ? 'test' : 'production',
      status: 'pending',
      sentAt: sentAt.toISOString(),
      expiresAt: addDays(sentAt, INVITE_VALID_DAYS).toISOString(),
      acceptedAt: null,
      revokedAt: null,
    }
    setInvites((prev) => [invite, ...prev])
    setForm((prev) => ({ ...prev, email: '' }))
    setFormError('')
    onInviteOpenChange(false)
    toast.success('Convite registrado.', {
      description: 'A fila é local (simulação). Copie o link na lista para compartilhar.',
    })
  }

  const copyInviteLink = async (invite: StoredInvite) => {
    const url = `${window.location.origin}/organizacao?convite=${encodeURIComponent(invite.id)}&email=${encodeURIComponent(invite.email)}`
    const ok = await copyText(url)
    if (ok) {
      toast.success('Link do convite copiado.', {
        description: 'O aceite por link ainda não está integrado; o link abre este módulo.',
      })
    } else {
      toast.error('Não foi possível copiar o link.')
    }
  }

  const resendInvite = (invite: StoredInvite) => {
    const sentAt = new Date()
    setInvites((prev) =>
      prev.map((row) =>
        row.id === invite.id
          ? {
              ...row,
              status: 'pending' as const,
              sentAt: sentAt.toISOString(),
              expiresAt: addDays(sentAt, INVITE_VALID_DAYS).toISOString(),
              revokedAt: null,
            }
          : row
      )
    )
    toast.success('Reenvio registrado (simulação).', {
      description: `Validade renovada por ${INVITE_VALID_DAYS} dias. Nenhum e-mail é enviado.`,
    })
  }

  const markAccepted = (id: string) => {
    setInvites((prev) =>
      prev.map((invite) =>
        invite.id === id
          ? { ...invite, status: 'accepted' as const, acceptedAt: new Date().toISOString() }
          : invite
      )
    )
  }

  const acceptInvite = async (invite: StoredInvite) => {
    const person = personFor(invite.email)
    if (!person) {
      toast.error('Não é possível aceitar: nenhum usuário cadastrado com este e-mail.', {
        description: 'Cadastre a pessoa em Usuários e tente novamente.',
      })
      return
    }
    setBusyId(invite.id)
    try {
      const role = PROFILE_ROLE_KEY[invite.profile as InviteProfileName] || 'viewer'
      const result = await membersApi('invite', {
        email: invite.email,
        role,
        organization_id: invite.organizationId,
      })

      const targetProfile = profiles.find(
        (profile) => profile.name === invite.profile && profile.environment === invite.environment
      )
      const targetUserId = Number(result?.user_id)
      if (targetProfile && Number.isFinite(targetUserId)) {
        try {
          await unifiedApi('set_member_profile', {
            organization_id: invite.organizationId,
            user_id: targetUserId,
            role_id: targetProfile.id,
          })
        } catch {
          toast.message('Vínculo criado, mas o perfil não foi aplicado.', {
            description: `Ajuste o perfil de ${person.name} na aba Usuários.`,
          })
        }
      }

      markAccepted(invite.id)
      onMembershipChanged?.(invite.organizationId)
      toast.success(`Convite aceito: vínculo de ${person.name} criado.`)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível aplicar o convite.'
      if (message.toLowerCase().includes('já é membro')) {
        markAccepted(invite.id)
        toast.success('A pessoa já era membro ativo desta organização. Convite marcado como aceito.')
      } else {
        toast.error(message)
      }
    } finally {
      setBusyId(null)
    }
  }

  const runConfirmedAction = () => {
    if (!confirmAction) return
    if (confirmAction.kind === 'delete') {
      setInvites((prev) => prev.filter((invite) => invite.id !== confirmAction.invite.id))
      toast.success('Convite excluído.')
    } else {
      const revokedAt = new Date().toISOString()
      setInvites((prev) =>
        prev.map((invite) =>
          invite.id === confirmAction.invite.id
            ? { ...invite, status: 'revoked' as const, revokedAt }
            : invite
        )
      )
      toast.success('Convite revogado.')
    }
    setConfirmAction(null)
  }

  const renderActions = (invite: StoredInvite, status: InviteStatus, mobile: boolean) => {
    const person = personFor(invite.email)
    const canAccept = status === 'pending' && Boolean(person)
    const busy = busyId === invite.id
    const acceptTitle =
      status !== 'pending'
        ? 'Convite não está pendente'
        : !person
          ? 'Cadastre o usuário com este e-mail para aceitar'
          : 'Marcar como aceito e aplicar vínculo'
    const acceptIcon = busy ? <RefreshCw size={mobile ? 13 : 15} className="animate-spin" /> : <CheckCircle2 size={mobile ? 13 : 15} />
    const resendDisabled = status === 'accepted' || status === 'revoked'
    const revokeDisabled = status !== 'pending'

    if (mobile) {
      return (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => void copyInviteLink(invite)} className={MOBILE_BTN}>
            <Copy size={13} /> Link
          </button>
          <BtnAcao slug="members.manage" onClick={() => resendInvite(invite)} disabled={resendDisabled} title="Reenviar convite" className={MOBILE_BTN}>
            <Send size={13} /> Reenviar
          </BtnAcao>
          <BtnAcao slug="members.manage" onClick={() => void acceptInvite(invite)} disabled={!canAccept || busy} title={acceptTitle} className={MOBILE_BTN}>
            {acceptIcon} Aceitar
          </BtnAcao>
          <BtnAcao slug="members.manage" onClick={() => setConfirmAction({ kind: 'revoke', invite })} disabled={revokeDisabled} title="Revogar convite" className={MOBILE_BTN_WARN}>
            <Ban size={13} /> Revogar
          </BtnAcao>
          <BtnAcao slug="members.manage" onClick={() => setConfirmAction({ kind: 'delete', invite })} title="Excluir convite" className={MOBILE_BTN_DANGER}>
            <Trash2 size={13} /> Excluir
          </BtnAcao>
        </div>
      )
    }

    return (
      <div className="flex items-center justify-end gap-1">
        <button type="button" onClick={() => void copyInviteLink(invite)} title="Copiar link do convite" aria-label="Copiar link do convite" className={ICON_BTN}>
          <Copy size={15} />
        </button>
        <BtnAcao slug="members.manage" onClick={() => resendInvite(invite)} disabled={resendDisabled} title="Reenviar convite" className={ICON_BTN}>
          <Send size={15} />
        </BtnAcao>
        <BtnAcao slug="members.manage" onClick={() => void acceptInvite(invite)} disabled={!canAccept || busy} title={acceptTitle} className={ICON_BTN}>
          {acceptIcon}
        </BtnAcao>
        <BtnAcao slug="members.manage" onClick={() => setConfirmAction({ kind: 'revoke', invite })} disabled={revokeDisabled} title="Revogar convite" className={ICON_BTN_WARN}>
          <Ban size={15} />
        </BtnAcao>
        <BtnAcao slug="members.manage" onClick={() => setConfirmAction({ kind: 'delete', invite })} title="Excluir convite" className={ICON_BTN_DANGER}>
          <Trash2 size={15} />
        </BtnAcao>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Aviso de simulação: a fila vive no navegador até existir persistência real. */}
      <div className="flex flex-col gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900 sm:flex-row sm:items-start sm:justify-between sm:p-4">
        <div className="flex items-start gap-2">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <p className="leading-relaxed">
            <b>Simulação local.</b> O sistema ainda não possui uma tabela de convites pendentes; esta fila é
            salva no <b>localStorage</b> deste navegador. O aceite reutiliza o vínculo real quando o e-mail já
            pertence a um usuário cadastrado.
          </p>
        </div>
        <span className="syn-pill shrink-0 self-start border border-amber-300 bg-white/70 text-amber-800">
          localStorage
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard label="Pendentes" value={counts.pending} icon={Clock} iconClass="bg-gradient-to-br from-amber-500 to-orange-400" />
        <KpiCard label="Aceitos" value={counts.accepted} icon={CheckCircle2} iconClass="bg-gradient-to-br from-emerald-500 to-teal-400" />
        <KpiCard label="Expirados" value={counts.expired} icon={XCircle} iconClass="bg-gradient-to-br from-rose-500 to-red-400" />
        <KpiCard label="Total" value={counts.total} icon={Inbox} iconClass="bg-gradient-to-br from-blue-600 to-cyan-500" />
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
        <div className="flex flex-col gap-2 border-b border-[#eef2f9] p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-[#e3e8f2] bg-white px-3 py-1.5 transition-colors focus-within:border-blue-300 sm:max-w-md">
            <Search size={16} className="shrink-0 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por e-mail, perfil ou organização…"
              className="w-full min-w-0 text-sm outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca"
                className="shrink-0 rounded-full p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
              >
                <X size={12} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            {!canManage && (
              <span className="syn-pill border border-slate-200 bg-slate-50 text-slate-500">Somente leitura</span>
            )}
            <span>
              {filteredInvites.length} de {invites.length} convite(s)
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-[#eef2f9] bg-[#f9fbfe] p-3">
          {filterOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setStatusFilter(option.id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                statusFilter === option.id
                  ? 'border-blue-200 bg-blue-50 text-blue-700 shadow-sm'
                  : 'border-[#e3e8f2] bg-white text-slate-500 hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700'
              }`}
            >
              {option.label}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  statusFilter === option.id ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {option.count}
              </span>
            </button>
          ))}
        </div>

        {invites.length === 0 ? (
          <EmptyInvites onInvite={() => onInviteOpenChange(true)} />
        ) : filteredInvites.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum convite encontrado com esses filtros.
            <button
              type="button"
              onClick={() => {
                setSearch('')
                setStatusFilter('all')
              }}
              className="ml-2 font-semibold text-blue-700 underline"
            >
              Limpar filtros
            </button>
          </div>
        ) : (
          <>
            {/* Desktop: tabela completa */}
            <div className="syn-scroll hidden overflow-x-auto md:block">
              <table className="w-full min-w-[1040px] text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="p-3 text-left">E-mail</th>
                    <th className="p-3 text-left">Perfil</th>
                    <th className="p-3 text-left">Ambiente / Organização</th>
                    <th className="p-3 text-left">Status</th>
                    <th className="p-3 text-left">Enviado em</th>
                    <th className="p-3 text-left">Expira em</th>
                    <th className="p-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef2f9]">
                  {filteredInvites.map((invite) => {
                    const status = effectiveStatus(invite, now)
                    const person = personFor(invite.email)
                    const org = orgFor(invite)
                    return (
                      <tr key={invite.id} className={`transition-colors hover:bg-[#f6faff] ${highlightInviteId === invite.id ? 'bg-blue-50/60 ring-1 ring-inset ring-blue-200' : ''}`}>
                        <td className="p-3">
                          <div className="flex items-center gap-2.5">
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-[10px] font-extrabold text-white">
                              {initials(invite.email)}
                            </span>
                            <div className="min-w-0">
                              <div className="max-w-[220px] truncate font-semibold text-slate-900" title={invite.email}>
                                {invite.email}
                              </div>
                              <div className={`text-[11px] ${person ? 'text-emerald-600' : 'text-slate-400'}`}>
                                {person ? `Usuário: ${person.name}` : 'Sem usuário cadastrado'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="p-3">
                          <span className="syn-pill border border-blue-200 bg-blue-50 text-blue-700">
                            <ShieldCheck size={11} /> {invite.profile}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="max-w-[16rem] truncate font-medium text-slate-700" title={org.name}>
                            {org.name}
                          </div>
                          <span
                            className={`syn-pill mt-1 border ${
                              invite.environment === 'test'
                                ? 'border-amber-200 bg-amber-50 text-amber-700'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {invite.environment === 'test' ? 'Homologação' : 'Produção'}
                          </span>
                        </td>
                        <td className="p-3">
                          <StatusPill status={status} />
                        </td>
                        <td className="p-3 text-xs text-slate-600">{formatDateTime(invite.sentAt)}</td>
                        <td className="p-3">
                          <div className="text-xs font-medium text-slate-700">{formatDate(invite.expiresAt)}</div>
                          <div
                            className={`text-[10px] ${
                              status === 'expired'
                                ? 'text-rose-500'
                                : status === 'pending'
                                  ? 'text-amber-600'
                                  : 'text-slate-400'
                            }`}
                          >
                            {relativeExpiry(invite.expiresAt, now)}
                          </div>
                        </td>
                        <td className="p-3">{renderActions(invite, status, false)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile: cards empilhados */}
            <div className="divide-y divide-[#eef2f9] md:hidden">
              {filteredInvites.map((invite) => {
                const status = effectiveStatus(invite, now)
                const person = personFor(invite.email)
                const org = orgFor(invite)
                return (
                  <div key={invite.id} className={`space-y-3 p-4 transition-colors hover:bg-[#f6faff] ${highlightInviteId === invite.id ? 'bg-blue-50/60 ring-1 ring-inset ring-blue-200' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-all text-sm font-semibold text-slate-900">{invite.email}</p>
                        <p className={`text-[11px] ${person ? 'text-emerald-600' : 'text-slate-400'}`}>
                          {person ? `Usuário: ${person.name}` : 'Sem usuário cadastrado'}
                        </p>
                      </div>
                      <StatusPill status={status} />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="syn-pill border border-blue-200 bg-blue-50 text-blue-700">
                        <ShieldCheck size={11} /> {invite.profile}
                      </span>
                      <span
                        className={`syn-pill border ${
                          invite.environment === 'test'
                            ? 'border-amber-200 bg-amber-50 text-amber-700'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {invite.environment === 'test' ? 'Homologação' : 'Produção'}
                      </span>
                      <span className="syn-pill max-w-full border border-[#e3e8f2] bg-slate-50 text-slate-600">
                        <Building2 size={11} /> <span className="truncate">{org.name}</span>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-lg bg-slate-50 p-2">
                        <span className="block text-slate-400">Enviado em</span>
                        <span className="font-medium text-slate-700">{formatDate(invite.sentAt)}</span>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-2">
                        <span className="block text-slate-400">Expira em</span>
                        <span className="font-medium text-slate-700">{formatDate(invite.expiresAt)}</span>
                        <span className="block text-[10px] text-slate-400">{relativeExpiry(invite.expiresAt, now)}</span>
                      </div>
                    </div>
                    {renderActions(invite, status, true)}
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>

      {/* Modal de criação */}
      <Modal
        isOpen={inviteOpen}
        onClose={() => onInviteOpenChange(false)}
        title="Convidar para a organização"
        className="max-w-xl"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-3 text-[11px] leading-relaxed text-blue-900">
            O convite entra na fila local <b>(simulação)</b>. O aceite aplica o vínculo real via{' '}
            <code className="rounded bg-white/70 px-1">/api/organization/members</code> quando o e-mail já
            pertence a um usuário cadastrado.
          </div>

          <label className="block text-xs font-semibold text-slate-600">
            E-mail do convidado *
            <input
              autoFocus
              type="email"
              value={form.email}
              onChange={(event) => {
                setForm((prev) => ({ ...prev, email: event.target.value }))
                if (formError) setFormError('')
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submitInvite()
              }}
              placeholder="pessoa@escritorio.com"
              className="mt-1 w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm outline-none transition-colors focus:border-blue-300"
            />
          </label>

          {form.email.trim() && (() => {
            const matched = personFor(form.email.trim())
            return matched ? (
              <p className="flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                <CheckCircle2 size={13} /> Usuário cadastrado: {matched.name}. O aceite poderá criar o vínculo real.
              </p>
            ) : (
              <p className="flex items-center gap-1 text-[11px] text-slate-400">
                <Clock size={13} /> E-mail sem usuário cadastrado: o convite ficará apenas na fila local.
              </p>
            )
          })()}

          {formError && (
            <p className="flex items-center gap-1 text-xs font-semibold text-rose-600">
              <AlertTriangle size={13} /> {formError}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-600">
              Perfil
              <select
                value={form.profile}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, profile: event.target.value as InviteProfileName }))
                }
                className="mt-1 w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm"
              >
                {INVITE_PROFILES.map((profile) => (
                  <option key={profile} value={profile}>
                    {profile}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Organização ativa
              <select
                value={form.organizationId}
                onChange={(event) => setForm((prev) => ({ ...prev, organizationId: event.target.value }))}
                className="mt-1 w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm"
              >
                {companies.length === 0 && <option value="">Nenhuma organização cadastrada</option>}
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name} · {company.is_demo ? 'Homologação' : 'Produção'}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {companies.length === 0 && (
            <p className="text-xs font-semibold text-amber-700">
              Cadastre uma organização na aba Organizações antes de convidar.
            </p>
          )}

          <div className="rounded-xl border border-[#e3e8f2] bg-[#f9fbfe] p-3 text-xs text-slate-600">
            <div className="flex items-center justify-between gap-2">
              <span>Ambiente</span>
              <span
                className={`syn-pill border ${
                  formOrg?.is_demo
                    ? 'border-amber-200 bg-amber-50 text-amber-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                }`}
              >
                {formOrg?.is_demo ? 'Homologação' : 'Produção'}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span>Validade</span>
              <span className="font-semibold text-slate-800">{INVITE_VALID_DAYS} dias</span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span>Link</span>
              <span className="truncate text-[11px] text-slate-400">/organizacao?convite=…</span>
            </div>
          </div>

          <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
            <button
              type="button"
              onClick={() => onInviteOpenChange(false)}
              className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
            >
              <X size={16} />
              Cancelar
            </button>
            <BtnAcao
              slug="members.manage"
              onClick={submitInvite}
              disabled={!form.email.trim() || companies.length === 0}
              className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
            >
              <MailPlus size={15} /> Registrar convite
            </BtnAcao>
          </div>
        </div>
      </Modal>

      {/* Confirmação de revogação/exclusão */}
      <Modal
        isOpen={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.kind === 'delete' ? 'Excluir convite' : 'Revogar convite'}
        className="max-w-md"
      >
        {confirmAction && (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`rounded-xl p-2 ${
                  confirmAction.kind === 'delete' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'
                }`}
              >
                {confirmAction.kind === 'delete' ? <Trash2 size={18} /> : <Ban size={18} />}
              </div>
              <p className="text-sm text-slate-600">
                {confirmAction.kind === 'delete'
                  ? 'O convite será removido da lista local. Esta ação não pode ser desfeita.'
                  : 'O convite ficará marcado como revogado e não poderá mais ser aceito. Para gerar um novo, crie outro convite.'}
              </p>
            </div>
            <div className="rounded-xl border border-[#e3e8f2] bg-[#f9fbfe] p-3 text-xs">
              <div className="break-all font-semibold text-slate-800">{confirmAction.invite.email}</div>
              <div className="mt-0.5 text-slate-500">
                {orgFor(confirmAction.invite).name} · {confirmAction.invite.profile}
              </div>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-[#f6faff] sm:w-auto"
              >
                Cancelar
              </button>
              <BtnAcao
                slug="members.manage"
                onClick={runConfirmedAction}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition sm:w-auto ${
                  confirmAction.kind === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {confirmAction.kind === 'delete' ? <Trash2 size={15} /> : <Ban size={15} />}
                {confirmAction.kind === 'delete' ? 'Excluir' : 'Revogar'}
              </BtnAcao>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
