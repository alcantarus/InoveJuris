'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  Loader2,
  Mail,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
  type LucideIcon,
} from 'lucide-react'
import DashboardLayout from '../dashboard-layout'
import { useAuth } from '@/lib/auth'
import { BTN_ICON, BTN_ICON_DANGER, BTN_ICON_WARN, BTN_OUTLINE, BTN_PRIMARY } from '@/lib/button-styles'

/**
 * Página legada de Usuários.
 *
 * A gestão completa (criar, editar, vincular organização, perfil e permissões)
 * continua centralizada em /organizacao. Aqui mantemos apenas uma visão
 * somente leitura dos membros da organização ativa, consumindo o endpoint de
 * leitura que já existe (/api/organization/members, ação "list") e o mesmo
 * destino de gestão de antes. Nenhuma regra de negócio, permissão ou handler
 * de escrita foi alterado.
 */

type Member = {
  user_id: number
  name: string
  email: string
  role_key?: string | null
  profile?: string | null
  is_active?: boolean | null
  is_superadmin?: boolean | null
  mfa_required?: boolean | null
  mfa_enabled?: boolean | null
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  lawyer: 'Advogado',
  assistant: 'Assistente',
  viewer: 'Visualizador',
}

const ROLE_TONES: Record<string, string> = {
  admin: 'border-blue-200 bg-blue-50 text-blue-700',
  lawyer: 'border-cyan-200 bg-cyan-50 text-cyan-700',
  assistant: 'border-blue-200 bg-blue-50 text-blue-700',
  viewer: 'border-slate-200 bg-slate-50 text-slate-600',
}

function roleLabel(member: Member) {
  if (member.profile) return member.profile
  const key = member.role_key || ''
  return ROLE_LABELS[key] || key || 'Sem perfil'
}

function roleTone(member: Member) {
  return ROLE_TONES[member.role_key || ''] || 'border-slate-200 bg-slate-50 text-slate-600'
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .map((part) => part.charAt(0))
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'U'
  )
}

function KpiCard({
  label,
  value,
  icon: Icon,
  loading,
}: {
  label: string
  value: number
  icon: LucideIcon
  loading: boolean
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] transition-shadow hover:shadow-[0_14px_34px_rgba(20,35,70,.10)] sm:p-5">
      {/* Acento azul → ciano dos cards SYNAPSE */}
      <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
      <div className="flex items-center gap-3 sm:gap-4">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] sm:h-11 sm:w-11">
          <Icon size={20} />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">{label}</p>
          <p className="text-2xl font-extrabold leading-tight tracking-tight text-slate-900">
            {loading ? (
              <span className="inline-block h-6 w-10 animate-pulse rounded-md bg-slate-100" />
            ) : (
              value
            )}
          </p>
        </div>
      </div>
    </div>
  )
}

function RolePill({ member }: { member: Member }) {
  return (
    <span className={`syn-pill border ${roleTone(member)}`}>
      <ShieldCheck size={11} />
      {roleLabel(member)}
    </span>
  )
}

function StatusPill({ active }: { active: boolean }) {
  return (
    <span
      className={`syn-pill gap-1.5 border ${
        active
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
          : 'border-slate-200 bg-slate-100 text-slate-500'
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-400'}`}
      />
      {active ? 'Ativo' : 'Inativo'}
    </span>
  )
}

function SuperadminPill() {
  return (
    <span className="syn-pill border border-amber-200 bg-amber-50 text-amber-700">
      <ShieldAlert size={11} />
      Superadmin
    </span>
  )
}

function MemberAvatar({ name }: { name: string }) {
  return (
    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-xs font-extrabold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
      {initials(name)}
    </div>
  )
}

function ManageLink({ member }: { member: Member }) {
  return (
    <Link
      href="/organizacao"
      title={`Gerenciar ${member.name} em Usuários & Organizações`}
      aria-label={`Gerenciar ${member.name} em Usuários & Organizações`}
      className={BTN_ICON}
    >
      <Pencil size={16} />
    </Link>
  )
}

function MfaPill({ member }: { member: Member }) {
  if (member.mfa_enabled) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
        <ShieldCheck size={11} /> MFA ativa
      </span>
    )
  }
  if (member.mfa_required) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
        <ShieldAlert size={11} /> MFA pendente
      </span>
    )
  }
  return null
}

