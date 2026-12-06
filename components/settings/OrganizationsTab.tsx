'use client'

import { useCallback, useEffect, useState } from 'react'
import { Users, Plus, Pencil, Ban, ShieldCheck, AlertCircle, Loader2, Search, Eye, X, Settings2, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  FormSection,
  ModalFooter,
  SETTINGS_INPUT,
  SETTINGS_LABEL,
  SETTINGS_PRIMARY,
  SETTINGS_SECONDARY,
  SETTINGS_SECTION_ICON,
} from './SettingsForm'

type Member = {
  user_id: number
  name: string
  email: string
  role_key: string
  is_active: boolean
  invited_by: number | null
}

const ROLES = [
  { value: 'admin', label: 'Administrador' },
  { value: 'lawyer', label: 'Advogado' },
  { value: 'assistant', label: 'Assistente' },
  { value: 'viewer', label: 'Somente leitura' },
]

const roleLabel = (role: string) => ROLES.find((r) => r.value === role)?.label || role

const PERMISSION_GROUPS = [
  {
    label: 'Navegação e consulta',
    items: [
      { key: 'p1', label: 'Ver dashboard' },
      { key: 'p2', label: 'Consultar contratos' },
      { key: 'p3', label: 'Consultar financeiro' },
      { key: 'p4', label: 'Ver relatórios' },
    ],
  },
  {
    label: 'Operação',
    items: [
      { key: 'p5', label: 'Criar e editar contratos' },
      { key: 'p6', label: 'Registrar pagamentos' },
      { key: 'p7', label: 'Gerar relatórios' },
      { key: 'p8', label: 'Enviar documentos' },
    ],
  },
  {
    label: 'Administração',
    items: [
      { key: 'p9', label: 'Gerenciar membros' },
      { key: 'p10', label: 'Configurações' },
      { key: 'p11', label: 'Marketing' },
      { key: 'p12', label: 'Backup manual' },
    ],
  },
]

const ALL_PERMISSION_KEYS = PERMISSION_GROUPS.flatMap((group) => group.items.map((item) => item.key))
const permissionLabel = (key: string) =>
  PERMISSION_GROUPS.flatMap((group) => group.items).find((item) => item.key === key)?.label || key

