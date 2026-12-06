'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  Inbox,
  Loader2,
  Mail,
  MailPlus,
  MessageCircle,
  RefreshCw,
  Search,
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

type MemberInvite = {
  id: string
  email: string
  profile_name: string | null
  role_key: 'admin' | 'lawyer' | 'assistant' | 'viewer'
  phone: string | null
  token: string
  status: StoredStatus
  organization_id: string
  organization_name: string
  environment: 'production' | 'test'
  created_at: string
  expires_at: string
  accepted_at: string | null
  revoked_at: string | null
  last_sent_at: string | null
  last_sent_channel: string | null
  user_id: number | null
  user_name: string | null
}

type ListResponse = { invites: MemberInvite[] }

type ConvitesTabProps = {
  companies: InviteCompany[]
  defaultOrganizationId: string
  inviteOpen: boolean
  onInviteOpenChange: (open: boolean) => void
  highlightInviteId?: string | null
}

const LEGACY_STORAGE_PREFIX = 'inovejuris:organizacao:convites:v1'
const INVITE_VALID_DAYS = 7
const DAY_MS = 86_400_000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const INVITE_PROFILES = ['Administrador', 'Sócio', 'Advogado', 'Financeiro', 'Estagiário'] as const
type InviteProfileName = (typeof INVITE_PROFILES)[number]

