'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import {
  ArrowLeft, ArrowRight, Building2, Check, Eye, HelpCircle, KeyRound, Pencil,
  Plus, Search, ShieldCheck, Users, X,
} from 'lucide-react'
import { toast } from 'sonner'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { getAppEnv } from '@/lib/env'
import { BtnAcao } from '@/components/BtnAcao'

type Company = { id: string; name: string; is_demo: boolean; members?: number }
type Profile = { id: number; name: string; description: string; environment: string; keys: string[] }
type Member = {
  user_id: number
  name: string
  email: string
  role_key: string
  profile: string | null
  role_id: number | null
  is_superadmin?: boolean
  keys: string[]
  overrides: Array<{ key: string; allow: boolean }>
}
type Person = {
  id: number
  name: string
  email: string
  role_name?: string
  canAccessProdEnv?: boolean
  canAccessTestEnv?: boolean
  expiration_date?: string | null
  companies?: Array<{ id: string; name: string; is_demo: boolean }>
}
type Permission = { slug: string; description: string }

type Tab = 'pessoas' | 'empresas' | 'perfis' | 'catalogo' | 'acesso'

const ENV_LABEL: Record<string, string> = { production: 'Produção', test: 'Homologação' }
const envBadgeClass = (env: string) =>
  env === 'test'
    ? 'bg-amber-100 text-amber-800'
    : 'bg-emerald-100 text-emerald-800'

const LEGACY_KEYS = [
  ['p1', 'Ver dashboard'], ['p2', 'Consultar contratos'], ['p3', 'Consultar financeiro'],
  ['p4', 'Ver relatórios'], ['p5', 'Criar e editar contratos'], ['p6', 'Registrar pagamentos'],
  ['p7', 'Gerar relatórios'], ['p8', 'Enviar documentos'], ['p9', 'Gerenciar membros'],
  ['p10', 'Configurações'], ['p11', 'Marketing'], ['p12', 'Backup manual'],
] as const

const MODULES = [
  { label: 'Dashboard', prefix: 'dashboard', actions: [['Visualizar', 'dashboard.read']] },
  { label: 'Clientes', prefix: 'clients', actions: [['Visualizar', 'clients.read'], ['Cadastrar', 'clients.create'], ['Editar', 'clients.update'], ['Excluir', 'clients.delete']] },
  { label: 'Advogados', prefix: 'lawyers', actions: [['Visualizar', 'lawyers.read'], ['Cadastrar', 'lawyers.create'], ['Editar', 'lawyers.update'], ['Excluir', 'lawyers.delete']] },
  { label: 'Processos', prefix: 'processes', actions: [['Visualizar', 'processes.read'], ['Cadastrar', 'processes.create'], ['Editar', 'processes.update'], ['Excluir', 'processes.delete']] },
  { label: 'Contratos', prefix: 'contracts', actions: [['Visualizar', 'contracts.read'], ['Cadastrar', 'contracts.create'], ['Editar', 'contracts.update'], ['Excluir', 'contracts.delete']] },
  { label: 'Contas a Receber', prefix: 'receivables', actions: [['Visualizar', 'receivables.read'], ['Cadastrar', 'receivables.create'], ['Editar', 'receivables.update']] },
  { label: 'Fluxo de Caixa', prefix: 'cashflow', actions: [['Visualizar', 'cashflow.read'], ['Cadastrar', 'cashflow.create'], ['Editar', 'cashflow.update'], ['Excluir', 'cashflow.delete']] },
  { label: 'Prazos', prefix: 'prazos', actions: [['Visualizar', 'prazos.read'], ['Cadastrar', 'prazos.create'], ['Editar', 'prazos.update']] },
  { label: 'Calendário', prefix: 'calendario', actions: [['Visualizar', 'calendario.read'], ['Cadastrar', 'calendario.create'], ['Editar', 'calendario.update']] },
  { label: 'Publicações', prefix: 'publicacoes', actions: [['Visualizar', 'publicacoes.read'], ['Cadastrar', 'publicacoes.create'], ['Editar', 'publicacoes.update']] },
  { label: 'Documentos', prefix: 'documents', actions: [['Visualizar', 'documents.read'], ['Enviar', 'documents.create'], ['Editar', 'documents.update'], ['Excluir', 'documents.delete']] },
  { label: 'Gestão de Leads', prefix: 'leads', actions: [['Visualizar', 'leads.read'], ['Cadastrar', 'leads.create'], ['Editar', 'leads.update']] },
  { label: 'Relatórios', prefix: 'reports', actions: [['Visualizar', 'reports.read'], ['Gerar', 'reports.create']] },
  { label: 'Usuários', prefix: 'users', actions: [['Visualizar', 'users.read'], ['Cadastrar', 'users.create'], ['Editar', 'users.update'], ['Excluir', 'users.delete']] },
  { label: 'Configurações', prefix: 'settings', actions: [['Visualizar', 'settings.read'], ['Alterar', 'settings.update']] },
  { label: 'Auditoria', prefix: 'audit', actions: [['Visualizar', 'audit.read']] },
] as const

const MENU_KEYS: Array<{ label: string; key: string }> = [
  { label: 'Dashboard', key: 'dashboard.read' },
  { label: 'Clientes', key: 'clients.read' },
  { label: 'Advogados', key: 'lawyers.read' },
  { label: 'Processos', key: 'processes.read' },
  { label: 'Contratos', key: 'contracts.read' },
  { label: 'Contas a Receber', key: 'receivables.read' },
  { label: 'Fluxo de Caixa', key: 'cashflow.read' },
  { label: 'Prazos', key: 'prazos.read' },
  { label: 'Calendário', key: 'calendario.read' },
  { label: 'Publicações', key: 'publicacoes.read' },
  { label: 'Documentos', key: 'documents.read' },
  { label: 'Gestão de Leads', key: 'leads.read' },
  { label: 'Relatórios', key: 'reports.read' },
  { label: 'Usuários', key: 'users.read' },
  { label: 'Configurações', key: 'settings.read' },
  { label: 'Auditoria', key: 'audit.read' },
]

const PERSONAS: Array<{ label: string; profile: string; keys: string[] }> = [
  {
    label: 'Estagiário José', profile: 'Estagiário',
    keys: ['dashboard.read', 'clients.read', 'clients.create', 'clients.update', 'contracts.read', 'contracts.create', 'contracts.update', 'processes.read', 'prazos.read', 'calendario.read', 'documents.read'],
  },
  {
    label: 'Secretária Maria', profile: 'Secretária',
    keys: ['dashboard.read', 'clients.read', 'clients.update', 'prazos.read', 'prazos.update', 'calendario.read', 'calendario.update', 'indicators.read', 'documents.read'],
  },
  {
    label: 'Advogado José', profile: 'Advogado',
    keys: ['dashboard.read', 'clients.read', 'clients.create', 'clients.update', 'lawyers.read', 'lawyers.create', 'lawyers.update', 'processes.read', 'processes.create', 'processes.update', 'contracts.read', 'contracts.create', 'contracts.update', 'receivables.read', 'cashflow.read', 'prazos.read', 'prazos.create', 'prazos.update', 'calendario.read', 'calendario.create', 'calendario.update', 'publicacoes.read', 'documents.read', 'documents.create', 'documents.update', 'indicators.read', 'reports.read'],
  },
  {
    label: 'Anderson · tudo', profile: 'Administrador',
    keys: (MODULES.flatMap(m => m.actions.map(a => a[1])) as string[]).concat(['indicators.read', 'members.manage', 'backup.create', 'doc_generation.create']),
  },
]

const FLAG_MAP: Record<string, string> = {
  'dashboard.read': 'canAccessDashboard',
  'clients.read': 'canAccessClients',
  'lawyers.read': 'canAccessLawyers',
  'processes.read': 'canAccessProcesses',
  'prazos.read': 'canAccessPrazos',
  'calendario.read': 'canAccessCalendario',
  'publicacoes.read': 'canAccessPublicacoes',
  'contracts.read': 'canAccessContracts',
  'receivables.read': 'canAccessReceivables',
  'cashflow.read': 'canAccessCashFlow',
  'products.read': 'canAccessProducts',
  'indicators.read': 'canAccessIndicators',
  'reports.read': 'canAccessReports',
  'users.read': 'canAccessUsers',
  'settings.read': 'canAccessSettings',
  'audit.read': 'canAccessAudit',
  'documents.read': 'canAccessDocuments',
  'doc_templates.read': 'canAccessDocTemplates',
  'doc_generation.create': 'canAccessDocGeneration',
  'leads.read': 'canAccessLeads',
}