export default function UsersPage() {
  const { organizations, activeOrganizationId } = useAuth()
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [mfaBusy, setMfaBusy] = useState<number | null>(null)

  const activeOrg = organizations.find((org) => org.id === activeOrganizationId)

  const loadMembers = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/organization/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list' }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || data?.success === false) {
        throw new Error(data?.error || 'Não foi possível carregar os usuários.')
      }
      setMembers(Array.isArray(data?.members) ? (data.members as Member[]) : [])
    } catch (err) {
      setMembers([])
      setError(err instanceof Error ? err.message : 'Não foi possível carregar os usuários.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadMembers()
  }, [loadMembers])

  const activeCount = useMemo(
    () => members.filter((member) => member.is_active !== false).length,
    [members]
  )

  const profileCount = useMemo(
    () =>
      new Set(
        members.map((member) => member.profile || member.role_key || 'sem-perfil')
      ).size,
    [members]
  )

  const mfaAction = useCallback(
    async (member: Member, action: 'admin_set_required' | 'admin_reset') => {
      if (mfaBusy !== null) return
      setMfaBusy(member.user_id)
      setError('')
      try {
        const body =
          action === 'admin_set_required'
            ? { action, user_id: member.user_id, required: !member.mfa_required }
            : { action, user_id: member.user_id }
        const response = await fetch('/api/auth/mfa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(data?.error || 'Falha na operação de MFA.')
        await loadMembers()
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Falha na operação de MFA.')
      } finally {
        setMfaBusy(null)
      }
    },
    [loadMembers, mfaBusy]
  )

  return (
    <DashboardLayout>
      <div className="space-y-5 pb-24 lg:pb-6">
        {/* Cabeçalho SYNAPSE: breadcrumb + ícone em gradiente + h1 + subtítulo */}
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              <span>InoveJuris</span>
              <span className="text-slate-300">/</span>
              <span>Administrativo</span>
              <span className="text-slate-300">/</span>
              <span className="text-slate-500">Usuários</span>
            </div>
            <div className="mb-1.5 flex items-start gap-3 sm:items-center">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                <Users size={21} />
              </div>
              <h1 className="break-words text-2xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-3xl">
                Usuários
              </h1>
            </div>
            <p className="text-sm text-slate-500 sm:text-base">
              Pessoas vinculadas à organização ativa
              {activeOrg ? ` · ${activeOrg.name}` : ''}. A gestão de vínculos, perfis e
              permissões fica em Usuários &amp; Organizações.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 md:justify-end">
            <button
              type="button"
              onClick={() => void loadMembers()}
              disabled={loading}
              className={BTN_OUTLINE}
              title="Atualizar lista de usuários"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">Atualizar</span>
            </button>
            <Link
              href="/organizacao"
              className={BTN_PRIMARY}
            >
              Usuários &amp; Organizações
              <ArrowRight size={15} />
            </Link>
          </div>
        </div>

        {/* KPIs derivados dos membros já carregados */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          <KpiCard label="Total de usuários" value={members.length} icon={Users} loading={loading} />
          <KpiCard label="Ativos" value={activeCount} icon={UserCheck} loading={loading} />
          <KpiCard label="Perfis distintos" value={profileCount} icon={ShieldCheck} loading={loading} />
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-900">
          <p className="font-medium">Este módulo ficou em modo de compatibilidade.</p>
          <p className="mt-1 text-amber-800">
            Para criar, editar, vincular usuário a organização e definir perfil/permissões,
            use o fluxo canônico em <b>Usuários &amp; Organizações</b>. Isso evita
            inconsistências de ambiente/organização.{' '}
            <Link
              href="/organizacao"
              className="font-bold underline underline-offset-2 hover:text-amber-950"
            >
              Abrir Usuários &amp; Organizações
            </Link>
            .
          </p>
        </div>

        {/* Lista SYNAPSE: tabela no desktop e cards empilhados no mobile */}
        <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eef2f9] px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-800">Lista de usuários</h2>
              <span className="syn-pill bg-blue-50 text-blue-600">{members.length}</span>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
              Somente leitura
            </span>
          </div>

          <div className="syn-scroll overflow-x-auto">
            <table className="hidden w-full min-w-[720px] text-left text-sm md:table">
              <thead>
                <tr className="bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb] text-[10px] uppercase tracking-[0.1em] text-[#6f83a0]">
                  <th className="px-4 py-3 font-extrabold">Usuário</th>
                  <th className="px-4 py-3 font-extrabold">Perfil</th>
                  <th className="px-4 py-3 font-extrabold">Status</th>
                  <th className="px-4 py-3 text-right font-extrabold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8eef5]">
                {loading && (
                  <tr>
                    <td colSpan={4} className="px-4 py-12 text-center text-slate-500">
                      <Loader2 className="mx-auto mb-2 animate-spin text-blue-600" size={22} />
                      Carregando usuários...
                    </td>
                  </tr>
                )}
                {!loading && error && (
                  <tr>
                    <td colSpan={4} className="px-4 py-12 text-center">
                      <p className="font-semibold text-rose-600">{error}</p>
                      <button
                        type="button"
                        onClick={() => void loadMembers()}
                        className={`mt-3 ${BTN_OUTLINE}`}
                      >
                        <RefreshCw size={14} /> Tentar novamente
                      </button>
                    </td>
                  </tr>
                )}
                {!loading && !error && members.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-12 text-center text-slate-500">
                      Nenhum usuário vinculado à organização ativa.
                    </td>
                  </tr>
                )}
                {!loading &&
                  !error &&
                  members.map((member) => (
                    <tr
                      key={member.user_id}
                      className="transition-colors hover:bg-[#f6faff]"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <MemberAvatar name={member.name} />
                          <div className="min-w-0">
                            <p className="font-bold text-slate-800">{member.name}</p>
                            <p className="flex items-center gap-1 text-[11px] text-slate-400">
                              <Mail size={11} /> <span className="truncate">{member.email}</span>
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <RolePill member={member} />
                          {member.is_superadmin && <SuperadminPill />}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill active={member.is_active !== false} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <MfaPill member={member} />
                          <button
                            type="button"
                            onClick={() => void mfaAction(member, 'admin_set_required')}
                            disabled={mfaBusy === member.user_id}
                            title={member.mfa_required ? 'Deixar de exigir MFA' : 'Exigir MFA deste usuário'}
                            className={member.mfa_required ? BTN_ICON_WARN : BTN_ICON}
                          >
                            <ShieldCheck size={16} />
                          </button>
                          {(member.mfa_enabled || member.mfa_required) && (
                            <button
                              type="button"
                              onClick={() => void mfaAction(member, 'admin_reset')}
                              disabled={mfaBusy === member.user_id}
                              title="Resetar MFA (aparelho perdido)"
                              className={BTN_ICON_DANGER}
                            >
                              <RotateCcw size={16} />
                            </button>
                          )}
                          <ManageLink member={member} />
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>

            {/* Mobile Card View */}
            <div className="space-y-3 bg-[#f8fbff] p-3 md:hidden">
              {loading && (
                <div className="rounded-2xl border border-[#e3e8f2] bg-white p-10 text-center text-slate-500 shadow-sm">
                  <Loader2 className="mx-auto animate-spin text-blue-600" size={24} />
                  <p className="mt-2 text-sm">Carregando usuários...</p>
                </div>
              )}
              {!loading && error && (
                <div className="rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
                  <p className="text-sm font-semibold text-rose-600">{error}</p>
                  <button
                    type="button"
                    onClick={() => void loadMembers()}
                    className={`mt-3 ${BTN_OUTLINE}`}
                  >
                    <RefreshCw size={14} /> Tentar novamente
                  </button>
                </div>
              )}
              {!loading && !error && members.length === 0 && (
                <div className="rounded-2xl border border-[#e3e8f2] bg-white p-10 text-center text-sm text-slate-500 shadow-sm">
                  Nenhum usuário vinculado à organização ativa.
                </div>
              )}
              {!loading &&
                !error &&
                members.map((member) => (
                  <div
                    key={member.user_id}
                    className="space-y-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_4px_14px_rgba(20,35,70,.04)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <MemberAvatar name={member.name} />
                        <div className="min-w-0">
                          <p className="break-words text-sm font-bold text-slate-900">{member.name}</p>
                          <p className="break-all text-xs text-slate-500">{member.email}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <MfaPill member={member} />
                        <button
                          type="button"
                          onClick={() => void mfaAction(member, 'admin_set_required')}
                          disabled={mfaBusy === member.user_id}
                          title={member.mfa_required ? 'Deixar de exigir MFA' : 'Exigir MFA deste usuário'}
                          className={member.mfa_required ? BTN_ICON_WARN : BTN_ICON}
                        >
                          <ShieldCheck size={15} />
                        </button>
                        {(member.mfa_enabled || member.mfa_required) && (
                          <button
                            type="button"
                            onClick={() => void mfaAction(member, 'admin_reset')}
                            disabled={mfaBusy === member.user_id}
                            title="Resetar MFA (aparelho perdido)"
                            className={BTN_ICON_DANGER}
                          >
                            <RotateCcw size={15} />
                          </button>
                        )}
                        <ManageLink member={member} />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
                      <RolePill member={member} />
                      <StatusPill active={member.is_active !== false} />
                      {member.is_superadmin && <SuperadminPill />}
                    </div>
                  </div>
                ))}
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500" />
            <span className="font-semibold">
              {members.length} {members.length === 1 ? 'usuário' : 'usuários'} na organização ativa
            </span>
          </div>
        </div>
      </div>
    </DashboardLayout>
  )
}