export function OrganizationsTab() {
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('viewer')
  const [editMember, setEditMember] = useState<Member | null>(null)
  const [editRole, setEditRole] = useState('viewer')
  const [busy, setBusy] = useState(false)
  const [permTarget, setPermTarget] = useState<Member | null>(null)
  const [permKeys, setPermKeys] = useState<string[]>([])
  const [permInitial, setPermInitial] = useState<string[]>([])
  const [permSearch, setPermSearch] = useState('')
  const [permBusy, setPermBusy] = useState(false)
  const [permPreview, setPermPreview] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/organization/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list' }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.success) {
        setError(data.error || 'Não foi possível carregar os membros.')
        return
      }
      setMembers(data.members || [])
    } catch {
      setError('Falha de comunicação com o servidor.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function runAction(payload: Record<string, unknown>, successMessage: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/organization/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.success) {
        setError(data.error || 'Não foi possível concluir a operação.')
        return false
      }
      setNotice(successMessage)
      await load()
      return true
    } catch {
      setError('Falha de comunicação com o servidor.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function openPermissions(member: Member) {
    setError('')
    setPermBusy(true)
    setPermTarget(member)
    setPermSearch('')
    setPermPreview(false)
    try {
      const response = await fetch('/api/organization/demo-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'targets' }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.success) {
        setError(data.error || 'Não foi possível carregar as permissões.')
        return
      }
      const target = (data.targets || []).find(
        (item: { user_id: number }) => item.user_id === member.user_id
      )
      const keys: string[] = target?.permissions || []
      setPermKeys(keys)
      setPermInitial([...keys])
    } catch {
      setError('Falha de comunicação com o servidor.')
    } finally {
      setPermBusy(false)
    }
  }

  function togglePermission(key: string) {
    setPermKeys((current) =>
      current.includes(key) ? current.filter((k) => k !== key) : [...current, key]
    )
  }

  const addedPermissions = permKeys.filter((key) => !permInitial.includes(key))
  const removedPermissions = permInitial.filter((key) => !permKeys.includes(key))

  async function savePermissions() {
    if (!permTarget) return
    setPermBusy(true)
    setError('')
    try {
      const response = await fetch('/api/organization/demo-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set',
          user_id: permTarget.user_id,
          keys: permKeys,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.success) {
        setError(data.error || 'Não foi possível salvar as permissões.')
        return
      }
      const added = (data.added || []).length
      const removed = (data.removed || []).length
      setNotice(
        `Permissões de ${permTarget.name} salvas: +${added} liberadas, −${removed} removidas.`
      )
      setPermInitial([...permKeys])
      setPermTarget(null)
    } catch {
      setError('Falha de comunicação com o servidor.')
    } finally {
      setPermBusy(false)
    }
  }

  async function handleInvite(event: React.FormEvent) {
    event.preventDefault()
    const ok = await runAction(
      { action: 'invite', email: inviteEmail, role: inviteRole },
      'Membro convidado com sucesso.'
    )
    if (ok) {
      setInviteOpen(false)
      setInviteEmail('')
      setInviteRole('viewer')
    }
  }

  async function handleChangeRole(event: React.FormEvent) {
    event.preventDefault()
    if (!editMember) return
    const ok = await runAction(
      { action: 'update_role', user_id: editMember.user_id, role: editRole },
      'Cargo alterado com sucesso.'
    )
    if (ok) setEditMember(null)
  }

  async function handleRemove(member: Member) {
    if (!window.confirm(`Revogar o acesso de ${member.name} a esta empresa?`)) return
    await runAction({ action: 'remove', user_id: member.user_id }, 'Vínculo revogado.')
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-blue-100 p-2 text-blue-600">
              <Users size={24} />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Membros da Empresa</h1>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            Membros da empresa ativa. Cargos e permissões são definidos por empresa.
          </p>
        </div>
        <button
          onClick={() => setInviteOpen(true)}
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
        >
          <Plus size={16} /> Convidar membro
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-700">
          <AlertCircle size={18} className="shrink-0" />
          <span className="text-sm font-medium">{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-700">
          <ShieldCheck size={18} className="shrink-0" />
          <span className="text-sm font-medium">{notice}</span>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-slate-500">
            <Loader2 size={18} className="animate-spin" /> Carregando membros...
          </div>
        ) : members.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Nenhum membro encontrado nesta empresa.
          </div>
        ) : (
          <>
            <div className="hidden grid-cols-[2fr_2fr_1.2fr_1fr_1.6fr] gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500 md:grid">
              <span>Nome</span><span>E-mail</span><span>Cargo</span><span>Status</span>
              <span className="text-right">Ações</span>
            </div>
            <div className="divide-y divide-slate-100">
              {members.map((member) => (
                <div
                  key={member.user_id}
                  className="grid gap-3 px-5 py-4 text-sm md:grid-cols-[2fr_2fr_1.2fr_1fr_1.6fr] md:items-center"
                >
                  <div className="font-semibold text-slate-900">{member.name}</div>
                  <div className="truncate text-slate-600">{member.email}</div>
                  <div>
                    <span className={cn(
                      'rounded-full px-2.5 py-1 text-[11px] font-bold',
                      member.role_key === 'admin'
                        ? 'bg-blue-100 text-blue-700'
                        : 'bg-slate-100 text-slate-600'
                    )}>
                      {roleLabel(member.role_key)}
                    </span>
                  </div>
                  <div>
                    <span className={cn(
                      'rounded-full px-2.5 py-1 text-[11px] font-bold',
                      member.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                    )}>
                      {member.is_active ? 'Ativo' : 'Revogado'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <button
                      onClick={() => { setEditMember(member); setEditRole(member.role_key) }}
                      disabled={busy || !member.is_active}
                      className="flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Pencil size={13} /> Cargo
                    </button>
                    <button
                      onClick={() => void openPermissions(member)}
                      className="rounded-md border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-50"
                    >
                      Definir acesso
                    </button>
                    <button
                      onClick={() => void handleRemove(member)}
                      disabled={busy || !member.is_active}
                      className="flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Ban size={13} /> Revogar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={(e) => void handleInvite(e)}
            className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-2xl sm:max-h-[85dvh]"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5 sm:p-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className={SETTINGS_SECTION_ICON}>
                  <Users size={16} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-slate-900">Convidar membro</h2>
                  <p className="text-xs text-slate-500">
                    Informe o e-mail de um usuário já cadastrado no sistema.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
              <FormSection title="Convite" icon={Users}>
                <div>
                  <label className={SETTINGS_LABEL}>E-mail</label>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className={SETTINGS_INPUT}
                    placeholder="nome@escritorio.com.br"
                  />
                </div>
                <div>
                  <label className={SETTINGS_LABEL}>Cargo nesta empresa</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className={SETTINGS_INPUT}
                  >
                    {ROLES.map((role) => (
                      <option key={role.value} value={role.value}>{role.label}</option>
                    ))}
                  </select>
                </div>
              </FormSection>
            </div>
            <ModalFooter className="px-4 sm:px-6">
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className={SETTINGS_SECONDARY}
              >
                <X size={16} />
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className={SETTINGS_PRIMARY}
              >
                <Check size={16} />
                {busy ? 'Salvando...' : 'Salvar'}
              </button>
            </ModalFooter>
          </form>
        </div>
      )}

      {editMember && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={(e) => void handleChangeRole(e)}
            className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-2xl sm:max-h-[85dvh]"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5 sm:p-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className={SETTINGS_SECTION_ICON}>
                  <ShieldCheck size={16} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-slate-900">Alterar cargo</h2>
                  <p className="truncate text-xs text-slate-500">{editMember.name} · {editMember.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditMember(null)}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
              <FormSection title="Cargo do membro" icon={ShieldCheck}>
                <div>
                  <label className={SETTINGS_LABEL}>Novo cargo</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value)}
                    className={SETTINGS_INPUT}
                  >
                    {ROLES.map((role) => (
                      <option key={role.value} value={role.value}>{role.label}</option>
                    ))}
                  </select>
                </div>
              </FormSection>
            </div>
            <ModalFooter className="px-4 sm:px-6">
              <button
                type="button"
                onClick={() => setEditMember(null)}
                className={SETTINGS_SECONDARY}
              >
                <X size={16} />
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className={SETTINGS_PRIMARY}
              >
                <Check size={16} />
                {busy ? 'Salvando...' : 'Salvar'}
              </button>
            </ModalFooter>
          </form>
        </div>
      )}

      {permTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-2xl sm:max-h-[88dvh]">
            <div className="border-b border-slate-100 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={SETTINGS_SECTION_ICON}>
                    <ShieldCheck size={16} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-slate-900">Definir acesso à homologação</h2>
                    <p className="mt-1 text-sm text-slate-500">
                      {permTarget.name} · {permTarget.email}. Escolha função por função — não há perfis prontos.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setPermTarget(null)}
                  className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                  aria-label="Fechar"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    value={permSearch}
                    onChange={(e) => setPermSearch(e.target.value)}
                    placeholder="Buscar funcionalidade..."
                    className={`${SETTINGS_INPUT} py-2 pl-9 pr-3`}
                  />
                </div>
                <button
                  onClick={() => setPermKeys([...ALL_PERMISSION_KEYS])}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Liberar todas
                </button>
                <button
                  onClick={() => setPermKeys([])}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Remover todas
                </button>
                <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700">
                  {permKeys.length} de 12 liberadas
                </span>
                <span className="rounded-full bg-blue-100 px-2.5 py-1 text-[11px] font-extrabold text-blue-700">
                  +{addedPermissions.length} adicionadas · −{removedPermissions.length} removidas
                </span>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
              {PERMISSION_GROUPS.map((group) => {
                const items = group.items.filter((item) =>
                  item.label.toLowerCase().includes(permSearch.toLowerCase())
                )
                if (items.length === 0) return null
                const GroupIcon =
                  group.label === 'Administração' ? ShieldCheck : group.label === 'Operação' ? Settings2 : Eye
                return (
                  <FormSection key={group.label} title={group.label} icon={GroupIcon}>
                    <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-[#e3e8f2]">
                      {items.map((item) => {
                        const enabled = permKeys.includes(item.key)
                        return (
                          <div key={item.key} className="flex items-center justify-between gap-4 px-4 py-3">
                            <span className="text-sm text-slate-700">{item.label}</span>
                            <button
                              type="button"
                              onClick={() => togglePermission(item.key)}
                              className={cn(
                                'relative h-6 w-11 shrink-0 rounded-full transition-colors',
                                enabled ? 'bg-emerald-600' : 'bg-slate-300'
                              )}
                              aria-label={enabled ? `Desativar ${item.label}` : `Ativar ${item.label}`}
                            >
                              <span className={cn(
                                'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all',
                                enabled ? 'left-[22px]' : 'left-0.5'
                              )} />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </FormSection>
                )
              })}

              {permPreview && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                  <p className="flex items-center gap-2 text-sm font-bold text-amber-800">
                    <Eye size={16} /> Prévia — como {permTarget.name} verá a homologação
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
                        Funcionalidades liberadas
                      </p>
                      <ul className="mt-1 space-y-1 text-xs text-slate-700">
                        {permKeys.length === 0 && <li>Nenhuma</li>}
                        {permKeys.map((key) => <li key={key}>✓ {permissionLabel(key)}</li>)}
                      </ul>
                    </div>
                    <div>
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">
                        Funcionalidades ocultas
                      </p>
                      <ul className="mt-1 space-y-1 text-xs text-slate-700">
                        {ALL_PERMISSION_KEYS.filter((key) => !permKeys.includes(key)).map((key) => (
                          <li key={key}>✕ {permissionLabel(key)}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <ModalFooter className="flex-wrap px-4 sm:px-6">
              <button
                onClick={() => setPermPreview((v) => !v)}
                className="mr-auto flex h-10 items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3 text-sm font-semibold text-amber-700 transition-colors hover:bg-amber-100"
              >
                <Eye size={16} /> {permPreview ? 'Ocultar prévia' : 'Ver como ele vê'}
              </button>
              <button
                onClick={() => setPermTarget(null)}
                className={SETTINGS_SECONDARY}
              >
                <X size={16} />
                Cancelar
              </button>
              <button
                onClick={() => void savePermissions()}
                disabled={permBusy}
                className={SETTINGS_PRIMARY}
              >
                <Check size={16} />
                {permBusy ? 'Salvando...' : 'Salvar'}
              </button>
            </ModalFooter>
          </div>
        </div>
      )}
    </div>
  )
}