/**
 * Cargos legados aceitos pela RPC de convite. O perfil escolhido é gravado no
 * convite e aplicado no aceite (app_accept_member_invite).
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
const ICON_BTN_SUCCESS =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-emerald-50 hover:text-emerald-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400'

const MOBILE_BTN =
  'inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#e3e8f2] bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#e3e8f2] disabled:hover:bg-white disabled:hover:text-slate-600'
const MOBILE_BTN_WARN =
  'inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#e3e8f2] bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-amber-200 hover:bg-amber-50 hover:text-amber-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#e3e8f2] disabled:hover:bg-white disabled:hover:text-slate-600'
const MOBILE_BTN_DANGER =
  'inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#e3e8f2] bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#e3e8f2] disabled:hover:bg-white disabled:hover:text-slate-600'
const MOBILE_BTN_SUCCESS =
  'inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#e3e8f2] bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#e3e8f2] disabled:hover:bg-white disabled:hover:text-slate-600'

function effectiveStatus(invite: MemberInvite, now: number): InviteStatus {
  if (invite.status !== 'pending') return invite.status
  return new Date(invite.expires_at).getTime() < now ? 'expired' : 'pending'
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

async function postJson<T = Record<string, unknown>>(
  url: string,
  body: Record<string, unknown>
): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data?.error || 'Falha na operação.')
  return data as T
}

const invitesApi = <T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {}
) => postJson<T>('/api/organization/invites', { action, ...payload })

function inviteUrl(token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  return `${origin}/convite/${token}`
}

function whatsappUrl(invite: MemberInvite): string {
  const link = inviteUrl(invite.token)
  const text = `Olá! Você foi convidado(a) para participar de ${invite.organization_name} no InoveJuris. Aceite pelo link: ${link}`
  const phone = (invite.phone || '').replace(/\D/g, '')
  const target = phone ? `55${phone}` : ''
  return `https://wa.me/${target}?text=${encodeURIComponent(text)}`
}

function parseLegacyInvites(raw: string | null): Array<Record<string, unknown>> {
  if (!raw) return []
  try {
    const data: unknown = JSON.parse(raw)
    return Array.isArray(data) ? data.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object') : []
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
          <Mail size={13} />
        </span>
        <span className="absolute bottom-0 left-0 grid h-7 w-7 place-items-center rounded-full border border-emerald-100 bg-white text-emerald-500 shadow-sm">
          <CheckCircle2 size={13} />
        </span>
      </div>
      <div>
        <p className="text-sm font-bold text-slate-900">Nenhum convite por aqui ainda</p>
        <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
          Convide por e-mail, acompanhe pendências e expirações, e envie o link por e-mail ou WhatsApp.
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
  defaultOrganizationId,
  inviteOpen,
  onInviteOpenChange,
  highlightInviteId,
}: ConvitesTabProps) {
  const { can } = useAuth()
  const canManage = can('members.manage')

  const [invites, setInvites] = useState<MemberInvite[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [form, setForm] = useState<{ email: string; profile: InviteProfileName; organizationId: string; phone: string }>({
    email: '',
    profile: 'Advogado',
    organizationId: defaultOrganizationId,
    phone: '',
  })
  const [formError, setFormError] = useState('')
  const [creating, setCreating] = useState(false)
  const [confirmAction, setConfirmAction] = useState<{ kind: 'revoke' | 'delete'; invite: MemberInvite } | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const migratedRef = useRef(false)

  const loadInvites = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const results = await Promise.all(
        companies.map((company) =>
          invitesApi<ListResponse>('list', { organization_id: company.id }).catch(() => ({ invites: [] as MemberInvite[] }))
        )
      )
      const byId = new Map<string, MemberInvite>()
      for (const result of results) {
        for (const invite of result.invites || []) byId.set(invite.id, invite)
      }
      setInvites([...byId.values()])
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Não foi possível carregar os convites.')
    } finally {
      setLoading(false)
    }
  }, [companies])

  useEffect(() => {
    void loadInvites()
  }, [loadInvites])

  // Migração única da fila antiga (localStorage) para a tabela do servidor.
  useEffect(() => {
    if (migratedRef.current || loading || loadError || companies.length === 0) return
    migratedRef.current = true

    const keys: string[] = []
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i)
        if (key && key.startsWith(LEGACY_STORAGE_PREFIX)) keys.push(key)
      }
    } catch {
      return
    }
    if (keys.length === 0) return

    const run = async () => {
      let imported = 0
      let skipped = 0
      for (const key of keys) {
        let raw: string | null = null
        try {
          raw = window.localStorage.getItem(key)
        } catch {
          raw = null
        }
        for (const row of parseLegacyInvites(raw)) {
          const status = typeof row.status === 'string' ? row.status : 'pending'
          const expiresAt = typeof row.expiresAt === 'string' ? row.expiresAt : ''
          const expired = expiresAt && new Date(expiresAt).getTime() < Date.now()
          const organizationId = typeof row.organizationId === 'string' ? row.organizationId : ''
          const email = typeof row.email === 'string' ? row.email.toLowerCase() : ''
          const profile = typeof row.profile === 'string' ? row.profile : 'Advogado'
          if (status !== 'pending' || expired || !email || !companies.some((c) => c.id === organizationId)) {
            skipped += 1
            continue
          }
          try {
            await invitesApi('create', {
              email,
              profile_name: profile,
              role_key: PROFILE_ROLE_KEY[profile as InviteProfileName] || 'lawyer',
              organization_id: organizationId,
            })
            imported += 1
          } catch {
            skipped += 1
          }
        }
        try {
          window.localStorage.removeItem(key)
        } catch {
          /* sem localStorage */
        }
      }
      if (imported > 0) {
        toast.success(`${imported} convite(s) antigo(s) importado(s) para o servidor.`, {
          description: skipped > 0 ? `${skipped} não puderam ser importados (já existiam ou expiraram).` : undefined,
        })
        await loadInvites()
      }
    }
    void run()
  }, [loading, loadError, companies, loadInvites])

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

  const filteredInvites = useMemo(() => {
    const query = search.trim().toLowerCase()
    return invites
      .filter((invite) => statusFilter === 'all' || effectiveStatus(invite, now) === statusFilter)
      .filter((invite) => {
        if (!query) return true
        return `${invite.email} ${invite.profile_name || ''} ${invite.organization_name}`
          .toLowerCase()
          .includes(query)
      })
      .slice()
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  }, [invites, search, statusFilter, now])

  const formOrg = companies.find((company) => company.id === form.organizationId)
  const filterOptions: Array<{ id: StatusFilter; label: string; count: number }> = [
    { id: 'all', label: 'Todos', count: counts.total },
    { id: 'pending', label: 'Pendentes', count: counts.pending },
    { id: 'accepted', label: 'Aceitos', count: counts.accepted },
    { id: 'expired', label: 'Expirados', count: counts.expired },
    { id: 'revoked', label: 'Revogados', count: counts.revoked },
  ]

  const submitInvite = async () => {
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
        invite.organization_id === form.organizationId &&
        effectiveStatus(invite, now) === 'pending'
    )
    if (duplicated) {
      setFormError('Já existe um convite pendente para este e-mail nesta organização.')
      return
    }

    setCreating(true)
    try {
      await invitesApi('create', {
        email,
        profile_name: form.profile,
        role_key: PROFILE_ROLE_KEY[form.profile],
        organization_id: form.organizationId,
        phone: form.phone.trim() || undefined,
      })
      setForm((prev) => ({ ...prev, email: '', phone: '' }))
      setFormError('')
      onInviteOpenChange(false)
      toast.success('Convite criado.', {
        description: 'Use os botões de e-mail ou WhatsApp na lista para enviar ao convidado.',
      })
      await loadInvites()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Não foi possível criar o convite.')
    } finally {
      setCreating(false)
    }
  }

  const copyInviteLink = async (invite: MemberInvite) => {
    const ok = await copyText(inviteUrl(invite.token))
    if (ok) {
      toast.success('Link do convite copiado.', {
        description: 'Envie por WhatsApp ou cole onde preferir.',
      })
    } else {
      toast.error('Não foi possível copiar o link.')
    }
  }

  const openWhatsApp = (invite: MemberInvite) => {
    window.open(whatsappUrl(invite), '_blank', 'noopener,noreferrer')
  }

  const sendByEmail = async (invite: MemberInvite) => {
    setBusyId(invite.id)
    try {
      await invitesApi('send_email', { invite_id: invite.id })
      toast.success(`Convite enviado por e-mail para ${invite.email}.`)
      await loadInvites()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível enviar o e-mail.')
    } finally {
      setBusyId(null)
    }
  }

  const resendInvite = async (invite: MemberInvite) => {
    setBusyId(invite.id)
    try {
      await invitesApi('resend', { invite_id: invite.id })
      toast.success('Convite renovado por 7 dias.', { description: 'O link anterior deixa de valer.' })
      await loadInvites()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível reenviar.')
    } finally {
      setBusyId(null)
    }
  }

  const runConfirmedAction = async () => {
    if (!confirmAction) return
    const { kind, invite } = confirmAction
    setBusyId(invite.id)
    try {
      await invitesApi(kind === 'delete' ? 'delete' : 'revoke', { invite_id: invite.id })
      toast.success(kind === 'delete' ? 'Convite excluído.' : 'Convite revogado.')
      setConfirmAction(null)
      await loadInvites()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível concluir a ação.')
    } finally {
      setBusyId(null)
    }
  }

  const renderActions = (invite: MemberInvite, status: InviteStatus, mobile: boolean) => {
    const busy = busyId === invite.id
    const pending = status === 'pending'
    const resendDisabled = !pending
    const revokeDisabled = !pending
    const sendDisabled = !pending || busy

    if (mobile) {
      return (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => void copyInviteLink(invite)} className={MOBILE_BTN}>
            <Copy size={13} /> Link
          </button>
          <BtnAcao slug="members.manage" onClick={() => void sendByEmail(invite)} disabled={sendDisabled} title="Enviar por e-mail" className={MOBILE_BTN_SUCCESS}>
            {busy ? <RefreshCw size={13} className="animate-spin" /> : <Mail size={13} />} E-mail
          </BtnAcao>
          <button type="button" onClick={() => openWhatsApp(invite)} disabled={!pending} className={MOBILE_BTN}>
            <MessageCircle size={13} /> WhatsApp
          </button>
          <BtnAcao slug="members.manage" onClick={() => void resendInvite(invite)} disabled={resendDisabled || busy} title="Reenviar convite" className={MOBILE_BTN}>
            <RefreshCw size={13} /> Reenviar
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
        <BtnAcao slug="members.manage" onClick={() => void sendByEmail(invite)} disabled={sendDisabled} title="Enviar convite por e-mail" className={ICON_BTN_SUCCESS}>
          {busy ? <RefreshCw size={15} className="animate-spin" /> : <Mail size={15} />}
        </BtnAcao>
        <button type="button" onClick={() => openWhatsApp(invite)} disabled={!pending} title="Enviar convite por WhatsApp" aria-label="Enviar convite por WhatsApp" className={ICON_BTN}>
          <MessageCircle size={15} />
        </button>
        <BtnAcao slug="members.manage" onClick={() => void resendInvite(invite)} disabled={resendDisabled || busy} title="Renovar convite (7 dias)" className={ICON_BTN}>
          <RefreshCw size={15} />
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

        {loadError ? (
          <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <AlertTriangle size={28} className="text-amber-500" />
            <p className="text-sm font-semibold text-slate-700">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadInvites()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw size={14} /> Tentar novamente
            </button>
          </div>
        ) : loading && invites.length === 0 ? (
          <div className="flex items-center justify-center gap-2 px-4 py-12 text-sm text-slate-500">
            <Loader2 size={16} className="animate-spin" /> Carregando convites…
          </div>
        ) : invites.length === 0 ? (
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
                              <div className={`text-[11px] ${invite.user_id ? 'text-emerald-600' : 'text-slate-400'}`}>
                                {invite.user_id ? `Usuário: ${invite.user_name || 'cadastrado'}` : 'Sem usuário cadastrado'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="p-3">
                          <span className="syn-pill border border-blue-200 bg-blue-50 text-blue-700">
                            <ShieldCheck size={11} /> {invite.profile_name || invite.role_key}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="max-w-[16rem] truncate font-medium text-slate-700" title={invite.organization_name}>
                            {invite.organization_name}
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
                        <td className="p-3 text-xs text-slate-600">{formatDateTime(invite.created_at)}</td>
                        <td className="p-3">
                          <div className="text-xs font-medium text-slate-700">{formatDate(invite.expires_at)}</div>
                          <div
                            className={`text-[10px] ${
                              status === 'expired'
                                ? 'text-rose-500'
                                : status === 'pending'
                                  ? 'text-amber-600'
                                  : 'text-slate-400'
                            }`}
                          >
                            {relativeExpiry(invite.expires_at, now)}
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
                return (
                  <div key={invite.id} className={`space-y-3 p-4 transition-colors hover:bg-[#f6faff] ${highlightInviteId === invite.id ? 'bg-blue-50/60 ring-1 ring-inset ring-blue-200' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-all text-sm font-semibold text-slate-900">{invite.email}</p>
                        <p className={`text-[11px] ${invite.user_id ? 'text-emerald-600' : 'text-slate-400'}`}>
                          {invite.user_id ? `Usuário: ${invite.user_name || 'cadastrado'}` : 'Sem usuário cadastrado'}
                        </p>
                      </div>
                      <StatusPill status={status} />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="syn-pill border border-blue-200 bg-blue-50 text-blue-700">
                        <ShieldCheck size={11} /> {invite.profile_name || invite.role_key}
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
                        <Building2 size={11} /> <span className="truncate">{invite.organization_name}</span>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-lg bg-slate-50 p-2">
                        <span className="block text-slate-400">Enviado em</span>
                        <span className="font-medium text-slate-700">{formatDate(invite.created_at)}</span>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-2">
                        <span className="block text-slate-400">Expira em</span>
                        <span className="font-medium text-slate-700">{formatDate(invite.expires_at)}</span>
                        <span className="block text-[10px] text-slate-400">{relativeExpiry(invite.expires_at, now)}</span>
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
            O convite é gravado no servidor e vale em qualquer navegador. Depois de criado, envie o
            link por <b>e-mail</b> ou <b>WhatsApp</b> pela lista de convites; o convidado aceita em{' '}
            <code className="rounded bg-white/70 px-1">/convite/…</code>.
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
                if (event.key === 'Enter') void submitInvite()
              }}
              placeholder="pessoa@escritorio.com"
              className="mt-1 w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm outline-none transition-colors focus:border-blue-300"
            />
          </label>

          <label className="block text-xs font-semibold text-slate-600">
            Telefone / WhatsApp (opcional)
            <input
              type="tel"
              value={form.phone}
              onChange={(event) => setForm((prev) => ({ ...prev, phone: event.target.value }))}
              placeholder="(00) 00000-0000"
              className="mt-1 w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm outline-none transition-colors focus:border-blue-300"
            />
            <span className="mt-1 block text-[10px] font-normal text-slate-400">
              Se informado, o botão WhatsApp abre a conversa direto com esse número.
            </span>
          </label>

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
              <span className="truncate text-[11px] text-slate-400">/convite/…</span>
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
              onClick={() => void submitInvite()}
              disabled={creating || !form.email.trim() || companies.length === 0}
              className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
            >
              {creating ? <RefreshCw size={15} className="animate-spin" /> : <MailPlus size={15} />}
              {creating ? 'Criando…' : 'Criar convite'}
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
                  ? 'O convite será removido definitivamente. Esta ação não pode ser desfeita.'
                  : 'O convite ficará marcado como revogado e o link não poderá mais ser aceito. Para gerar um novo, crie outro convite.'}
              </p>
            </div>
            <div className="rounded-xl border border-[#e3e8f2] bg-[#f9fbfe] p-3 text-xs">
              <div className="break-all font-semibold text-slate-800">{confirmAction.invite.email}</div>
              <div className="mt-0.5 text-slate-500">
                {confirmAction.invite.organization_name} · {confirmAction.invite.profile_name || confirmAction.invite.role_key}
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
                onClick={() => void runConfirmedAction()}
                disabled={busyId === confirmAction.invite.id}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition sm:w-auto ${
                  confirmAction.kind === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {busyId === confirmAction.invite.id ? (
                  <RefreshCw size={15} className="animate-spin" />
                ) : confirmAction.kind === 'delete' ? (
                  <Trash2 size={15} />
                ) : (
                  <Ban size={15} />
                )}
                {confirmAction.kind === 'delete' ? 'Excluir' : 'Revogar'}
              </BtnAcao>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