const roleKeyFor = (profile: string) => {
  const n = profile.toLowerCase()
  if (n.includes('administrador')) return 'admin'
  if (n.includes('advogado')) return 'lawyer'
  if (n.includes('estagi')) return 'assistant'
  return 'viewer'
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

const unified = (action: string, payload: Record<string, unknown> = {}) =>
  postJson('/api/organization/unified', { action, ...payload })

const membersApi = (action: string, payload: Record<string, unknown> = {}) =>
  postJson('/api/organization/members', { action, ...payload })

const authAction = (action: string, payload: Record<string, unknown> = {}) =>
  postJson('/api/auth/session', { action, ...payload })

export default function OrganizacaoPage() {
  const { user } = useAuth()
  const [tab, setTab] = useState<Tab>('pessoas')
  const [people, setPeople] = useState<Person[]>([])
  const [companies, setCompanies] = useState<Company[]>([])
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [permissions, setPermissions] = useState<Permission[]>([])
  const [search, setSearch] = useState('')
  const [envFilter, setEnvFilter] = useState<'all' | 'prod' | 'demo' | 'none'>('all')
  const [loading, setLoading] = useState(true)
  // Perfis: mostra o ambiente ativo por padrão; o toggle revela o outro.
  const [activeEnv, setActiveEnv] = useState<'production' | 'test'>('production')
  const [showAllEnvs, setShowAllEnvs] = useState(false)

  const [selectedCompany, setSelectedCompany] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [editingMember, setEditingMember] = useState<Member | null>(null)
  // Empresa de origem do vínculo em edição. Fixa ao abrir; não depende do
  // estado `selectedCompany`, que pode mudar enquanto o assistente está aberto.
  const [editingCompanyId, setEditingCompanyId] = useState('')

  // Cache por empresa: trocar de aba/empresa nao refaz a RPC de membros.
  const membersCache = useRef(new Map<string, Member[]>())

  const [legacyTargets, setLegacyTargets] = useState<Array<{ user_id: number; name: string; email: string; permissions: string[] }>>([])
  const [legacyUserId, setLegacyUserId] = useState<number | null>(null)
  const [legacyKeys, setLegacyKeys] = useState<string[]>([])
  const [legacyInitial, setLegacyInitial] = useState<string[]>([])
  const [legacyCrudKeys, setLegacyCrudKeys] = useState<string[]>([])
  const [legacyBusy, setLegacyBusy] = useState(false)
  const [aliases, setAliases] = useState<Array<{ legacy_slug: string; new_slug: string }>>([])

  const [wizard, setWizard] = useState(false)
  const [picker, setPicker] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  const [step, setStep] = useState(1)
  const [form, setForm] = useState({
    personId: null as number | null,
    name: '', email: '', password: '',
    prodEnv: true, demoEnv: true,
    companyId: '', companyMode: 'existing' as 'existing' | 'new',
    newCompanyName: '', newCompanyDemo: false,
    profileId: null as number | null, profileMode: 'existing' as 'existing' | 'new',
    newProfileName: '', newProfileDescription: '',
    expiration_date: '', neverExpires: true,
  })
  const [allow, setAllow] = useState<string[]>([])
  const [deny, setDeny] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  // Cadastro/edição standalone de escritório (sem criar pessoa).
  const [officeOpen, setOfficeOpen] = useState(false)
  const [officeEditingId, setOfficeEditingId] = useState('')
  const [officeName, setOfficeName] = useState('')
  const [officeDemo, setOfficeDemo] = useState(false)
  const [officeDocumento, setOfficeDocumento] = useState('')
  const [officeCidade, setOfficeCidade] = useState('')
  const [officeUf, setOfficeUf] = useState('')
  const [officeSaving, setOfficeSaving] = useState(false)

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm(prev => ({ ...prev, [key]: value }))

  const load = useCallback(async (options?: { silent?: boolean }) => {
    if (!isSupabaseConfigured) { setLoading(false); return }
    if (!options?.silent) setLoading(true)
    try {
      const [peopleRes, companiesRes, profilesRes, permissionsRes, aliasesRes, linksRes] = await Promise.all([
        supabase.from('users').select('id, name, email, "canAccessProdEnv", "canAccessTestEnv", expiration_date').order('name'),
        unified('companies'),
        unified('profiles'),
        supabase.from('permissions').select('slug, description').order('slug'),
        supabase.from('permission_aliases').select('legacy_slug, new_slug').order('legacy_slug'),
        // Uma chamada devolve pessoa -> empresas. Se a RPC ainda nao existe
        // (SQL nao aplicado), cai no fallback abaixo sem quebrar a tela.
        unified('people_companies').catch(() => null),
      ])
      if (peopleRes.error) throw peopleRes.error
      setAliases((aliasesRes.data || []) as typeof aliases)
      const basePeople = (peopleRes.data || []) as Person[]
      const list = (companiesRes.organizations || []) as Company[]

      // Agrupa os vinculos por pessoa. Fallback: UMA chamada por empresa
      // (antes era uma por pessoa x empresa, em serie).
      const byUser = new Map<number, Array<{ id: string; name: string; is_demo: boolean }>>()
      if (linksRes && Array.isArray(linksRes.links)) {
        for (const row of linksRes.links as Array<{ user_id: number; companies?: Person['companies'] }>) {
          byUser.set(Number(row.user_id), row.companies || [])
        }
      } else if (list.length) {
        const accessByCompany = await Promise.all(
          list.map(c => unified('access', { organization_id: c.id }).catch(() => null))
        )
        list.forEach((c, index) => {
          const rows = (accessByCompany[index]?.members || []) as Member[]
          for (const m of rows) {
            const current = byUser.get(m.user_id) || []
            current.push({ id: c.id, name: c.name, is_demo: Boolean(c.is_demo) })
            byUser.set(m.user_id, current)
          }
        })
      }

      const withCompanies = basePeople.map(p => ({ ...p, companies: byUser.get(p.id) || [] }))
      setPeople(withCompanies)
      setCompanies(list)
      setProfiles(profilesRes.profiles || [])
      setPermissions((permissionsRes.data || []) as Permission[])
      setSelectedCompany(prev => {
        if (prev && list.some(c => c.id === prev)) return prev
        return list[0]?.id || ''
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao carregar dados.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [user?.id, load])

  // Lê o ambiente do <html data-env> só no cliente (evita divergência de hidratação).
  useEffect(() => { setActiveEnv(getAppEnv()) }, [])

  const loadMembers = useCallback(async (organizationId: string, options?: { force?: boolean }) => {
    if (!organizationId) { setMembers([]); return }
    if (!options?.force) {
      const cached = membersCache.current.get(organizationId)
      if (cached) { setMembers(cached); return }
    }
    try {
      const res = await unified('access', { organization_id: organizationId })
      const rows = (res.members || []) as Member[]
      membersCache.current.set(organizationId, rows)
      setMembers(rows)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao carregar membros.')
    }
  }, [])

  useEffect(() => { if (tab === 'empresas') void loadMembers(selectedCompany) }, [tab, selectedCompany, loadMembers])

  const effectiveKeys = useMemo(() => {
    const base = new Set<string>()
    if (form.profileId) {
      const p = profiles.find(x => x.id === form.profileId)
      p?.keys.forEach(k => base.add(k))
    }
    deny.forEach(k => base.delete(k))
    allow.forEach(k => base.add(k))
    return Array.from(base)
  }, [form.profileId, profiles, allow, deny])

  // Aba Perfis: por padrão só o ambiente ativo; o toggle inclui o outro.
  const visibleProfiles = useMemo(
    () => (showAllEnvs ? profiles : profiles.filter(p => p.environment === activeEnv)),
    [profiles, showAllEnvs, activeEnv]
  )

  // Seletor do assistente: mesma regra, mas nunca esconde o perfil atual
  // (ex.: editar um vínculo de homologação estando na produção).
  const profileOptions = useMemo(() => {
    const base = showAllEnvs ? profiles : profiles.filter(p => p.environment === activeEnv)
    const current = form.profileId ? profiles.find(p => p.id === form.profileId) : undefined
    return current && !base.some(p => p.id === current.id) ? [...base, current] : base
  }, [profiles, showAllEnvs, activeEnv, form.profileId])

  const selectedProfile = useMemo(
    () => profiles.find(p => p.id === form.profileId),
    [profiles, form.profileId]
  )

  const openWizard = async (target?: Person | Member) => {
    setEditingMember(null)
    setStep(1)
    setAllow([])
    setDeny([])
    let found: Member | undefined
    // Empresa do vínculo: para um Member é a empresa aberta; para uma Person,
    // é a empresa onde ela foi encontrada (setSelectedCompany é assíncrono,
    // então não pode ser lido depois dentro do mesmo fluxo).
    let foundCompanyId = selectedCompany || companies[0]?.id || ''

    if (target && 'user_id' in target) {
      found = target
    } else if (target) {
      const person = target as Person
      for (const company of companies) {
        try {
          const res = await unified('access', { organization_id: company.id })
          const hit = (res.members || []).find((m: Member) => m.user_id === person.id)
          if (hit) { found = hit; foundCompanyId = company.id; break }
        } catch { /* empresa sem acesso: tenta a proxima */ }
      }
    }

    // Flags reais da pessoa. Ao abrir pela aba Empresas o alvo é um Member,
    // que não carrega as flags; sem esta busca o formulário cairia no default
    // `true` e tentaria "conceder" produção/homologação sem ninguém pedir.
    const personInfo = found
      ? people.find(p => p.id === found?.user_id)
      : (target && 'id' in target ? (target as Person) : undefined)

    setEditingMember(found || null)
    setEditingCompanyId(found ? foundCompanyId : '')
    setForm({
      personId: found?.user_id || (target && 'id' in target ? (target as Person).id : null),
      name: found?.name || (target && 'name' in target ? (target as Person).name : '') || '',
      email: found?.email || (target && 'email' in target ? (target as Person).email : '') || '',
      password: '',
      prodEnv: personInfo?.canAccessProdEnv ?? true,
      demoEnv: personInfo?.canAccessTestEnv ?? true,
      companyId: foundCompanyId,
      companyMode: 'existing',
      newCompanyName: '', newCompanyDemo: false,
      // Em edição, o perfil atual vem do próprio vínculo (role_id), não do
      // primeiro perfil da lista — que poderia promover a pessoa sem querer.
      profileId: found
        ? (found.role_id ?? null)
        : (profiles.find(p => p.environment === activeEnv)?.id ?? profiles[0]?.id ?? null),
      profileMode: 'existing',
      newProfileName: '', newProfileDescription: '',
      // Data de expiracao de acesso (restaurada): vazio/null = nunca expira.
      expiration_date: personInfo?.expiration_date ? String(personInfo.expiration_date).slice(0, 10) : '',
      neverExpires: !personInfo?.expiration_date,
    })
    if (found) {
      setDeny(found.overrides.filter(o => !o.allow).map(o => o.key))
      setAllow(found.overrides.filter(o => o.allow).map(o => o.key))
      if (foundCompanyId && foundCompanyId !== selectedCompany) setSelectedCompany(foundCompanyId)
    }
    setWizard(true)
  }

  const openOfficeForm = (company?: Company) => {
    setOfficeEditingId(company?.id || '')
    setOfficeName(company?.name || '')
    setOfficeDemo(Boolean(company?.is_demo))
    setOfficeDocumento((company as any)?.documento || '')
    setOfficeCidade((company as any)?.cidade || '')
    setOfficeUf((company as any)?.uf || '')
    setOfficeOpen(true)
  }

  const saveOffice = async () => {
    const name = officeName.trim()
    if (!name) {
      toast.error('Informe o nome do escritório.')
      return
    }
    setOfficeSaving(true)
    try {
      const res = await unified('save_company', {
        id: officeEditingId || undefined,
        name,
        is_demo: officeDemo,
        documento: officeDocumento.trim() || undefined,
        cidade: officeCidade.trim() || undefined,
        uf: officeUf.trim() || undefined,
      })
      const savedId = String(res.id || officeEditingId)
      toast.success(officeEditingId ? 'Escritório atualizado.' : 'Escritório criado.')
      setOfficeOpen(false)
      await load({ silent: true })
      if (savedId) {
        setSelectedCompany(savedId)
        setTab('empresas')
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar o escritório.')
    } finally {
      setOfficeSaving(false)
    }
  }

  const crudFromLegacy = useCallback((keys: string[]) => {
    const out = new Set<string>()
    keys.forEach(k => aliases.filter(a => a.legacy_slug === k).forEach(a => out.add(a.new_slug)))
    return out
  }, [aliases])

  const loadLegacyTargets = useCallback(async () => {
    setLegacyBusy(true)
    try {
      const res = await postJson('/api/organization/demo-permissions', { action: 'targets' })
      const targets = (res.targets || []) as typeof legacyTargets
      setLegacyTargets(targets)
      if (legacyUserId == null && targets.length) {
        setLegacyUserId(targets[0].user_id)
        setLegacyKeys(targets[0].permissions || [])
        setLegacyInitial(targets[0].permissions || [])
        setLegacyCrudKeys(Array.from(crudFromLegacy(targets[0].permissions || [])))
      } else if (legacyUserId != null) {
        const t = targets.find(x => x.user_id === legacyUserId)
        setLegacyKeys(t?.permissions || [])
        setLegacyInitial(t?.permissions || [])
        setLegacyCrudKeys(Array.from(crudFromLegacy(t?.permissions || [])))
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao carregar o acesso legado.')
    } finally {
      setLegacyBusy(false)
    }
  }, [legacyUserId, crudFromLegacy])

  useEffect(() => { if (tab === 'acesso') void loadLegacyTargets() }, [tab, loadLegacyTargets])

  const legacyFromCrud = (keys: string[]) => {
    const active = new Set(keys)
    return LEGACY_KEYS.filter(([key]) => {
      const mapped = aliases.filter(a => a.legacy_slug === key).map(a => a.new_slug)
      return mapped.length > 0 && mapped.every(k => active.has(k))
    }).map(([key]) => key)
  }

  const toggleLegacyKey = (key: string) => {
    const next = legacyKeys.includes(key)
      ? legacyKeys.filter(k => k !== key)
      : [...legacyKeys, key]
    setLegacyKeys(next)
    setLegacyCrudKeys(Array.from(crudFromLegacy(next)))
  }

  const syncFromCrud = (keys: string[]) => setLegacyKeys(legacyFromCrud(keys))

  const saveLegacy = async () => {
    if (legacyUserId == null) return
    setLegacyBusy(true)
    try {
      // 1) Fonte de verdade: grava as equivalencias CRUD na empresa de homologacao.
      //    Usa replace_access (semantica de SUBSTITUICAO): desmarcar uma chave
      //    agora realmente remove o acesso, inclusive o que vinha do perfil.
      //    Funciona para cliente que so existe na demo.
      const demo = companies.find(c => c.is_demo) || companies[0]
      if (!demo) throw new Error('Escritório de homologação não encontrado.')
      const allow = Array.from(new Set(legacyCrudKeys))
      try {
        await unified('replace_access', {
          user_id: legacyUserId,
          organization_id: demo.id,
          allow,
        })
      } catch (err) {
        const msg = err instanceof Error ? err.message : ''
        // RPC ausente (SQL da Fase 3 ainda nao aplicado ou rollback): usa a
        // gravacao aditiva antiga. Nesse modo desmarcar uma chave do perfil
        // nao a remove — por isso o aviso abaixo.
        if (!/app_unified_replace_access|PGRST202|does not exist|could not find the function/i.test(msg)) {
          throw err
        }
        await unified('set_access', {
          user_id: legacyUserId,
          organization_id: demo.id,
          allow,
          deny: [],
        })
        toast.message('Modo compatível: a remoção de chaves herdadas do perfil exige o SQL da Fase 3.')
      }

      // 2) Compatibilidade: grava as 12 chaves legadas quando a RPC aceitar.
      //    Se negar (ex.: usuario sem vinculo de producao), nao aborta: o
      //    acesso efetivo ja esta gravado no passo 1.
      let legado = 'ignorado (sem vínculo de produção)'
      try {
        const res = await postJson('/api/organization/demo-permissions', {
          action: 'set', user_id: legacyUserId, keys: legacyKeys,
        })
        legado = `+${(res.added || []).length} / −${(res.removed || []).length}`
      } catch {
        /* regra antiga nao se aplica a este usuario */
      }

      toast.success(`Acesso salvo: ${allow.length} ações CRUD · 12 chaves ${legado}.`)
      // O efetivo mudou: descarta o cache de membros para a proxima leitura.
      membersCache.current.clear()
      await loadLegacyTargets()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar.')
    } finally {
      setLegacyBusy(false)
    }
  }

  const openMemberPicker = () => {
    setPickerSearch('')
    setPicker(true)
  }

  const chooseExistingPerson = async (person: Person) => {
    if (!selectedCompany) { toast.error('Selecione um escritório primeiro.'); return }
    try {
      const res = await unified('link_member', {
        user_id: person.id,
        organization_id: selectedCompany,
      })
      toast.success(`${person.name} vinculado(a) ao escritório. Ajuste perfil e permissões em "Gerenciar".`)
      setPicker(false)
      membersCache.current.delete(selectedCompany)
      await loadMembers(selectedCompany, { force: true })
      await load({ silent: true })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível vincular.')
    }
  }

  const createNewPerson = () => {
    setPicker(false)
    void openWizard()
  }

  const removeMember = async (member: Member) => {
    if (!window.confirm(`Revogar o vínculo de ${member.name} com este escritório? A pessoa continua cadastrada no sistema.`)) return
    try {
      await membersApi('remove', { user_id: member.user_id })
      toast.success('Vínculo revogado.')
      membersCache.current.delete(selectedCompany)
      await loadMembers(selectedCompany, { force: true })
      await load({ silent: true })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível revogar.')
    }
  }

  const toggleKey = (key: string, kind: 'allow' | 'deny') => {
    if (kind === 'allow') {
      setDeny(prev => prev.filter(k => k !== key))
      setAllow(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key])
    } else {
      setAllow(prev => prev.filter(k => k !== key))
      setDeny(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key])
    }
  }

  const applyPersona = (persona: typeof PERSONAS[number]) => {
    const p = profiles.find(x => x.name.toLowerCase() === persona.profile.toLowerCase())
    if (p) set('profileId', p.id)
    setAllow([])
    setDeny([])
    const base = new Set(effectiveKeys)
    PERSONAS.find(x => x.label === persona.label)?.keys.forEach(k => base.add(k))
    const profile = profiles.find(x => x.id === form.profileId)
    profile?.keys.forEach(k => base.delete(k))
    setAllow(Array.from(base))
  }

  const saveAll = async () => {
    setSaving(true)
    try {
      if (!form.name.trim() || !form.email.trim()) throw new Error('Nome e e-mail são obrigatórios.')
      if (!form.personId && !form.password) throw new Error('Senha é obrigatória para novo usuário.')

      const environment = getAppEnv()
      const flags: Record<string, boolean> = {}
      Object.values(FLAG_MAP).forEach(flag => { flags[flag] = false })
      effectiveKeys.forEach(k => { const flag = FLAG_MAP[k]; if (flag) flags[flag] = true })
      // Em edição a empresa é a de origem do vínculo, fixada ao abrir o
      // assistente — não o `selectedCompany` ao vivo.
      const targetCompanyId = editingMember ? (editingCompanyId || form.companyId) : form.companyId
      const chosenCompany = companies.find(c => c.id === targetCompanyId)
      const restricted = Boolean(chosenCompany?.is_demo) || form.newCompanyDemo
      flags.canAccessProdEnv = restricted ? false : form.prodEnv
      flags.canAccessTestEnv = form.demoEnv || restricted

      if (!flags.canAccessProdEnv && !flags.canAccessTestEnv) {
        throw new Error('Selecione ao menos um ambiente de acesso para a pessoa.')
      }

      const personRes = await authAction('admin_save_user', {
        payload: {
          id: form.personId || undefined,
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password || undefined,
          environment,
          ...flags,
          is_superadmin: false,
          // Restaurado: nunca expira = null; data = bloqueia login apos a data.
          expiration_date: form.neverExpires ? null : (form.expiration_date || null),
        },
      })
      const userId = Number(personRes.user?.id)
      if (!Number.isFinite(userId)) throw new Error('Não foi possível identificar o usuário salvo.')

      let organizationId = targetCompanyId
      if (!editingMember && form.companyMode === 'new') {
        if (!form.newCompanyName.trim()) throw new Error('Informe o nome do novo escritório.')
        const created = await unified('save_company', {
          name: form.newCompanyName.trim(),
          is_demo: form.newCompanyDemo,
        })
        organizationId = String(created.id)
        await load({ silent: true })
      }
      if (!organizationId) throw new Error('Selecione um escritório.')

      let profileId = form.profileId
      let profileName = profiles.find(p => p.id === form.profileId)?.name || 'Viewer'
      if (form.profileMode === 'new') {
        if (!form.newProfileName.trim()) throw new Error('Informe o nome do novo perfil.')
        const created = await unified('save_profile', {
          name: form.newProfileName.trim(),
          description: form.newProfileDescription.trim(),
          environment,
          keys: effectiveKeys,
        })
        profileId = Number(created.id) || null
        profileName = form.newProfileName.trim()
        await load({ silent: true })
      }

      // Só cria vínculo quando a pessoa ainda não é membro ativa desta empresa.
      if (!editingMember) {
        try {
          await membersApi('invite', {
            email: form.email.trim(),
            role: roleKeyFor(profileName),
          })
        } catch (err) {
          const msg = err instanceof Error ? err.message : ''
          if (!msg.includes('já é membro')) throw err
        }
      }

      // Aplica o perfil escolhido ao vínculo (role_id + role_key). Sem esta
      // chamada, "Editar → mudar perfil → Salvar" não persistia nada.
      if (profileId && (!editingMember || profileId !== editingMember.role_id)) {
        try {
          await unified('set_member_profile', {
            user_id: userId,
            organization_id: organizationId,
            role_id: profileId,
          })
        } catch (err) {
          const msg = err instanceof Error ? err.message : ''
          if (!/app_unified_set_member_profile|PGRST202|does not exist|could not find the function/i.test(msg)) {
            throw err
          }
          throw new Error('A alteração de perfil exige o SQL FORWARD-PERFIL-VINCULO-20261201.sql (ainda não aplicado).')
        }
      }

      // `set_access` é aditivo: só mexe nas chaves enviadas. Ao desmarcar um
      // override `allow` existente a chave sai de `allow`, mas continuaria
      // gravada no banco. Reenviamos essas chaves em `deny` para removê-las.
      // Quando o perfil concede a chave, não negamos: o acesso herdado segue
      // válido e o override antigo fica apenas redundante.
      const profileKeys = new Set(
        profiles.find(p => p.id === form.profileId)?.keys || []
      )
      const initialAllow = editingMember
        ? editingMember.overrides.filter(o => o.allow).map(o => o.key)
        : []
      const removedAllow = initialAllow.filter(
        k => !allow.includes(k) && !deny.includes(k) && !profileKeys.has(k)
      )
      const denyPayload = Array.from(new Set([...deny, ...removedAllow]))

      await unified('set_access', {
        user_id: userId,
        organization_id: organizationId,
        allow,
        deny: denyPayload,
      })

      toast.success('Pessoa, escritório, perfil e permissões salvos em uma única operação.')
      setWizard(false)
      membersCache.current.delete(organizationId)
      await load({ silent: true })
      await loadMembers(organizationId, { force: true })
      setSelectedCompany(organizationId)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar.')
    } finally {
      setSaving(false)
    }
  }

  const filteredPeople = people.filter(p => {
    if (!`${p.name} ${p.email}`.toLowerCase().includes(search.toLowerCase())) return false
    const prod = (p.companies || []).some(c => !c.is_demo)
    const demo = (p.companies || []).some(c => c.is_demo) || Boolean(p.canAccessTestEnv)
    if (envFilter === 'prod') return prod
    if (envFilter === 'demo') return demo && !prod
    if (envFilter === 'none') return !prod && !demo
    return true
  })

  return (
    <DashboardLayout>
      <div className="space-y-4 pb-24 lg:pb-6">
        <ModuleHeader
          title="Usuários & Escritórios"
          description="Cadastro de pessoas, escritórios, perfis e permissões CRUD em um único fluxo."
          icon={Users}
        />

        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 sm:p-4">
          <b>Um módulo só.</b> Crie a pessoa, escolha ou crie o escritório, escolha ou crie o perfil e ajuste
          as permissões <b>módulo × CRUD</b> — com prévia do menu antes de salvar.
          <span className="mt-1 block text-xs text-emerald-700">
            O cadastro legado continua em <a className="underline" href="/usuarios">/usuarios</a> durante a transição.
          </span>
        </div>

        <div className="flex flex-col gap-2 border-b border-slate-200 pb-2 lg:flex-row lg:items-center lg:gap-2">
          <div className="-mx-1 flex flex-wrap items-center gap-x-1 gap-y-1 px-1 lg:min-w-0 lg:flex-1 lg:flex-nowrap lg:overflow-x-auto lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden">
            {([
              ['pessoas', 'Pessoas', Users],
              ['empresas', 'Escritórios', Building2],
              ['perfis', 'Perfis', ShieldCheck],
              ['catalogo', 'Catálogo', KeyRound],
              ['acesso', 'Acesso (12 chaves)', ShieldCheck],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-2 text-[13px] font-semibold sm:px-3 sm:text-sm ${
                  tab === id ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500'
                }`}
              >
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
          <BtnAcao
            slug="members.manage"
            onClick={() => (tab === 'empresas' ? openOfficeForm() : openWizard())}
            className="flex w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 sm:w-auto sm:self-start lg:ml-auto lg:self-auto"
          >
            <Plus size={16} /> {tab === 'empresas' ? 'Novo escritório' : 'Novo usuário'}
          </BtnAcao>
        </div>

        {loading && <div className="text-sm text-slate-500">Carregando…</div>}

        {tab === 'pessoas' && !loading && (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-col gap-2 border-b border-slate-100 p-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Search size={16} className="shrink-0 text-slate-400" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Buscar pessoa…"
                  className="w-full min-w-0 text-sm outline-none"
                />
              </div>
              <select
                value={envFilter}
                onChange={e => setEnvFilter(e.target.value as typeof envFilter)}
                className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs sm:w-auto sm:ml-2"
              >
                <option value="all">Todos os ambientes</option>
                <option value="prod">Pode entrar em Produção</option>
                <option value="demo">Somente Homologação</option>
                <option value="none">Sem acesso a ambiente</option>
              </select>
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[680px] text-sm">
                <thead className="text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="p-3 text-left">Pessoa</th>
                    <th className="p-3 text-left">E-mail</th>
                    <th className="p-3 text-left">Ambiente</th>
                    <th className="p-3 text-left">Escritórios</th>
                    <th className="p-3 text-left">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPeople.map(p => {
                    const prod = (p.companies || []).some(c => !c.is_demo)
                    const demo = (p.companies || []).some(c => c.is_demo) || Boolean(p.canAccessTestEnv)
                    return (
                      <tr key={p.id} className="border-t border-slate-100">
                        <td className="p-3 font-semibold">{p.name}</td>
                        <td className="p-3 text-slate-600">{p.email}</td>
                        <td className="p-3">
                          {prod && <span className="mr-1 rounded-full bg-emerald-100 px-2 py-1 text-[11px] font-semibold text-emerald-800">● Produção</span>}
                          {demo && <span className="mr-1 rounded-full bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-800">● Homologação</span>}
                          {!prod && !demo && <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] text-slate-500">Sem acesso</span>}
                        </td>
                        <td className="p-3 text-xs text-slate-600">
                          {(p.companies || []).length === 0 && <span className="text-slate-400">Sem vínculo</span>}
                          {(p.companies || []).map(c => (
                            <span key={c.id} className={`mr-1 inline-block max-w-[14rem] rounded-full px-2 py-1 align-top text-[11px] ${c.is_demo ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
                              {c.name}
                            </span>
                          ))}
                        </td>
                        <td className="p-3">
                          <button onClick={() => void openWizard(p)} className="flex items-center gap-1 whitespace-nowrap font-semibold text-emerald-700">
                            <Pencil size={14} /> Gerenciar
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-slate-100 md:hidden">
              {filteredPeople.map(p => {
                const prod = (p.companies || []).some(c => !c.is_demo)
                const demo = (p.companies || []).some(c => c.is_demo) || Boolean(p.canAccessTestEnv)
                return (
                  <div key={p.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words font-semibold text-slate-900">{p.name}</p>
                        <p className="break-all text-xs text-slate-500">{p.email}</p>
                      </div>
                      <button onClick={() => void openWizard(p)} className="flex shrink-0 items-center gap-1 whitespace-nowrap text-sm font-semibold text-emerald-700">
                        <Pencil size={14} /> Gerenciar
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {prod && <span className="rounded-full bg-emerald-100 px-2 py-1 text-[11px] font-semibold text-emerald-800">● Produção</span>}
                      {demo && <span className="rounded-full bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-800">● Homologação</span>}
                      {!prod && !demo && <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] text-slate-500">Sem acesso</span>}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(p.companies || []).length === 0 && <span className="text-xs text-slate-400">Sem vínculo</span>}
                      {(p.companies || []).map(c => (
                        <span key={c.id} className={`max-w-full break-words rounded-full px-2 py-1 text-[11px] ${c.is_demo ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
                          {c.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )
              })}
              {filteredPeople.length === 0 && (
                <p className="p-6 text-center text-sm text-slate-500">Nenhuma pessoa encontrada.</p>
              )}
            </div>
          </div>
        )}

        {tab === 'empresas' && !loading && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {companies.map(c => (
                <button
                  key={c.id}
                  onClick={() => setSelectedCompany(c.id)}
                  className={`max-w-full break-words rounded-lg border px-3 py-2 text-left text-sm font-semibold sm:px-4 ${
                    selectedCompany === c.id ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white'
                  }`}
                >
                  {c.name}{' '}
                  <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${c.is_demo ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                    {c.is_demo ? 'Homologação' : 'Produção'}
                  </span>{' '}
                  <span className="text-xs text-slate-500">({c.members ?? 0})</span>
                </button>
              ))}
              <BtnAcao slug="members.manage" onClick={() => openOfficeForm()} className="max-w-full rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-500 sm:px-4">
                + Novo escritório
              </BtnAcao>
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
                <b className="min-w-0 break-words text-sm">Membros de {companies.find(c => c.id === selectedCompany)?.name || '—'}</b>
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                  <BtnAcao
                    slug="members.manage"
                    onClick={() => {
                      const company = companies.find(c => c.id === selectedCompany)
                      if (company) openOfficeForm(company)
                    }}
                    disabled={!selectedCompany}
                    className="flex w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50 sm:w-auto"
                  >
                    <Pencil size={15} /> Editar escritório
                  </BtnAcao>
                  <BtnAcao slug="members.manage" onClick={openMemberPicker} className="flex w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white sm:w-auto">
                    <Plus size={15} /> Adicionar membro
                  </BtnAcao>
                </div>
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="text-[11px] uppercase tracking-wide text-slate-500">
                    <tr><th className="p-3 text-left">Pessoa</th><th className="p-3 text-left">Perfil</th><th className="p-3 text-left">Permissões</th><th className="p-3 text-left">Ações</th></tr>
                  </thead>
                  <tbody>
                    {members.map(m => (
                      <tr key={m.user_id} className="border-t border-slate-100">
                        <td className="p-3"><b>{m.name}</b><span className="block text-xs text-slate-500">{m.email}</span></td>
                        <td className="p-3">{m.profile || m.role_key}</td>
                        <td className="p-3 whitespace-nowrap text-xs text-slate-600">{m.keys.length} chaves · {m.overrides.length} exceções</td>
                        <td className="p-3">
                          <div className="flex items-center gap-3">
                            {m.is_superadmin && !user?.is_superadmin ? (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Superadmin</span>
                            ) : (
                              <>
                                <BtnAcao slug="members.manage" onClick={() => void openWizard(m)} className="flex items-center gap-1 whitespace-nowrap font-semibold text-emerald-700">
                                  <Pencil size={14} /> Editar
                                </BtnAcao>
                                <BtnAcao slug="members.manage" onClick={() => void removeMember(m)} className="flex items-center gap-1 whitespace-nowrap font-semibold text-red-600">
                                  <X size={14} /> Revogar
                                </BtnAcao>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {members.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-slate-500">Nenhum membro neste escritório.</td></tr>}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-slate-100 md:hidden">
                {members.map(m => (
                  <div key={m.user_id} className="space-y-2 p-4">
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-slate-900">{m.name}</p>
                      <p className="break-all text-xs text-slate-500">{m.email}</p>
                    </div>
                    <p className="text-xs text-slate-600"><span className="font-semibold">Perfil:</span> {m.profile || m.role_key}</p>
                    <p className="text-xs text-slate-600">{m.keys.length} chaves · {m.overrides.length} exceções</p>
                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      {m.is_superadmin && !user?.is_superadmin ? (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Superadmin</span>
                      ) : (
                        <>
                          <BtnAcao slug="members.manage" onClick={() => void openWizard(m)} className="flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-emerald-700">
                            <Pencil size={14} /> Editar
                          </BtnAcao>
                          <BtnAcao slug="members.manage" onClick={() => void removeMember(m)} className="flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-red-600">
                            <X size={14} /> Revogar
                          </BtnAcao>
                        </>
                      )}
                    </div>
                  </div>
                ))}
                {members.length === 0 && (
                  <p className="p-6 text-center text-sm text-slate-500">Nenhum membro neste escritório.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'perfis' && !loading && (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">
                {showAllEnvs
                  ? 'Mostrando perfis de todos os ambientes'
                  : `Mostrando perfis de ${ENV_LABEL[activeEnv]}`}
                {' · '}{visibleProfiles.length} perfil(is)
              </p>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600">
                <input
                  type="checkbox"
                  checked={showAllEnvs}
                  onChange={e => setShowAllEnvs(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                {activeEnv === 'production' ? 'Mostrar homologação' : 'Mostrar produção'}
              </label>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {visibleProfiles.map(p => (
                <div key={p.id} className="rounded-xl border border-slate-200 bg-white p-4">
                  <b className="text-sm">{p.name}</b>
                  <p className="mt-1 text-xs text-slate-500">{p.description || '—'}</p>
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span>{p.keys.length} permissões</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${envBadgeClass(p.environment)}`}>
                      {ENV_LABEL[p.environment] ?? p.environment}
                    </span>
                  </p>
                  <BtnAcao
                    slug="members.manage"
                    onClick={() => { setTab('pessoas'); set('profileMode', 'new'); set('newProfileName', `${p.name} — cópia`); openWizard() }}
                    className="mt-3 text-xs font-semibold text-emerald-700"
                  >
                    Usar como molde →
                  </BtnAcao>
                </div>
              ))}
              {visibleProfiles.length === 0 && (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-500 md:col-span-3">
                  Nenhum perfil de {ENV_LABEL[activeEnv]} encontrado.
                </p>
              )}
            </div>
          </div>
        )}

        {tab === 'catalogo' && !loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="mb-3 text-xs text-slate-500">{permissions.length} permissões no catálogo (legadas + CRUD).</p>
            <div className="flex flex-wrap gap-2">
              {permissions.map(p => <span key={p.slug} className="rounded-full bg-slate-100 px-3 py-1 text-xs">{p.slug}</span>)}
            </div>
          </div>
        )}

        {tab === 'acesso' && !loading && (
          <div className="space-y-3">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              As 12 chaves valem <b>somente na homologação</b> e são o mecanismo anterior ao catálogo CRUD.
              Elas continuam aqui para você não perder o &ldquo;Definir acesso&rdquo; enquanto a Fase 3 não é concluída.
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-semibold text-slate-600">Pessoa</label>
                <select
                  className="w-full min-w-0 max-w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:w-auto"
                  value={legacyUserId ?? ''}
                  onChange={e => {
                    const id = Number(e.target.value)
                    setLegacyUserId(id)
                    const t = legacyTargets.find(x => x.user_id === id)
                    setLegacyKeys(t?.permissions || [])
                    setLegacyInitial(t?.permissions || [])
                    setLegacyCrudKeys(Array.from(crudFromLegacy(t?.permissions || [])))
                  }}
                >
                  {legacyTargets.map(t => <option key={t.user_id} value={t.user_id}>{t.name} · {t.email}</option>)}
                </select>
                {legacyBusy && <span className="text-xs text-slate-500">Carregando…</span>}
                <BtnAcao
                  slug="members.manage"
                  onClick={() => void saveLegacy()}
                  disabled={legacyBusy || legacyUserId == null}
                  className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:ml-auto sm:w-auto"
                >
                  Salvar acesso
                </BtnAcao>
              </div>
              <div className="mt-4 grid gap-2 md:grid-cols-3">
                {LEGACY_KEYS.map(([key, label]) => {
                  const on = legacyKeys.includes(key)
                  const added = on && !legacyInitial.includes(key)
                  const removed = !on && legacyInitial.includes(key)
                  return (
                    <button
                      key={key}
                      onClick={() => setLegacyKeys(prev => on ? prev.filter(k => k !== key) : [...prev, key])}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                        added ? 'border-blue-400 bg-blue-50' : removed ? 'border-red-400 bg-red-50' : on ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200'
                      }`}
                    >
                      <span><b>{label}</b><span className="block text-[10px] text-slate-500">{key}</span></span>
                      <span className={`inline-flex h-5 w-5 items-center justify-center rounded text-white ${on ? 'bg-emerald-600' : 'bg-slate-200'}`}>
                        {on ? <Check size={12} /> : '·'}
                      </span>
                    </button>
                  )
                })}
              </div>
              <p className="mt-3 text-[11px] text-slate-500">
                Azul = será concedida · Vermelho = será removida. As mudanças só valem após &ldquo;Salvar acesso&rdquo;.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <b className="text-sm">Equivalência CRUD</b>
                  <p className="text-[11px] text-slate-500">
                    Cada chave legada acende as ações correspondentes. Chaves sem origem (30) são exclusivas do CRUD.
                  </p>
                </div>
                <button
                  onClick={() => syncFromCrud(legacyCrudKeys)}
                  className="w-full shrink-0 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 sm:w-auto"
                >
                  ↔ Sincronizar legado ← CRUD
                </button>
              </div>
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                {Array.from(new Set(aliases.flatMap(a => [a.legacy_slug]))).map(legacy => {
                  const on = legacyKeys.includes(legacy)
                  const mapped = aliases.filter(a => a.legacy_slug === legacy).map(a => a.new_slug)
                  return (
                    <div key={legacy} className={`rounded-lg border p-2 text-xs ${on ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200'}`}>
                      <button onClick={() => toggleLegacyKey(legacy)} className="flex w-full items-center justify-between font-semibold">
                        <span>{LEGACY_KEYS.find(([k]) => k === legacy)?.[1]} <span className="text-slate-400">({legacy})</span></span>
                        <span className={`inline-flex h-5 w-5 items-center justify-center rounded text-white ${on ? 'bg-emerald-600' : 'bg-slate-200'}`}>
                          {on ? <Check size={12} /> : '·'}
                        </span>
                      </button>
                      <p className="mt-1 text-[10px] text-slate-500">{mapped.join(' · ')}</p>
                    </div>
                  )
                })}
              </div>
              <div className="mt-4 border-t border-slate-100 pt-3">
                <b className="text-xs">Ações CRUD sem origem legada</b>
                <div className="mt-2 flex flex-wrap gap-1">
                  {Array.from(new Set(aliases.map(a => a.new_slug)))
                    .filter(k => !aliases.some(a => a.new_slug === k && a.legacy_slug.startsWith('p')))
                    .map(k => (
                      <span key={k} className="rounded-full bg-violet-50 px-2 py-1 text-[10px] text-violet-700">novo · {k}</span>
                    ))}
                  {permissions
                    .filter(p => (p.slug.includes('.create') || p.slug.includes('.update') || p.slug.includes('.delete'))
                      && !aliases.some(a => a.new_slug === p.slug))
                    .map(p => (
                      <span key={p.slug} className="rounded-full bg-violet-50 px-2 py-1 text-[10px] text-violet-700">novo · {p.slug}</span>
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {picker && (
          <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-2 sm:p-6">
            <div className="my-auto w-full max-w-2xl overflow-hidden rounded-xl bg-white shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
                <div className="min-w-0">
                  <h2 className="break-words text-base font-semibold sm:text-lg">Adicionar membro</h2>
                  <p className="break-words text-xs text-slate-500">Escolha uma pessoa já cadastrada em
                    {' '}{companies.find(c => c.id === selectedCompany)?.name}.</p>
                </div>
                <button onClick={() => setPicker(false)} className="shrink-0 text-2xl leading-none text-slate-400">×</button>
              </div>
              <div className="border-b border-slate-100 p-3 sm:p-4">
                <div className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2">
                  <Search size={16} className="shrink-0 text-slate-400" />
                  <input
                    autoFocus
                    value={pickerSearch}
                    onChange={e => setPickerSearch(e.target.value)}
                    placeholder="Buscar por nome ou e-mail…"
                    className="w-full min-w-0 text-sm outline-none"
                  />
                </div>
              </div>
              <div className="max-h-[50vh] overflow-auto px-2 py-2 sm:px-4">
                {people
                  .filter(p => `${p.name} ${p.email}`.toLowerCase().includes(pickerSearch.toLowerCase()))
                  .filter(p => !members.some(m => m.user_id === p.id))
                  .map(p => (
                    <BtnAcao
                      slug="members.manage"
                      key={p.id}
                      onClick={() => void chooseExistingPerson(p)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-3 text-left hover:bg-emerald-50"
                    >
                      <span className="min-w-0">
                        <b className="block break-words text-sm">{p.name}</b>
                        <span className="block break-all text-xs text-slate-500">{p.email}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700">
                        Selecionar <ArrowRight size={14} />
                      </span>
                    </BtnAcao>
                  ))}
                {people.filter(p => `${p.name} ${p.email}`.toLowerCase().includes(pickerSearch.toLowerCase())).filter(p => !members.some(m => m.user_id === p.id)).length === 0 && (
                  <p className="px-3 py-6 text-center text-sm text-slate-500">
                    Nenhuma pessoa disponível com esse filtro.
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <span className="text-xs text-slate-500">Um clique vincula a pessoa ao escritório. Perfil e permissões podem ser ajustados depois em Gerenciar.</span>
                <BtnAcao slug="members.manage" onClick={createNewPerson} className="flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-dashed border-emerald-500 px-4 py-2 text-sm font-semibold text-emerald-700">
                  <Plus size={15} /> Cadastrar nova pessoa
                </BtnAcao>
              </div>
            </div>
          </div>
        )}

        {officeOpen && (
          <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-2 sm:p-6">
            <div className="my-auto w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
                <div className="min-w-0">
                  <h2 className="break-words text-base font-semibold sm:text-lg">
                    {officeEditingId ? 'Editar escritório' : 'Novo escritório'}
                  </h2>
                  <p className="break-words text-xs text-slate-500">
                    {officeEditingId
                      ? 'Altere o nome ou o ambiente deste escritório. Não cria usuário nem vínculo.'
                      : 'Cadastre o escritório sozinho. Depois você adiciona as pessoas em Membros.'}
                  </p>
                </div>
                <button onClick={() => setOfficeOpen(false)} className="shrink-0 text-2xl leading-none text-slate-400">×</button>
              </div>
              <div className="space-y-4 px-4 py-4 sm:px-6">
                <label className="block text-xs font-semibold text-slate-600">Nome do escritório
                  <input
                    autoFocus
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    value={officeName}
                    onChange={e => setOfficeName(e.target.value)}
                    placeholder="Ex.: Alcântara Advocacia"
                  />
                </label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block text-xs font-semibold text-slate-600 sm:col-span-1">CPF / CNPJ
                    <input
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      value={officeDocumento}
                      onChange={e => setOfficeDocumento(e.target.value)}
                      placeholder="CPF ou CNPJ"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600 sm:col-span-2">Cidade
                    <input
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      value={officeCidade}
                      onChange={e => setOfficeCidade(e.target.value)}
                      placeholder="Ex.: São Paulo"
                    />
                  </label>
                </div>
                <label className="block text-xs font-semibold text-slate-600">UF
                  <input
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:w-24"
                    value={officeUf}
                    onChange={e => setOfficeUf(e.target.value.toUpperCase().slice(0, 2))}
                    placeholder="SP"
                    maxLength={2}
                  />
                </label>
                <div className={`rounded-lg border p-3 text-xs ${officeDemo ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input type="checkbox" checked={officeDemo} onChange={e => setOfficeDemo(e.target.checked)} />
                    É homologação (demonstração)
                  </label>
                  <p className="mt-2">
                    {officeDemo
                      ? 'Escritório de homologação: os vínculos ficam restritos ao ambiente de teste.'
                      : 'Escritório de produção: pode receber vínculos de produção.'}
                  </p>
                  {officeEditingId && (
                    <p className="mt-2 font-semibold">
                      Alterar o ambiente de um escritório já existente afeta o selo de ambiente exibido para as pessoas vinculadas.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-end sm:px-6 sm:py-4">
                <button onClick={() => setOfficeOpen(false)} className="w-full rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 sm:w-auto">
                  Cancelar
                </button>
                <BtnAcao slug="members.manage" onClick={() => void saveOffice()} disabled={officeSaving} className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:w-auto">
                  {officeSaving ? 'Salvando…' : officeEditingId ? 'Salvar alterações' : 'Criar escritório'}
                </BtnAcao>
              </div>
            </div>
          </div>
        )}

        {wizard && (
          <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-2 sm:p-6">
            <div className="my-auto flex max-h-[calc(100dvh-1rem)] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-xl sm:max-h-[calc(100dvh-3rem)]">
              <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4">
                <h2 className="min-w-0 break-words text-base font-semibold sm:text-lg">{editingMember ? `Gerenciar ${editingMember.name}` : 'Novo usuário — assistente'}</h2>
                <button onClick={() => setWizard(false)} className="shrink-0 text-2xl leading-none text-slate-400">×</button>
              </div>
              <div className="flex shrink-0 overflow-x-auto border-b border-slate-200 bg-slate-50 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {['Pessoa', 'Escritório', 'Perfil', 'Permissões', 'Revisão'].map((label, i) => (
                  <div key={label} className={`shrink-0 whitespace-nowrap border-b-2 px-2 py-2.5 text-center text-[11px] font-semibold sm:flex-1 sm:px-3 sm:py-3 sm:text-xs ${
                    step === i + 1 ? 'border-emerald-600 text-emerald-700 bg-white' : step > i + 1 ? 'border-emerald-300 text-emerald-700' : 'border-transparent text-slate-400'
                  }`}>{i + 1} · {label}</div>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-auto px-4 py-4 sm:px-6 sm:py-5">
                {step === 1 && (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-600">Identidade da pessoa. Isso cria o login — ainda não dá acesso a nenhum escritório.</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <label className="text-xs font-semibold text-slate-600">Nome completo
                        <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={form.name} onChange={e => set('name', e.target.value)} />
                      </label>
                      <label className="text-xs font-semibold text-slate-600">E-mail (login)
                        <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={form.email} onChange={e => set('email', e.target.value)} />
                      </label>
                      <label className="text-xs font-semibold text-slate-600">Senha {form.personId ? '(em branco = manter)' : ''}
                        <input type="password" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={form.password} onChange={e => set('password', e.target.value)} />
                      </label>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <label className="text-xs font-semibold text-slate-600">Data de Expiração de Acesso</label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={form.neverExpires} onChange={e => set('neverExpires', e.target.checked)} />
                          <span className="text-xs font-medium text-slate-500">Nunca expira</span>
                        </label>
                      </div>
                      <input
                        type="date"
                        disabled={form.neverExpires}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:bg-slate-50 disabled:text-slate-400"
                        value={form.expiration_date || ''}
                        onChange={e => set('expiration_date', e.target.value)}
                      />
                      {!form.neverExpires && (
                        <p className="mt-1 text-xs text-slate-400">Após esta data, o usuário não conseguirá mais fazer login.</p>
                      )}
                    </div>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-600">Escolha um escritório existente ou crie um novo aqui mesmo.</p>
                    {editingMember ? (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs font-semibold text-slate-500">Escritório do vínculo</p>
                        <p className="break-words text-sm font-semibold">
                          {companies.find(c => c.id === (editingCompanyId || form.companyId))?.name || '—'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Para mover a pessoa de escritório, revogue o vínculo aqui e adicione-a no outro escritório.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-2">
                          <button onClick={() => set('companyMode', 'existing')} className={`flex-1 rounded-lg border px-3 py-2 text-sm sm:flex-none sm:px-4 ${form.companyMode === 'existing' ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}>Escritório existente</button>
                          <button onClick={() => set('companyMode', 'new')} className={`flex-1 rounded-lg border px-3 py-2 text-sm sm:flex-none sm:px-4 ${form.companyMode === 'new' ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}>+ Criar escritório</button>
                        </div>
                        {form.companyMode === 'existing' ? (
                          <select className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={form.companyId} onChange={e => set('companyId', e.target.value)}>
                            {companies.map(c => <option key={c.id} value={c.id}>{c.name}{c.is_demo ? ' (homologação)' : ''}</option>)}
                          </select>
                        ) : null}
                      </>
                    )}
                    {form.companyMode === 'existing' && (() => {
                      const chosen = companies.find(c => c.id === form.companyId)
                      const shouldRestrict = Boolean(chosen?.is_demo) || form.newCompanyDemo
                      return (
                        <div className={`mt-3 rounded-lg border p-3 text-xs ${shouldRestrict ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={shouldRestrict ? false : form.prodEnv}
                              disabled={shouldRestrict}
                              onChange={e => set('prodEnv', e.target.checked)}
                            />
                            Pode entrar em <b>Produção</b>
                          </label>
                          <label className="mt-2 flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked
                              disabled
                            />
                            Pode entrar em <b>Homologação</b>
                          </label>
                          {shouldRestrict && (
                            <p className="mt-2 font-semibold">
                              Escritório de homologação: o acesso à base de produção foi bloqueado automaticamente.
                            </p>
                          )}
                        </div>
                      )
                    })()}
                    {form.companyMode === 'new' && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs font-semibold text-slate-600">Nome do escritório
                          <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={form.newCompanyName} onChange={e => set('newCompanyName', e.target.value)} />
                        </label>
                        <label className="flex items-center gap-2 pb-2 text-sm sm:items-end">
                          <input type="checkbox" checked={form.newCompanyDemo} onChange={e => set('newCompanyDemo', e.target.checked)} />
                          É homologação (demonstração)
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-600">Perfil é um atalho para um conjunto de permissões. Escolha um existente ou crie um novo.</p>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => set('profileMode', 'existing')} className={`flex-1 rounded-lg border px-3 py-2 text-sm sm:flex-none sm:px-4 ${form.profileMode === 'existing' ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}>Perfil existente</button>
                      <button onClick={() => set('profileMode', 'new')} className={`flex-1 rounded-lg border px-3 py-2 text-sm sm:flex-none sm:px-4 ${form.profileMode === 'new' ? 'border-violet-500 bg-violet-50' : 'border-slate-200'}`}>+ Criar perfil</button>
                    </div>
                    {form.profileMode === 'existing' ? (
                      <select className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={form.profileId ?? ''} onChange={e => set('profileId', e.target.value ? Number(e.target.value) : null)}>
                        {form.profileId == null && <option value="">— selecione um perfil —</option>}
                        {profileOptions.map(p => <option key={p.id} value={p.id}>{p.name} · {ENV_LABEL[p.environment] ?? p.environment} ({p.keys.length} permissões)</option>)}
                      </select>
                    ) : (
                      <div className="grid gap-3 md:grid-cols-2">
                        <label className="text-xs font-semibold text-slate-600">Nome do perfil
                          <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={form.newProfileName} onChange={e => set('newProfileName', e.target.value)} placeholder="Ex.: Coordenador" />
                        </label>
                        <label className="text-xs font-semibold text-slate-600">Descrição
                          <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={form.newProfileDescription} onChange={e => set('newProfileDescription', e.target.value)} />
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {step === 4 && (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-600 flex items-center gap-2">
                      Matriz <b>módulo × CRUD</b>. Clique para alternar:
                      <span
                        className="text-slate-400 cursor-help"
                        title="Verde = permitido (vem do perfil)· Azul = exceção concedida (clique)· Vermelho = exceção negada (botão direito)· Cinza = sem permissão. O vermelho bloqueia mesmo se o perfil permitir."
                      >
                        <HelpCircle size={14} />
                      </span>
                    </p>
                    <div className="-mx-1 overflow-x-auto px-1">
                      <table className="w-full min-w-[430px] text-xs">
                        <thead className="text-[10px] uppercase text-slate-500">
                          <tr><th className="p-2 text-left">Módulo</th>{['Visualizar', 'Cadastrar', 'Editar', 'Excluir'].map(a => <th key={a} className="p-2">{a}</th>)}</tr>
                        </thead>
                        <tbody>
                          {MODULES.map(m => (
                            <tr key={m.prefix} className="border-t border-slate-100">
                              <td className="whitespace-nowrap p-2 font-semibold">{m.label}</td>
                              {[0, 1, 2, 3].map(i => {
                                const entry = m.actions[i]
                                if (!entry) return <td key={i} className="p-2 text-center text-slate-300">—</td>
                                const key = entry[1]
                                const positive = effectiveKeys.includes(key)
                                const granted = allow.includes(key)
                                const denied = deny.includes(key)
                                return (
                                  <td key={i} className="p-2 text-center">
                                    <button
                                      onClick={() => toggleKey(key, 'allow')}
                                      onContextMenu={e => { e.preventDefault(); toggleKey(key, 'deny') }}
                                      title="Clique: conceder/remover · botão direito: negar"
                                      className={`inline-flex h-6 w-6 items-center justify-center rounded text-white ${
                                        denied ? 'bg-red-600' : granted ? 'bg-blue-600' : positive ? 'bg-emerald-600' : 'bg-slate-200 text-slate-400'
                                      }`}
                                    >{denied ? <X size={13} /> : (granted || positive) ? <Check size={13} /> : '·'}</button>
                                  </td>
                                )
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[11px] text-slate-500">Botão direito nega explicitamente (bloqueia mesmo se o perfil permitir).</p>
                  </div>
                )}

                {step === 5 && (
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                      <h3 className="text-sm font-semibold text-emerald-900">✓ Resumo</h3>
                      <div className="mt-2 space-y-1 text-xs text-emerald-900">
                        <p><b>Pessoa:</b> {form.name} · {form.email}</p>
                        <p><b>Escritório:</b> {form.companyMode === 'new' ? form.newCompanyName : companies.find(c => c.id === form.companyId)?.name}</p>
                        <p><b>Perfil:</b> {form.profileMode === 'new'
                          ? form.newProfileName
                          : selectedProfile
                            ? `${selectedProfile.name} · ${ENV_LABEL[selectedProfile.environment] ?? selectedProfile.environment}`
                            : '—'}</p>
                        <p><b>Permissões:</b> {effectiveKeys.length} chaves · {allow.length} exceções concedidas · {deny.length} negadas</p>
                      </div>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-600">👁 Prévia do menu</p>
                      <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                        {MENU_KEYS.filter(m => effectiveKeys.includes(m.key)).map(m => (
                          <div key={m.key} className="mb-1 rounded bg-white px-3 py-1.5 text-xs shadow-sm">{m.label}</div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex shrink-0 flex-col gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
                <span className="text-xs text-slate-500">{editingMember ? 'Editando vínculo' : 'Novo usuário'} · Etapa {step} de 5</span>
                <div className="flex w-full gap-2 sm:w-auto">
                  <button onClick={() => setStep(s => Math.max(1, s - 1))} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm sm:flex-none sm:px-4">
                    <ArrowLeft size={15} /> Voltar
                  </button>
                  {step < 5 ? (
                    <button onClick={() => setStep(s => Math.min(5, s + 1))} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white sm:flex-none sm:px-4">
                      Continuar <ArrowRight size={15} />
                    </button>
                  ) : (
                    <BtnAcao slug="members.manage" onClick={() => void saveAll()} disabled={saving} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:flex-none sm:px-4">
                      <Eye size={15} /> {saving ? 'Salvando…' : 'Salvar tudo ✓'}
                    </BtnAcao>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
