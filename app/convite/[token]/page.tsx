'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
  Mail,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { useAuth } from '@/lib/auth'

type InvitePreview = {
  email_masked: string
  profile_name: string | null
  role_key: string
  organization_name: string
  environment: 'production' | 'test'
  status: 'pending' | 'accepted' | 'revoked' | 'expired'
  expires_at: string
}

type AcceptResult = {
  organization_name: string
  profile_name: string | null
  already_member: boolean
}

const STATUS_MESSAGE: Record<Exclude<InvitePreview['status'], 'pending'>, { title: string; text: string }> = {
  accepted: { title: 'Convite já aceito', text: 'Este convite já foi utilizado. Se você já é membro, basta entrar no sistema.' },
  revoked: { title: 'Convite revogado', text: 'Este convite foi revogado pelo administrador. Peça um novo convite.' },
  expired: { title: 'Convite expirado', text: 'A validade deste convite terminou. Peça ao administrador para gerar um novo.' },
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export default function ConvitePage() {
  const params = useParams<{ token: string }>()
  const token = typeof params?.token === 'string' ? params.token : ''
  const router = useRouter()
  const { user } = useAuth()

  const [loading, setLoading] = useState(true)
  const [invite, setInvite] = useState<InvitePreview | null>(null)
  const [error, setError] = useState('')
  const [accepting, setAccepting] = useState(false)
  const [acceptError, setAcceptError] = useState('')
  const [accepted, setAccepted] = useState<AcceptResult | null>(null)

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/invites?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Convite não encontrado.')
      setInvite(data.invite as InvitePreview)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível consultar o convite.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  const loginHref = useMemo(
    () => `/login?next=${encodeURIComponent(`/convite/${token}`)}`,
    [token]
  )

  const accept = async () => {
    setAccepting(true)
    setAcceptError('')
    try {
      const response = await fetch('/api/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível aceitar o convite.')
      setAccepted({
        organization_name: data.organization_name || invite?.organization_name || 'Organização',
        profile_name: data.profile_name || null,
        already_member: data.already_member === true,
      })
    } catch (err) {
      setAcceptError(err instanceof Error ? err.message : 'Não foi possível aceitar o convite.')
    } finally {
      setAccepting(false)
    }
  }

  return (
    <div className="flex min-h-[100dvh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg">
        <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_24px_60px_-24px_rgba(20,35,70,.35)]">
          <div className="relative h-1.5 bg-gradient-to-r from-blue-600 to-cyan-500" />

          <div className="p-6 sm:p-8">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-sm">
                <Mail size={16} />
              </span>
              <div className="min-w-0">
                <h1 className="text-lg font-extrabold tracking-tight text-slate-900">Convite para organização</h1>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">InoveJuris</p>
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
                <Loader2 size={16} className="animate-spin" /> Consultando convite…
              </div>
            ) : error ? (
              <div className="mt-6 flex flex-col items-center gap-3 rounded-xl border border-rose-100 bg-rose-50/60 px-4 py-8 text-center">
                <AlertTriangle size={26} className="text-rose-500" />
                <p className="text-sm font-semibold text-rose-700">{error}</p>
                <p className="text-xs text-rose-600/80">
                  Confira se o link está completo ou peça um novo convite ao administrador.
                </p>
              </div>
            ) : accepted ? (
              <div className="mt-6 flex flex-col items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-8 text-center">
                <CheckCircle2 size={30} className="text-emerald-600" />
                <p className="text-sm font-extrabold text-emerald-800">
                  {accepted.already_member
                    ? 'Você já era membro desta organização'
                    : 'Convite aceito com sucesso!'}
                </p>
                <p className="text-xs text-emerald-700/80">
                  {accepted.organization_name}
                  {accepted.profile_name ? ` · ${accepted.profile_name}` : ''}
                </p>
                <Link
                  href="/"
                  className="mt-1 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:from-blue-700 hover:to-cyan-600"
                >
                  Ir para o sistema <ArrowRight size={15} />
                </Link>
              </div>
            ) : invite ? (
              <div className="mt-5 space-y-4">
                {invite.status === 'pending' ? (
                  <>
                    <p className="text-sm leading-relaxed text-slate-600">
                      Você foi convidado(a) para participar de{' '}
                      <strong className="text-slate-900">{invite.organization_name}</strong> no InoveJuris.
                    </p>

                    <div className="grid gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-4 text-xs sm:grid-cols-2">
                      <div className="flex items-center gap-2 text-slate-600">
                        <Building2 size={14} className="shrink-0 text-slate-400" />
                        <span className="min-w-0 truncate font-semibold text-slate-800">{invite.organization_name}</span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-600">
                        <ShieldCheck size={14} className="shrink-0 text-slate-400" />
                        <span className="font-semibold text-slate-800">{invite.profile_name || invite.role_key}</span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-600">
                        <Mail size={14} className="shrink-0 text-slate-400" />
                        <span className="font-semibold text-slate-800">{invite.email_masked}</span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-600">
                        <Clock size={14} className="shrink-0 text-slate-400" />
                        <span className="font-semibold text-slate-800">Vale até {formatDate(invite.expires_at)}</span>
                      </div>
                    </div>

                    {user ? (
                      <>
                        <p className="text-xs text-slate-500">
                          Você está logado como <strong className="text-slate-700">{user.email}</strong>.
                        </p>
                        {acceptError && (
                          <p className="flex items-start gap-1.5 rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                            <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {acceptError}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => void accept()}
                          disabled={accepting}
                          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {accepting ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                          {accepting ? 'Aceitando…' : 'Aceitar convite'}
                        </button>
                      </>
                    ) : (
                      <>
                        <p className="text-xs text-slate-500">
                          Entre com a conta do e-mail convidado para aceitar.
                        </p>
                        <button
                          type="button"
                          onClick={() => router.push(loginHref)}
                          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600"
                        >
                          <LogIn size={16} /> Entrar para aceitar
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-8 text-center">
                    <XCircle size={28} className="text-slate-400" />
                    <p className="text-sm font-extrabold text-slate-800">{STATUS_MESSAGE[invite.status].title}</p>
                    <p className="max-w-sm text-xs leading-relaxed text-slate-500">{STATUS_MESSAGE[invite.status].text}</p>
                    <Link href="/login" className="mt-1 text-xs font-bold text-blue-700 underline-offset-2 hover:underline">
                      Ir para o login
                    </Link>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>

        <p className="mt-4 text-center text-[11px] text-slate-400">
          InoveJuris · Automação Jurídica
        </p>
      </div>
    </div>
  )
}
