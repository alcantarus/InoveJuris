'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import DashboardLayout from '../dashboard-layout'
import {
  Activity, AlertTriangle, ArrowLeft, ArrowRight, Briefcase, Building2, Check, ChevronDown, HelpCircle, KeyRound, MailPlus, Pencil,
  Plus, RotateCcw, Search, Settings2, Shield, ShieldCheck, UserPlus, Users, X, type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { getAppEnv } from '@/lib/env'
import { BtnAcao } from '@/components/BtnAcao'
import { isOrganizationAdmin } from '@/lib/org-admins'
import { resumirAcesso, ROTULO_NIVEL } from '@/lib/acesso-resumo'
import { AreasAtuacaoOrgTab } from '@/components/organizacao/AreasAtuacaoOrgTab'
import { AcessoPorAreaCard } from '@/components/organizacao/AcessoPorAreaCard'
import { ConvitesTab } from './ConvitesTab'
import { AcessosPanel } from '@/components/organizacao/AcessosPanel'
import { emailDuplicado, MINOR_SLUG } from '@/lib/organizacao/acessos-logic'
import { BTN_ICON, BTN_ICON_DANGER, BTN_OUTLINE, BTN_PRIMARY, BTN_PRIMARY_FOOTER, BTN_SECONDARY, BTN_TILE_INFO } from '@/lib/button-styles'

type Company = { id: string; name: string; is_demo: boolean; members?: number; documento?: string | null; cidade?: string | null; uf?: string | null; slug?: string | null }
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
  expiration_date?: string | null
  max_concurrent_sessions?: number | null
  is_shared_account?: boolean | null
  mfa_required?: boolean | null
  mfa_enabled?: boolean | null
  is_superadmin?: boolean | null
  companies?: Array<{
    id: string
    name: string
    is_demo: boolean
    profile?: string | null
    areas_granted?: number
    areas_enabled?: number
    access_mode?: string
    is_admin?: boolean
    is_superadmin?: boolean
  }>
}
type OverviewOrganization = {
  id: string
  name: string
  is_demo: boolean
  members: number
  admins: number
  areas_enabled: number
}
type OverviewPerson = { id: number; companies: NonNullable<Person['companies']> }
type Overview = {
  organizations: OverviewOrganization[]
  people: OverviewPerson[]
  profiles: string[]
}
type Permission = { slug: string; description: string }

type Tab = 'pessoas' | 'convites' | 'empresas' | 'perfis' | 'central' | 'catalogo' | 'acesso' | 'areas' | 'acessos'

// Abas secundarias: continuam existindo, mas saem do caminho principal.
// Avançado recolhido: tradução em linguagem de gente primeiro; o detalhe
// técnico (slugs, CRUD) fica dentro de cada tela, não no nome da aba.
const AVANCADAS = [
  ['perfis', 'Perfis prontos', ShieldCheck],
  ['central', 'Quem pode o quê', Shield],
  ['catalogo', 'Lista de acessos', KeyRound],
  ['acesso', 'Acesso antigo', ShieldCheck],
  ['areas', 'Áreas de atuação', Briefcase],
] as const

const ENV_LABEL: Record<string, string> = { production: 'Produção', test: 'Homologação' }
const envBadgeClass = (env: string) =>
  env === 'test'
    ? 'border-amber-200 bg-amber-50 text-amber-700'
    : 'border-emerald-200 bg-emerald-50 text-emerald-700'

const ESTADO_TONE: Record<string, string> = {
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  warn: 'border-amber-200 bg-amber-50 text-amber-700',
  bad: 'border-red-200 bg-red-50 text-red-700',
  muted: 'border-slate-200 bg-slate-50 text-slate-500',
}

function estadoAcesso(expiration?: string | null): { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' } {
  if (!expiration) return { label: 'Ativa · sem validade', tone: 'ok' }
  const hoje = new Date()
  hoje.setHours(0, 0, 0, 0)
  const data = new Date(expiration)
  if (Number.isNaN(data.getTime())) return { label: 'Sem data', tone: 'muted' }
  data.setHours(0, 0, 0, 0)
  const dias = Math.round((data.getTime() - hoje.getTime()) / 86400000)
  if (dias < 0) return { label: 'Expirada', tone: 'bad' }
  if (dias === 0) return { label: 'Expira hoje', tone: 'warn' }
  if (dias <= 30) return { label: `Expira em ${dias} dia${dias === 1 ? '' : 's'}`, tone: 'warn' }
  return { label: 'Ativa', tone: 'ok' }
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return '?'
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase()
  return `${partes[0][0]}${partes[partes.length - 1][0]}`.toUpperCase()
}

function forcaSenha(senha: string): { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted'; pct: number } {
  if (!senha) return { label: '', tone: 'muted', pct: 0 }
  const pontos = [
    senha.length >= 12,
    /[a-z]/.test(senha),
    /[A-Z]/.test(senha),
    /\d/.test(senha),
    /[^A-Za-z0-9]/.test(senha),
  ].filter(Boolean).length
  if (pontos <= 2) return { label: 'Fraca', tone: 'bad', pct: 33 }
  if (pontos <= 3) return { label: 'Média', tone: 'warn', pct: 66 }
  return { label: 'Forte', tone: 'ok', pct: 100 }
}

function gerarSenhaForte(): string {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  const numeros = '23456789'
  const simbolos = '!@#$%&*?'
  const todos = `${letras}${numeros}${simbolos}`
  const sorteia = (max: number) => {
    const buffer = new Uint32Array(1)
    crypto.getRandomValues(buffer)
    return buffer[0] % max
  }
  const base = [
    letras[sorteia(letras.length)],
    letras[sorteia(letras.length)].toUpperCase(),
    numeros[sorteia(numeros.length)],
    simbolos[sorteia(simbolos.length)],
  ]
  for (let i = 0; i < 12; i += 1) base.push(todos[sorteia(todos.length)])
  for (let i = base.length - 1; i > 0; i -= 1) {
    const j = sorteia(i + 1)
    const tmp = base[i]
    base[i] = base[j]
    base[j] = tmp
  }
  return base.join('')
}

// Padrão visual SYNAPSE das telas cadastrais: labels pequenas em caixa alta,
// inputs com foco azul suave, seções agrupadas em card e rodapé fixo de ações.
const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_INPUT =
  'min-h-[44px] w-full min-w-0 rounded-xl md:min-h-0 border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const SYNAPSE_SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
function FormSection({
  title,
  icon: Icon,
  children,
}: {
  title: string
  icon: LucideIcon
  children: React.ReactNode
}) {
  return (
    <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
      <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
        <span className={SYNAPSE_SECTION_ICON}>
          <Icon size={16} />
        </span>
        <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">{title}</h4>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

function SynapseModalHeader({ title, description, onClose }: { title: string; description?: string; onClose: () => void }) {
  return (
    <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#e3e8f2] bg-[#f9fbfe] px-4 py-4 sm:px-6">
      <div className="min-w-0">
        <h2 className="flex min-w-0 items-center gap-2.5 text-lg font-extrabold leading-tight tracking-tight text-slate-900 sm:text-xl">
          <span className="h-5 w-1 shrink-0 rounded-full bg-gradient-to-b from-blue-600 to-cyan-500" />
          <span className="break-words">{title}</span>
        </h2>
        {description && <p className="mt-1 break-words text-xs text-slate-500">{description}</p>}
      </div>
      <button
        onClick={onClose}
        className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}
        aria-label="Fechar"
      >
        <X size={18} />
      </button>
    </div>
  )
}

const LEGACY_KEYS = [
  ['p1', 'Ver dashboard'], ['p2', 'Consultar contratos'], ['p3', 'Consultar financeiro'],
  ['p4', 'Ver relatórios'], ['p5', 'Criar e editar contratos'], ['p6', 'Registrar pagamentos'],
  ['p7', 'Gerar relatórios'], ['p8', 'Enviar documentos'], ['p9', 'Gerenciar membros'],
  ['p10', 'Configurações'], ['p11', 'Marketing'], ['p12', 'Backup manual'],
] as const

const MODULES = [
  { label: 'Dashboard', prefix: 'dashboard', actions: [['Visualizar', 'dashboard.read']] },
  { label: 'Tarefas', prefix: 'tasks', actions: [['Visualizar', 'tasks.read'], ['Cadastrar', 'tasks.create'], ['Editar', 'tasks.update'], ['Excluir', 'tasks.delete']] },
  { label: 'Clientes', prefix: 'clients', actions: [['Visualizar', 'clients.read'], ['Cadastrar', 'clients.create'], ['Editar', 'clients.update'], ['Excluir', 'clients.delete']] },
  { label: 'Advogados', prefix: 'lawyers', actions: [['Visualizar', 'lawyers.read'], ['Cadastrar', 'lawyers.create'], ['Editar', 'lawyers.update'], ['Excluir', 'lawyers.delete']] },
  { label: 'Processos', prefix: 'processes', actions: [['Visualizar', 'processes.read'], ['Cadastrar', 'processes.create'], ['Editar', 'processes.update'], ['Excluir', 'processes.delete']] },
  { label: 'Contratos', prefix: 'contracts', actions: [['Visualizar', 'contracts.read'], ['Cadastrar', 'contracts.create'], ['Editar', 'contracts.update'], ['Excluir', 'contracts.delete']] },
  { label: 'Contas a Receber', prefix: 'receivables', actions: [['Visualizar', 'receivables.read'], ['Cadastrar', 'receivables.create'], ['Editar', 'receivables.update']] },
  { label: 'Fluxo de Caixa', prefix: 'cashflow', actions: [['Visualizar', 'cashflow.read'], ['Cadastrar', 'cashflow.create'], ['Editar', 'cashflow.update'], ['Excluir', 'cashflow.delete']] },
  { label: 'Produtos', prefix: 'products', actions: [['Visualizar', 'products.read'], ['Cadastrar', 'products.create'], ['Editar', 'products.update'], ['Excluir', 'products.delete']] },
  { label: 'Doenças', prefix: 'diseases', actions: [['Visualizar', 'diseases.read'], ['Cadastrar', 'diseases.create'], ['Editar', 'diseases.update'], ['Excluir', 'diseases.delete']] },
  { label: 'Indicadores', prefix: 'indicators', actions: [['Visualizar', 'indicators.read'], ['Cadastrar', 'indicators.create'], ['Editar', 'indicators.update'], ['Excluir', 'indicators.delete']] },
  { label: 'Prazos', prefix: 'prazos', actions: [['Visualizar', 'prazos.read'], ['Cadastrar', 'prazos.create'], ['Editar', 'prazos.update'], ['Excluir', 'prazos.delete']] },
  { label: 'Calendário', prefix: 'calendario', actions: [['Visualizar', 'calendario.read'], ['Cadastrar', 'calendario.create'], ['Editar', 'calendario.update']] },
  { label: 'Publicações', prefix: 'publicacoes', actions: [['Visualizar', 'publicacoes.read'], ['Cadastrar', 'publicacoes.create'], ['Editar', 'publicacoes.update']] },
  { label: 'Documentos', prefix: 'documents', actions: [['Visualizar', 'documents.read'], ['Enviar', 'documents.create'], ['Editar', 'documents.update'], ['Excluir', 'documents.delete']] },
  { label: 'Modelos de Documentos', prefix: 'doc_templates', actions: [['Visualizar', 'doc_templates.read'], ['Cadastrar', 'doc_templates.create'], ['Editar', 'doc_templates.update'], ['Excluir', 'doc_templates.delete']] },
  { label: 'Geração de Documentos', prefix: 'doc_generation', actions: [['Gerar', 'doc_generation.create']] },
  { label: 'Gestão de Leads', prefix: 'leads', actions: [['Visualizar', 'leads.read'], ['Cadastrar', 'leads.create'], ['Editar', 'leads.update']] },
  { label: 'Relatórios', prefix: 'reports', actions: [['Visualizar', 'reports.read'], ['Gerar', 'reports.create']] },
  { label: 'Usuários', prefix: 'users', actions: [['Visualizar', 'users.read'], ['Cadastrar', 'users.create'], ['Editar', 'users.update'], ['Excluir', 'users.delete']] },
  { label: 'Configurações', prefix: 'settings', actions: [['Visualizar', 'settings.read'], ['Alterar', 'settings.update']] },
  { label: 'Auditoria', prefix: 'audit', actions: [['Visualizar', 'audit.read'], ['Excluir', 'audit.delete']] },
] as const

// Versao enxuta de MODULES para o resumo em linguagem simples.
const MODULOS_RESUMO = MODULES.map(m => ({ prefixo: m.prefix, rotulo: m.label }))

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

type SimpleLevel = 'none' | 'read' | 'operate' | 'manage'
const SIMPLE_PACKAGES: Array<{ id: string; label: string; description: string; prefixes: string[]; extraKeys?: string[] }> = [
  { id: 'atendimento', label: 'Atendimento e Casos', description: 'Clientes, leads, contratos, processos e advogados.', prefixes: ['clients', 'leads', 'contracts', 'processes', 'lawyers'] },
  { id: 'agenda', label: 'Agenda e Prazos', description: 'Prazos, calendário e publicações.', prefixes: ['prazos', 'calendario', 'publicacoes'] },
  { id: 'documentos', label: 'Documentos', description: 'Documentos, modelos e geração.', prefixes: ['documents', 'doc_templates', 'doc_generation'] },
  { id: 'financeiro', label: 'Financeiro', description: 'Contas a receber e fluxo de caixa.', prefixes: ['receivables', 'cashflow'] },
  { id: 'relatorios', label: 'Relatórios e Indicadores', description: 'Relatórios e indicadores.', prefixes: ['reports', 'indicators'], extraKeys: [] },
  { id: 'admin', label: 'Administração', description: 'Usuários, configurações, auditoria, membros e backup.', prefixes: ['users', 'settings', 'audit'], extraKeys: ['members.manage', 'backup.create'] },
]

type CovState = 'ok' | 'warn' | 'bad' | 'na'
type CovCell = { ui: CovState; api: CovState; rls: CovState; test: CovState }
const COVERAGE: Record<string, { owner: string; note: string; actions: Partial<Record<'read'|'create'|'update'|'delete', CovCell>> }> = {
  clients:      { owner: 'Onda 1', note: 'Completo em prod (Lote 3 + Fase D).', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, create:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, update:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'ok'} } },
  contracts:    { owner: 'Onda 1', note: 'Completo em prod (Lote 3 + Fase D).', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, create:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, update:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'ok'} } },
  processes:    { owner: 'Onda 1', note: 'Completo em prod (Lote 3 + Fase D).', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, create:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, update:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'ok'} } },
  receivables:  { owner: 'Onda 2', note: 'Fluxo financeiro coberto; validação formal pendente.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  cashflow:     { owner: 'Onda 2', note: 'Coberto em test; validar casos finais.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  products:     { owner: 'Lote 3/4A', note: 'RLS prod aplicada (Onda 4A 23/23).', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  diseases:     { owner: 'Lote 3/4A', note: 'RLS prod aplicada (Onda 4A 23/23).', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  indicators:   { owner: 'Lote 3/4A', note: 'RLS prod aplicada (Onda 4A). API escrita via Supabase direto; RLS garante enforcement.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  prazos:       { owner: '3A', note: 'RLS prod aplicada (Onda 3A 7/7, inclui delete).', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  calendario:   { owner: '3A', note: 'Aplicado em test.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  publicacoes:  { owner: '3A', note: 'Aplicado em test.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  documents:    { owner: 'Onda 5', note: 'Publicado; validar manual em Homologação.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'warn',rls:'ok',test:'warn'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  doc_templates:{ owner: 'Onda 5', note: 'Modelos alinhados a doc_templates.*.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  doc_generation:{ owner: 'Onda 5', note: 'Geração protegida por doc_generation.create.', actions: { create:{ui:'ok',api:'ok',rls:'na',test:'warn'} } },
  leads:        { owner: '4A', note: 'Aplicado em test (VERIFY OK).', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  users:        { owner: '4B', note: 'Aplicado em test; teste negativo validado.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, create:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, update:{ui:'ok',api:'ok',rls:'ok',test:'ok'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'ok'} } },
  settings:     { owner: '4B', note: 'Aplicado em test.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  audit:        { owner: '4B', note: 'RLS prod aplicada (Onda 4B 10/10, inclui delete). Limpeza via service_role com audit.delete.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  tasks:        { owner: '6A', note: 'RLS prod aplicada (Onda 6A 16/16, tasks/kanban_boards/kanban_columns). Guards UI adicionados nos componentes principais.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  reports:      { owner: '4A/5', note: 'Cobertura parcial; validar formalmente.', actions: { read:{ui:'ok',api:'warn',rls:'warn',test:'warn'}, create:{ui:'ok',api:'warn',rls:'warn',test:'warn'} } },
  lawyers:      { owner: '6A', note: 'RLS prod aplicada (Onda 6A 16/16). UI com BtnAcao; API direta via Supabase, RLS garante enforcement.', actions: { read:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, create:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, update:{ui:'ok',api:'ok',rls:'ok',test:'warn'}, delete:{ui:'ok',api:'ok',rls:'ok',test:'warn'} } },
  dashboard:    { owner: 'base', note: 'Leitura; sem CRUD completo.', actions: { read:{ui:'ok',api:'na',rls:'na',test:'warn'} } },
}

type CrudAction = 'read' | 'create' | 'update' | 'delete'
const ACTION_LABEL: Record<CrudAction, string> = { read: 'Ler', create: 'Criar', update: 'Editar', delete: 'Excluir' }
const ACTION_LEVEL: Record<CrudAction, { label: string; className: string }> = {
  read: { label: 'Impacto alto', className: 'bg-red-500/10 text-red-200 border-red-400/20' },
  create: { label: 'Impacto médio', className: 'bg-amber-500/10 text-amber-200 border-amber-400/20' },
  update: { label: 'Impacto médio', className: 'bg-amber-500/10 text-amber-200 border-amber-400/20' },
  delete: { label: 'Impacto alto', className: 'bg-red-500/10 text-red-200 border-red-400/20' },
}

// Texto do simulador: o que cada CRUD revela/esconde na prática, por módulo.
const MODULE_IMPACT: Record<string, { entity: string; readSurface: string; note?: string }> = {
  dashboard:       { entity: 'o dashboard', readSurface: 'o dashboard e seus indicadores' },
  clients:         { entity: 'clientes', readSurface: 'a lista, a ficha e o histórico de clientes' },
  lawyers:         { entity: 'advogados', readSurface: 'a lista e o cadastro de advogados' },
  processes:       { entity: 'processos', readSurface: 'a lista e o detalhe dos processos' },
  contracts:       { entity: 'contratos', readSurface: 'a lista e o detalhe dos contratos' },
  receivables:     { entity: 'contas a receber', readSurface: 'a lista de contas a receber' },
  cashflow:        { entity: 'lançamentos de caixa', readSurface: 'o fluxo de caixa e seus lançamentos' },
  prazos:          { entity: 'prazos', readSurface: 'a lista e o calendário de prazos' },
  calendario:      { entity: 'eventos da agenda', readSurface: 'a agenda e seus eventos' },
  publicacoes:     { entity: 'publicações', readSurface: 'a lista de publicações' },
  documents:       { entity: 'documentos', readSurface: 'o menu Documentos, a lista de arquivos e os downloads', note: 'A leitura é pré-requisito para enviar, editar e excluir documentos.' },
  doc_templates:   { entity: 'modelos de documentos', readSurface: 'a lista de modelos e o editor de modelos', note: 'Modelos também são lidos por documents.read; a geração usa doc_generation.create.' },
  doc_generation:  { entity: 'documentos gerados', readSurface: 'a geração de documentos a partir de modelos', note: 'A geração também depende de documents.read e doc_templates.read.' },
  leads:           { entity: 'leads', readSurface: 'a lista e o funil de leads' },
  reports:         { entity: 'relatórios', readSurface: 'a lista e a visualização de relatórios' },
  users:           { entity: 'usuários', readSurface: 'a lista e a ficha de usuários', note: 'Alterações em usuários afetam login, vínculos e permissões.' },
  settings:        { entity: 'configurações', readSurface: 'as configurações do escritório', note: 'Configurações controlam comportamento do escritório e integrações.' },
  audit:           { entity: 'auditoria', readSurface: 'os logs de auditoria', note: 'A leitura usa audit.read; a limpeza usa audit.delete (service_role).' },
  tasks:           { entity: 'tarefas', readSurface: 'o kanban e as tarefas do dashboard', note: 'As chaves tasks.* foram criadas no Lote 3; a RLS de tasks ainda é a legada (allow-all).' },
}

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
  'audit.delete': 'canAccessAudit',
  'tasks.read': 'canAccessDashboard',
  'tasks.create': 'canAccessDashboard',
  'tasks.update': 'canAccessDashboard',
  'tasks.delete': 'canAccessDashboard',
  'documents.read': 'canAccessDocuments',
    'products.delete': 'canAccessProducts',
  'diseases.read': 'canAccessProducts',
  'diseases.create': 'canAccessProducts',
  'diseases.update': 'canAccessProducts',
  'diseases.delete': 'canAccessProducts',
  'indicators.create': 'canAccessIndicators',
  'indicators.update': 'canAccessIndicators',
  'indicators.delete': 'canAccessIndicators',
  'doc_templates.create': 'canAccessDocTemplates',
  'doc_templates.update': 'canAccessDocTemplates',
  'doc_templates.delete': 'canAccessDocTemplates',
  'prazos.delete': 'canAccessPrazos',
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
  const { user, activeOrganizationId, switchOrganization } = useAuth()
  // Criar/editar escritórios é restrito às contas de `lib/org-admins.ts`
  // (as mesmas que a rota e a função PostgreSQL autorizam). A ocultação é
  // apenas de interface; rota e banco continuam validando de forma efetiva.
  const canManageOrganizations = isOrganizationAdmin(user)
  const [tab, setTab] = useState<Tab>('pessoas')
  const [mostrarAvancado, setMostrarAvancado] = useState(false)
  const [membroAcesso, setMembroAcesso] = useState<number | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteHighlight, setInviteHighlight] = useState<string | null>(null)
  // Confirmações em modal Synapse (nunca window.confirm), nomeando pessoa,
  // organização e ambiente da ação.
  const [confirmacao, setConfirmacao] = useState<{
    titulo: string
    mensagem: string
    confirmarLabel: string
    perigo?: boolean
    executar: () => Promise<void>
  } | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [people, setPeople] = useState<Person[]>([])
  const [overview, setOverview] = useState<Overview | null>(null)
  const [mfaBusy, setMfaBusy] = useState<number | null>(null)
  const [companies, setCompanies] = useState<Company[]>([])
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [permissions, setPermissions] = useState<Permission[]>([])
  const [search, setSearch] = useState('')
  const [envFilter, setEnvFilter] = useState<'all' | 'prod' | 'demo' | 'none'>('all')
  const [orgFilter, setOrgFilter] = useState<string>('all')
  const [perfilFilter, setPerfilFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'ativos' | 'expirando' | 'expirados' | 'administradores'>('all')
  const [loading, setLoading] = useState(true)
  // Perfis: mostra o ambiente ativo por padrão; o toggle revela o outro.
  const [activeEnv, setActiveEnv] = useState<'production' | 'test'>('production')
  const [showAllEnvs, setShowAllEnvs] = useState(false)

  const [selectedCompany, setSelectedCompany] = useState('')
  // Organização em foco do painel de áreas (sem trocar a sessão).
  const [areasOrgFoco, setAreasOrgFoco] = useState<string | null>(null)
  const [orgDrawerOpen, setOrgDrawerOpen] = useState(false)
  const [orgTab, setOrgTab] = useState<'pessoas' | 'areas' | 'como'>('pessoas')
  const [orgSearch, setOrgSearch] = useState('')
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
  const [ficha360, setFicha360] = useState<Person | null>(null)
  const [orgNova, setOrgNova] = useState('')
  // Convite em lote: organizações extras marcadas no passo "Onde" e o perfil
  // de cada uma (a permissão fina é herdada da organização principal).
  const [loteOrgs, setLoteOrgs] = useState<string[]>([])
  const [lotePerfis, setLotePerfis] = useState<Record<string, number | null>>({})
  const [picker, setPicker] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  const [step, setStep] = useState(1)
  // Quatro passos: quem é → organização → perfil pronto → conferir e convidar.
  const grupoAtual = Math.min(4, Math.max(1, step))
  // irParaGrupo é definido mais abaixo, junto da validação por passo.
  const [form, setForm] = useState({
    personId: null as number | null,
    name: '', email: '', password: '',
    companyId: '', companyMode: 'existing' as 'existing' | 'new',
    newCompanyName: '', newCompanyDemo: false,
    profileId: null as number | null, profileMode: 'existing' as 'existing' | 'new',
    newProfileName: '', newProfileDescription: '',
    expiration_date: '', neverExpires: true,
    maxSessions: 1, sharedAccount: false,
  })
  const [allow, setAllow] = useState<string[]>([])
  const [deny, setDeny] = useState<string[]>([])
  const allowRef = useRef<string[]>([])
  const denyRef = useRef<string[]>([])
  allowRef.current = allow
  denyRef.current = deny
  const [permMode, setPermMode] = useState<'simple' | 'advanced'>('simple')
  const [saving, setSaving] = useState(false)
  // Acesso por area no assistente (apenas para a organizacao da sessao, que e
  // a unica em que a API de acesso por area pode gravar).
  const [areasSessao, setAreasSessao] = useState<Array<{ id: number; name: string; is_enabled: boolean }>>([])
  const [areasSessaoLoading, setAreasSessaoLoading] = useState(false)
  const [areasModo, setAreasModo] = useState<'all_enabled' | 'selected'>('selected')
  const [areasSelecionadas, setAreasSelecionadas] = useState<Set<number>>(new Set())
  const [centralResource, setCentralResource] = useState<string>('documents')
  const [impactPrefix, setImpactPrefix] = useState<string>('documents')
  const [impactAction, setImpactAction] = useState<'read'|'create'|'update'|'delete'>('delete')
  const [impactProfileId, setImpactProfileId] = useState<number | null>(null)
  const [impactMemberId, setImpactMemberId] = useState<number | null>(null)

  // Cadastro/edição standalone de escritório (sem criar pessoa).
  const [officeOpen, setOfficeOpen] = useState(false)
  const [officeEditingId, setOfficeEditingId] = useState('')
  const [officeName, setOfficeName] = useState('')
  const [officeDemo, setOfficeDemo] = useState(false)
  const [officeDocumento, setOfficeDocumento] = useState('')
  const [officeCidade, setOfficeCidade] = useState('')
  const [officeUf, setOfficeUf] = useState('')
  const [officeSaving, setOfficeSaving] = useState(false)

  // Passo 10 - onboarding de nova organizacao
  const [onboardingOpen, setOnboardingOpen] = useState(false)
  const [onboardingStep, setOnboardingStep] = useState(1)
  const [onboardingSaving, setOnboardingSaving] = useState(false)
  const [onboardingResult, setOnboardingResult] = useState<{ companyId?: string; adminLinked?: boolean; message?: string } | null>(null)
  const [onboardingForm, setOnboardingForm] = useState({
    name: '',
    isDemo: false,
    documento: '',
    cidade: '',
    uf: '',
    adminUserId: null as number | null,
  })

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm(prev => ({ ...prev, [key]: value }))

  const load = useCallback(async (options?: { silent?: boolean }) => {
    if (!isSupabaseConfigured) { setLoading(false); return }
    if (!options?.silent) setLoading(true)
    try {
      const [peopleRes, companiesRes, profilesRes, permissionsRes, aliasesRes, linksRes, overviewRes] = await Promise.all([
        supabase.from('users').select('id, name, email, expiration_date, mfa_required, mfa_enabled, max_concurrent_sessions, is_shared_account').order('name'),
        unified('companies'),
        unified('profiles'),
        supabase.from('permissions').select('slug, description').order('slug'),
        supabase.from('permission_aliases').select('legacy_slug, new_slug').order('legacy_slug'),
        // Uma chamada devolve pessoa -> empresas. Se a RPC ainda nao existe
        // (SQL nao aplicado), cai no fallback abaixo sem quebrar a tela.
        unified('people_companies').catch(() => null),
        // Resumo agregado (perfil, areas e administradores) sem alterar RPCs.
        fetch('/api/organization/overview', { credentials: 'same-origin' })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null),
      ])
      if (peopleRes.error) throw peopleRes.error
      setAliases((aliasesRes.data || []) as typeof aliases)
      const basePeople = (peopleRes.data || []) as Person[]
      const list = (companiesRes.organizations || []) as Company[]
      const overviewData = overviewRes?.success ? (overviewRes as Overview) : null
      setOverview(overviewData)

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

      const withCompanies = basePeople.map(p => {
        const enriched = overviewData?.people.find(row => Number(row.id) === Number(p.id))?.companies
        return { ...p, companies: enriched?.length ? enriched : (byUser.get(p.id) || []) }
      })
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

  // MFA de outros usuários: exigir/liberar e resetar (aparelho perdido).
  const mfaAction = useCallback(
    async (person: Person, action: 'admin_set_required' | 'admin_reset') => {
      if (mfaBusy !== null) return
      setMfaBusy(person.id)
      try {
        const body =
          action === 'admin_set_required'
            ? { action, user_id: person.id, required: !person.mfa_required }
            : { action, user_id: person.id }
        const response = await fetch('/api/auth/mfa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(data?.error || 'Falha na operação de MFA.')
        toast.success(
          action === 'admin_set_required'
            ? person.mfa_required
              ? `O login de ${person.name} não vai mais pedir o código do celular.`
              : `O login de ${person.name} vai pedir o código do celular.`
            : `Código do celular desligado para ${person.name} cadastrar outro.`
        )
        await load()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Falha na operação de MFA.')
      } finally {
        setMfaBusy(null)
      }
    },
    [load, mfaBusy]
  )

  // Lê o ambiente do <html data-env> só no cliente (evita divergência de hidratação).
  useEffect(() => { setActiveEnv(getAppEnv()) }, [])

  // Link de convite (simulado): /organizacao?convite=<id> abre a aba Convites
  // já destacando o registro salvo neste navegador.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const inviteId = new URLSearchParams(window.location.search).get('convite')
    if (!inviteId) return
    setTab('convites')
    setInviteHighlight(inviteId)
  }, [])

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

  useEffect(() => { if (tab === 'empresas' || tab === 'central' || tab === 'acessos' || tab === 'perfis') void loadMembers(selectedCompany) }, [tab, selectedCompany, loadMembers])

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

  const baseKeys = useMemo(() => new Set(selectedProfile?.keys || []), [selectedProfile])

  const consistencyWarnings = useMemo(() => {
    const warnings: Array<{ id: string; text: string; fixLabel?: string; fix?: () => void }> = []
    const has = (k: string) => effectiveKeys.includes(k)
    if (has('documents.create') && !has('documents.read')) {
      warnings.push({
        id: 'doc-create-no-read',
        text: 'Documentos: "Enviar" está permitido, mas "Visualizar" está sem acesso. O usuário pode não conseguir listar/abrir o fluxo completo.',
        fixLabel: 'Permitir Visualizar',
        fix: () => cycleKey('documents.read', 'allow'),
      })
    }
    if ((has('documents.read') || has('documents.create')) && !has('doc_templates.read') && !has('doc_generation.create')) {
      warnings.push({
        id: 'doc-no-template-gen',
        text: 'Documentos: sem "Modelos de Documentos (Visualizar)" e sem "Geração de Documentos (Gerar)". O usuário pode acessar o módulo, mas não a gestão de modelos nem a geração.',
        fixLabel: 'Liberar Modelos + Geração',
        fix: () => { cycleKey('doc_templates.read', 'allow'); cycleKey('doc_generation.create', 'allow') },
      })
    }
    if (has('clients.delete') && !has('clients.read')) {
      warnings.push({ id: 'clients-del-no-read', text: 'Clientes: "Excluir" sem "Visualizar" é uma combinação incomum.', fixLabel: 'Permitir Visualizar', fix: () => cycleKey('clients.read', 'allow') })
    }
    if ((has('cashflow.create') || has('cashflow.update') || has('cashflow.delete')) && !has('cashflow.read')) {
      warnings.push({ id: 'cashflow-write-no-read', text: 'Fluxo de Caixa: há permissão de escrita sem Visualizar.', fixLabel: 'Permitir Visualizar', fix: () => cycleKey('cashflow.read', 'allow') })
    }
    return warnings
  }, [effectiveKeys])

  const humanSummary = useMemo(() => {
    const has = (k: string) => effectiveKeys.includes(k)
    const canOperate = (p: string) => has(`${p}.read`) || has(`${p}.create`) || has(`${p}.update`) || has(`${p}.delete`)
    const groups: Array<{ tone: 'ok' | 'warn' | 'no'; title: string; text: string }> = []
    if (canOperate('clients') || canOperate('contracts') || canOperate('processes')) {
      const parts: string[] = []
      if (has('clients.read')) parts.push('visualizar clientes')
      if (has('clients.create') || has('clients.update')) parts.push('cadastrar/editar clientes')
      if (has('processes.read')) parts.push('acompanhar processos')
      if (has('contracts.read')) parts.push('consultar contratos')
      groups.push({ tone: 'ok', title: 'Pode operar', text: parts.join(', ') || 'Acesso operacional básico.' })
    }
    if (has('documents.read') || has('documents.create') || has('doc_templates.read') || has('doc_generation.create')) {
      const parts: string[] = []
      if (has('documents.read')) parts.push('visualizar documentos')
      if (has('documents.create')) parts.push('enviar')
      if (has('doc_templates.read')) parts.push('gerir modelos')
      if (has('doc_generation.create')) parts.push('gerar documentos')
      if (!has('documents.delete')) parts.push('sem excluir')
      groups.push({ tone: parts.includes('sem excluir') || !has('doc_templates.read') ? 'warn' : 'ok', title: 'Documentos', text: parts.join(', ') + '.' })
    }
    const no: string[] = []
    if (!canOperate('cashflow') && !canOperate('receivables')) no.push('financeiro')
    if (!has('users.read')) no.push('usuários')
    if (!has('settings.update')) no.push('configurações sensíveis')
    if (no.length) groups.push({ tone: 'no', title: 'Não pode', text: 'Sem acesso a ' + no.join(', ') + '.' })
    return groups
  }, [effectiveKeys])

  const cycleKey = (key: string, force?: 'allow' | 'deny' | 'clear') => {
    const curAllow = allowRef.current
    const curDeny = denyRef.current
    const isAllow = curAllow.includes(key)
    const isDeny = curDeny.includes(key)
    const inBase = baseKeys.has(key)
    const effective = (inBase || isAllow) && !isDeny

    if (force === 'allow') { setDeny(p => p.filter(k => k !== key)); setAllow(p => p.includes(key) ? p : [...p, key]); return }
    if (force === 'deny') { setAllow(p => p.filter(k => k !== key)); setDeny(p => p.includes(key) ? p : [...p, key]); return }
    if (force === 'clear') { setAllow(p => p.filter(k => k !== key)); setDeny(p => p.filter(k => k !== key)); return }

    // Ciclo explícito: efetivo/permitido -> negar -> limpar (volta ao base/off) -> permitir
    if (effective) {
      setAllow(p => p.filter(k => k !== key))
      setDeny(p => p.includes(key) ? p : [...p, key])
    } else if (isDeny) {
      setDeny(p => p.filter(k => k !== key))
      setAllow(p => p.filter(k => k !== key))
    } else {
      setDeny(p => p.filter(k => k !== key))
      setAllow(p => p.includes(key) ? p : [...p, key])
    }
  }

  const applyPresetKeys = (keys: string[]) => {
    const target = new Set(keys)
    const base = baseKeys
    const nextAllow: string[] = []
    const nextDeny: string[] = []
    // Para cada chave conhecida no catálogo de módulos, computa override necessário
    MODULES.forEach(m => m.actions.forEach(([, k]) => {
      const want = target.has(k)
      const inBase = base.has(k)
      if (want && !inBase) nextAllow.push(k)
      if (!want && inBase) nextDeny.push(k)
    }))
    // Também considera chaves extras fora de MODULES (indicadores, members.manage etc.)
    keys.forEach(k => { if (!base.has(k) && !MODULES.some(m => m.actions.some(([, ak]) => ak === k))) nextAllow.push(k) })
    setAllow(Array.from(new Set(nextAllow)))
    setDeny(Array.from(new Set(nextDeny)))
  }

  const packageKeys = (pkg: typeof SIMPLE_PACKAGES[number]) => {
    const keys: string[] = MODULES.filter(m => pkg.prefixes.includes(m.prefix)).flatMap(m => m.actions.map(([, k]) => k as string))
    ;(pkg.extraKeys || []).forEach(k => keys.push(k))
    return Array.from(new Set(keys))
  }

  const packageLevel = (pkg: typeof SIMPLE_PACKAGES[number]): SimpleLevel | 'personalizado' => {
    const keys = packageKeys(pkg)
    if (keys.length === 0) return 'none'
    const eff = new Set(effectiveKeys)
    const hasAny = keys.some(k => eff.has(k))
    if (!hasAny) return 'none'
    const all = keys.every(k => eff.has(k))
    if (all) return 'manage'
    const readKeys = keys.filter(k => k.endsWith('.read'))
    const opKeys = keys.filter(k => k.endsWith('.read') || k.endsWith('.create') || k.endsWith('.update'))
    const hasAllOp = opKeys.length > 0 && opKeys.every(k => eff.has(k)) && !keys.some(k => k.endsWith('.delete') && eff.has(k))
    if (hasAllOp) return 'operate'
    const hasAllRead = readKeys.length > 0 && readKeys.every(k => eff.has(k)) && !keys.some(k => (k.endsWith('.create') || k.endsWith('.update') || k.endsWith('.delete')) && eff.has(k))
    if (hasAllRead) return 'read'
    // Estado misto não é achatado para o nível mais próximo: é personalizado
    // e fica como está até a pessoa escolher um nível de propósito.
    return 'personalizado'
  }

  const applyPackageLevel = (pkg: typeof SIMPLE_PACKAGES[number], level: SimpleLevel) => {
    const keys = packageKeys(pkg)
    const want = new Set<string>()
    keys.forEach(k => {
      if (level === 'none') return
      if (level === 'manage') { want.add(k); return }
      if (level === 'read') { if (k.endsWith('.read')) want.add(k); return }
      if (level === 'operate') { if (!k.endsWith('.delete')) want.add(k); return }
    })
    const base = baseKeys
    const nextAllow = allowRef.current.filter(k => !keys.includes(k))
    const nextDeny = denyRef.current.filter(k => !keys.includes(k))
    keys.forEach(k => {
      const shouldHave = want.has(k)
      const inBase = base.has(k)
      if (shouldHave && !inBase) nextAllow.push(k)
      if (!shouldHave && inBase) nextDeny.push(k)
    })
    setAllow(Array.from(new Set(nextAllow)))
    setDeny(Array.from(new Set(nextDeny)))
  }

  const moduleEffect = (m: typeof MODULES[number]) => {
    const states = m.actions.map(([label, key]) => {
      const inBase = baseKeys.has(key)
      const granted = allow.includes(key)
      const denied = deny.includes(key)
      const effective = (inBase || granted) && !denied
      return { label, key, effective, denied, granted, inBase }
    })
    const eff = states.filter(s => s.effective)
    const denied = states.filter(s => s.denied)
    if (eff.length === 0) {
      if (denied.length > 0) return `Acesso bloqueado${denied.length < states.length ? ' (negação explícita)' : ''}.`
      return 'Sem acesso a este módulo.'
    }
    const labels = eff.map(s => s.label.toLowerCase())
    const all = eff.length === states.length
    let text = ''
    if (all) text = `Pode ${labels.join(', ')}.`
    else text = `Pode ${labels.join(', ')}.`
    const missing = states.filter(s => !s.effective).map(s => s.label.toLowerCase())
    if (!all && missing.length) text += ` Sem ${missing.join(', ')}.`
    if (denied.some(s => s.inBase)) text += ' Há negação explícita sobre permissão do perfil.'
    if (m.prefix === 'documents' && eff.some(s => s.key === 'documents.create') && !effectiveKeys.includes('documents.read')) {
      text += ' Atenção: enviar sem visualizar pode limitar o fluxo.'
    }
    if (m.prefix === 'doc_templates' && !eff.some(s => s.key === 'doc_templates.read')) text = 'Não vê a aba de gestão de modelos.'
    if (m.prefix === 'doc_templates' && eff.some(s => s.key === 'doc_templates.read')) text = 'Pode ver e usar a gestão de modelos.'
    if (m.prefix === 'doc_generation' && !eff.some(s => s.key === 'doc_generation.create')) text = 'Não pode gerar documentos.'
    if (m.prefix === 'doc_generation' && eff.some(s => s.key === 'doc_generation.create')) text = 'Pode gerar documentos.'
    return text
  }

  const openWizard = async (target?: Person | Member, companyContext?: string) => {
    setEditingMember(null)
    setStep(1)
    setAllow([])
    setDeny([])
    setPermMode('simple')
    setLoteOrgs([])
    setLotePerfis({})
    let found: Member | undefined
    // Empresa do vínculo: para um Member é a empresa aberta; para uma Person,
    // é a empresa onde ela foi encontrada (setSelectedCompany é assíncrono,
    // então não pode ser lido depois dentro do mesmo fluxo).
    let foundCompanyId = selectedCompany || companies[0]?.id || ''

    if (target && 'user_id' in target) {
      found = target
      // A ficha de acesso é sempre aberta "dentro" de uma organização: quem
      // chamou pode informar qual, mesmo que selectedCompany ainda não tenha
      // atualizado (setState é assíncrono).
      if (companyContext) foundCompanyId = companyContext
    } else if (target) {
      const person = target as Person
      for (const company of (companyContext ? companies.filter(c => c.id === companyContext) : companies)) {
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
      maxSessions: personInfo?.max_concurrent_sessions ?? 1,
      sharedAccount: Boolean(personInfo?.is_shared_account),
    })
    if (found) {
      setDeny(found.overrides.filter(o => !o.allow).map(o => o.key))
      setAllow(found.overrides.filter(o => o.allow).map(o => o.key))
      if (foundCompanyId && foundCompanyId !== selectedCompany) setSelectedCompany(foundCompanyId)
    }
    setWizard(true)
  }

  // Troca de organização sem sair do assistente: recarrega o vínculo da mesma
  // pessoa na outra organização e reabre a ficha nela. É o que elimina a dúvida
  // "estou mexendo na Alcantara ou na Demonstração?".
  const trocarOrganizacaoDaPessoa = async (organizationId: string) => {
    if (!editingMember || organizationId === editingCompanyId) return
    try {
      const res = await unified('access', { organization_id: organizationId })
      const hit = ((res.members || []) as Member[]).find(
        m => Number(m.user_id) === Number(editingMember.user_id)
      )
      if (!hit) {
        toast.error('Essa pessoa não é membro da organização escolhida.')
        return
      }
      await openWizard(hit, organizationId)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível abrir a outra organização.')
    }
  }

  const orgDoAssistente = companies.find(c => c.id === (editingMember ? editingCompanyId : form.companyId))
  const organizacoesDaPessoa = form.personId
    ? (people.find(p => Number(p.id) === Number(form.personId))?.companies || [])
    : []

  // Validação por passo: avançar (Continuar ou tocar numa pílula) só passa
  // com o passo atual válido. Voltar é sempre livre.
  const validarPasso = (g: number): string | null => {
    if (g === 1) {
      if (!form.name.trim()) return 'Informe o nome completo da pessoa.'
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return 'Informe um e-mail válido — ele é o login da pessoa.'
      const dup = emailDuplicado(form.email, people, form.personId)
      if (dup) return `Este e-mail já é de ${dup.name}. Não crie outra conta: feche e use "Gerenciar acessos" na lista de Pessoas.`
      if (!form.personId && form.password.length < 12) return 'Defina uma senha com pelo menos 12 caracteres (ou toque em Gerar).'
      if (form.password && form.password.length < 12) return 'A senha precisa de pelo menos 12 caracteres.'
      if (!form.neverExpires && !form.expiration_date) return 'Escolha a data de validade ou marque "Sem validade".'
      return null
    }
    if (g === 2) {
      if (editingMember) return null
      if (form.companyMode === 'new') {
        if (!canManageOrganizations) return 'Apenas Administrador e Anderson podem criar organizações.'
        if (!form.newCompanyName.trim()) return 'Informe o nome da nova organização.'
        return null
      }
      if (!form.companyId) return 'Escolha a organização onde a pessoa vai trabalhar.'
      return null
    }
    if (g === 3) {
      if (form.profileMode === 'new') {
        if (!form.newProfileName.trim()) return 'Dê um nome ao perfil novo.'
        if (effectiveKeys.length === 0) return 'Abra "Ajuste avançado" e escolha o que esse perfil novo pode fazer.'
        return null
      }
      if (!form.profileId) return 'Escolha um perfil pronto para a pessoa.'
      return null
    }
    return null
  }
  const irParaGrupo = (g: number) => {
    const alvo = Math.min(4, Math.max(1, g))
    if (alvo > grupoAtual) {
      for (let passo = grupoAtual; passo < alvo; passo += 1) {
        const erro = validarPasso(passo)
        if (erro) { toast.error(erro); setStep(passo); return }
      }
    }
    setStep(alvo)
  }

  // Convite da mesma pessoa para outra organização, reaproveitando o
  // assistente: identidade já preenchida, vínculo novo na organização alvo.
  const convidarParaOrganizacao = (person: Person, organizationId: string) => {
    const org = companies.find(c => c.id === organizationId)
    const ambiente = org?.is_demo ? 'test' : 'production'
    setEditingMember(null)
    setEditingCompanyId('')
    setStep(1)
    setAllow([])
    setDeny([])
    setPermMode('simple')
    setForm({
      personId: Number(person.id),
      name: person.name, email: person.email, password: '',
      companyId: organizationId, companyMode: 'existing',
      newCompanyName: '', newCompanyDemo: false,
      profileId: profiles.find(p => p.environment === ambiente)?.id ?? null,
      profileMode: 'existing',
      newProfileName: '', newProfileDescription: '',
      expiration_date: '', neverExpires: true,
      maxSessions: 1, sharedAccount: false,
    })
    setWizard(true)
  }

  // Quantas coisas mudaram em relação ao que está gravado. Mostrado no rodapé
  // para a pessoa saber que o "Salvar" tem efeito real (ou não).
  const alteracoesPendentes = (() => {
    if (!editingMember) return 0
    const inicialAllow = new Set(editingMember.overrides.filter(o => o.allow).map(o => o.key))
    const inicialDeny = new Set(editingMember.overrides.filter(o => !o.allow).map(o => o.key))
    let n = 0
    if (form.profileId && editingMember.role_id !== form.profileId) n += 1
    for (const k of new Set([...inicialAllow, ...allow])) if (inicialAllow.has(k) !== allow.includes(k)) n += 1
    for (const k of new Set([...inicialDeny, ...deny])) if (inicialDeny.has(k) !== deny.includes(k)) n += 1
    return n
  })()

  // Convite em lote: a mesma pessoa entra em várias organizações numa única
  // operação. Cada organização é configurada separadamente (perfil próprio).
  const alternarLote = (id: string, perfilAtual: number | null) => {
    setLoteOrgs(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
    setLotePerfis(prev => ({ ...prev, [id]: prev[id] ?? perfilAtual }))
  }

  const openOfficeForm = (company?: Company) => {
    if (!canManageOrganizations) {
      toast.error('Apenas Administrador e Anderson podem criar ou editar escritórios.')
      return
    }
    setOfficeEditingId(company?.id || '')
    setOfficeName(company?.name || '')
    setOfficeDemo(Boolean(company?.is_demo))
    setOfficeDocumento((company as any)?.documento || '')
    setOfficeCidade((company as any)?.cidade || '')
    setOfficeUf((company as any)?.uf || '')
    setOfficeOpen(true)
  }

  const saveOffice = async () => {
    if (!canManageOrganizations) {
      toast.error('Apenas Administrador e Anderson podem criar ou editar escritórios.')
      return
    }
    const name = officeName.trim()
    if (!name) {
      toast.error('Informe o nome da organização.')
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
      const savedId = String(res.id || res.company?.id || officeEditingId)
      toast.success(officeEditingId ? 'Organização atualizada.' : 'Organização criada.')
      setOfficeOpen(false)
      await load({ silent: true })
      if (savedId) {
        setSelectedCompany(savedId)
        setTab('empresas')
        setOrgDrawerOpen(true)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar a organização.')
    } finally {
      setOfficeSaving(false)
    }
  }

  const openOnboarding = () => {
    if (!canManageOrganizations) {
      toast.error('Apenas Administrador e Anderson podem criar ou editar escritórios.')
      return
    }
    setOnboardingStep(1)
    setOnboardingSaving(false)
    setOnboardingResult(null)
    setOnboardingForm({
      name: '',
      isDemo: false,
      documento: '',
      cidade: '',
      uf: '',
      adminUserId: null,
    })
    setOnboardingOpen(true)
  }

  const saveOnboarding = async (opts?: { skipAdmin?: boolean }) => {
    if (!canManageOrganizations) {
      toast.error('Apenas Administrador e Anderson podem criar ou editar escritórios.')
      return
    }
    const name = onboardingForm.name.trim()
    if (!name) { toast.error('Informe o nome da organização.'); return }
    const skipAdmin = Boolean(opts?.skipAdmin)
    if (!skipAdmin && !onboardingForm.adminUserId) { toast.error('Selecione o administrador inicial ou use "Criar sem administrador inicial".'); return }
    setOnboardingSaving(true)
    setOnboardingResult(null)
    try {
      const companyRes = await unified('save_company', {
        name,
        is_demo: onboardingForm.isDemo,
        documento: onboardingForm.documento.trim() || undefined,
        cidade: onboardingForm.cidade.trim() || undefined,
        uf: onboardingForm.uf.trim() || undefined,
      })
      const companyId = String(companyRes.id || companyRes.company?.id || '')
      if (!companyId) throw new Error('Organização criada, mas o ID não foi retornado.')

      let adminLinked = false
      let adminProfileName: string | null = null
      if (!skipAdmin && onboardingForm.adminUserId) {
        await unified('link_member', {
          organization_id: companyId,
          user_id: onboardingForm.adminUserId,
        })
        adminLinked = true

        const env = onboardingForm.isDemo ? 'test' : 'production'
        const adminProfile =
          profiles.find(p => p.environment === env && p.name.toLowerCase().includes('administrador')) ||
          profiles.find(p => p.name.toLowerCase().includes('administrador')) ||
          null

        if (adminProfile?.id) {
          await unified('set_member_profile', {
            organization_id: companyId,
            user_id: onboardingForm.adminUserId,
            role_id: adminProfile.id,
          })
          adminProfileName = adminProfile.name
        }
      }

      await load({ silent: true })
      setSelectedCompany(companyId)
      setTab('empresas')
      setOrgDrawerOpen(true)
      setOnboardingStep(3)
      setOnboardingResult({
        companyId,
        adminLinked,
        message: !adminLinked
          ? 'Organização criada. Você pode adicionar membros e configurar acessos pelo painel da organização.'
          : adminProfileName
            ? `Organização criada. Administrador inicial vinculado com o perfil "${adminProfileName}".`
            : 'Organização criada e administrador vinculado. Nenhum perfil "Administrador" encontrado para aplicar automaticamente; ajuste na aba Acessos.',
      })
      toast.success(adminLinked ? 'Organização criada com administrador inicial.' : 'Organização criada.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao criar organização.')
    } finally {
      setOnboardingSaving(false)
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
      if (!demo) throw new Error('Organização de homologação não encontrado.')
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
        toast.message('Modo compatível: remover um acesso herdado do perfil ainda depende de uma atualização do banco.')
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

      toast.success(`Acesso salvo: ${allow.length} acessos atuais · 12 acessos antigos ${legado}.`)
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
    if (!selectedCompany) { toast.error('Selecione uma organização primeiro.'); return }
    try {
      const res = await unified('link_member', {
        user_id: person.id,
        organization_id: selectedCompany,
      })
      toast.success(`${person.name} vinculado(a) à organização. Ajuste perfil e permissões em "Gerenciar".`)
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

  const removeMember = (member: Member) => {
    const org = companies.find(c => c.id === selectedCompany)
    setConfirmacao({
      titulo: 'Revogar vínculo',
      mensagem: `Revogar o vínculo de ${member.name} com ${org?.name || 'esta organização'} (${org?.is_demo ? 'homologação' : 'produção'})? A pessoa continua cadastrada no sistema e pode ser adicionada de novo depois.`,
      confirmarLabel: 'Revogar vínculo',
      perigo: true,
      executar: async () => {
        await membersApi('remove', { user_id: member.user_id })
        toast.success('Vínculo revogado.')
        membersCache.current.delete(selectedCompany)
        await loadMembers(selectedCompany, { force: true })
        await load({ silent: true })
      },
    })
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

  const saveAll = async () => {
    for (let passo = 1; passo <= 3; passo += 1) {
      const erro = validarPasso(passo)
      if (erro) { toast.error(erro); setStep(passo); return }
    }
    if (!editingMember && form.companyMode === 'new' && !canManageOrganizations) {
      toast.error('Apenas Administrador e Anderson podem criar organizações.')
      return
    }
    setSaving(true)
    try {
      if (!form.name.trim() || !form.email.trim()) throw new Error('Nome e e-mail são obrigatórios.')
      const duplicada = emailDuplicado(form.email, people, form.personId)
      if (duplicada) {
        throw new Error(
          `Este e-mail já é de ${duplicada.name}. Abra a pessoa na lista e use "Gerenciar acessos" em vez de criar outra conta.`
        )
      }
      if (!form.personId && !form.password) throw new Error('Senha é obrigatória para novo usuário.')

      const flags: Record<string, boolean> = {}
      Object.values(FLAG_MAP).forEach(flag => { flags[flag] = false })
      effectiveKeys.filter(k => k !== MINOR_SLUG).forEach(k => { const flag = FLAG_MAP[k]; if (flag) flags[flag] = true })
      // Ambiente deriva da organização alvo (demo/homologação => test), não do
      // toggle global do app (que pode estar em produção e gravar contexto errado).
      const targetCompanyId = editingMember ? (editingCompanyId || form.companyId) : form.companyId
      const chosenCompany = companies.find(c => c.id === targetCompanyId)
      const restricted = Boolean(chosenCompany?.is_demo) || form.newCompanyDemo
      const environment: 'production' | 'test' = restricted ? 'test' : 'production'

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
          // Sessões simultâneas / conta compartilhada: somente superadmin
          // (o RPC também valida e recusa para os demais).
          ...(user?.is_superadmin
            ? {
                max_concurrent_sessions: form.maxSessions,
                is_shared_account: form.sharedAccount,
              }
            : {}),
        },
      })
      const userId = Number(personRes.user?.id)
      if (!Number.isFinite(userId)) throw new Error('Não foi possível identificar o usuário salvo.')

      let organizationId = targetCompanyId
      if (!editingMember && form.companyMode === 'new') {
        if (!form.newCompanyName.trim()) throw new Error('Informe o nome da nova organização.')
        const created = await unified('save_company', {
          name: form.newCompanyName.trim(),
          is_demo: form.newCompanyDemo,
        })
        organizationId = String(created.id)
        await load({ silent: true })
      }
      if (!organizationId) throw new Error('Selecione uma organização.')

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
            organization_id: organizationId,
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
        allow: allow.filter(k => k !== MINOR_SLUG),
        deny: Array.from(new Set([...denyPayload, MINOR_SLUG])),
      })

      // Convite em lote: a mesma pessoa nas organizações extras marcadas no
      // passo "Onde". Cada uma é um vínculo independente com o próprio perfil;
      // as permissões finas repetem as da principal e podem ser ajustadas
      // depois na ficha 360. Ignora organizações em que ela já é membro.
      const extras = editingMember ? [] : loteOrgs.filter(id => id !== organizationId)
      for (const orgId of extras) {
        const perfilExtraId = lotePerfis[orgId] ?? profileId
        const perfilExtraNome = profiles.find(p => p.id === perfilExtraId)?.name || profileName
        try {
          await membersApi('invite', {
            email: form.email.trim(),
            role: roleKeyFor(perfilExtraNome),
            organization_id: orgId,
          })
        } catch (err) {
          const msg = err instanceof Error ? err.message : ''
          if (!msg.includes('já é membro')) throw err
        }
        if (perfilExtraId) {
          await unified('set_member_profile', {
            user_id: userId,
            organization_id: orgId,
            role_id: perfilExtraId,
          })
        }
        await unified('set_access', {
          user_id: userId,
          organization_id: orgId,
          allow: allow.filter(k => k !== MINOR_SLUG),
          deny: Array.from(new Set([...denyPayload, MINOR_SLUG])),
        })
      }
      // Perfil Administrador trabalha em todas as áreas jurídicas: grava
      // all_enabled quando a organização é a da sessão (a API de áreas só
      // grava nela). Fora da sessão, avisa sem fingir sucesso.
      const avisosAreas: string[] = []
      const gravarTodasAreas = async (orgId: string, nomePerfil: string) => {
        if (!nomePerfil.toLowerCase().includes('administrador')) return
        const orgNome = companies.find(c => c.id === orgId)?.name || 'a organização'
        if (orgId !== activeOrganizationId) {
          avisosAreas.push(`As áreas de ${form.name.trim()} em ${orgNome} ainda não foram liberadas: entre nessa organização no sistema e abra "Gerenciar acessos" para marcar "Todas as áreas".`)
          return
        }
        try {
          await postJson('/api/multiarea/acesso-usuario', {
            action: 'save',
            user_id: userId,
            organization_id: orgId,
            access_mode: 'all_enabled',
            law_area_ids: [],
          })
        } catch (err) {
          avisosAreas.push(`Não foi possível liberar todas as áreas em ${orgNome}: ${err instanceof Error ? err.message : 'falha na gravação'}. Ajuste em "Gerenciar acessos".`)
        }
      }
      await gravarTodasAreas(organizationId, profileName)
      for (const orgId of extras) {
        const perfilExtraNome = profiles.find(p => p.id === (lotePerfis[orgId] ?? profileId))?.name || profileName
        await gravarTodasAreas(orgId, perfilExtraNome)
      }

      setLoteOrgs([])
      setLotePerfis({})

      toast.success(extras.length
        ? `Pessoa, organização, perfil e permissões salvos · +${extras.length} organização(ões) no mesmo convite.`
        : 'Pessoa, organização, perfil e permissões salvos em uma única operação.')
      if (avisosAreas.length) toast.warning(avisosAreas.join(' '), { duration: 12000 })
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
    const demo = (p.companies || []).some(c => c.is_demo)
    if (envFilter === 'prod' && !prod) return false
    if (envFilter === 'demo' && !(demo && !prod)) return false
    if (envFilter === 'none' && (prod || demo)) return false
    if (orgFilter !== 'all' && !(p.companies || []).some(c => c.id === orgFilter)) return false
    if (perfilFilter !== 'all' && !(p.companies || []).some(c => c.profile === perfilFilter)) return false
    const diasParaExpirar = (() => {
      if (!p.expiration_date) return null
      const hoje = new Date(); hoje.setHours(0, 0, 0, 0)
      const data = new Date(p.expiration_date)
      if (Number.isNaN(data.getTime())) return null
      data.setHours(0, 0, 0, 0)
      return Math.round((data.getTime() - hoje.getTime()) / 86400000)
    })()
    const expirado = diasParaExpirar !== null && diasParaExpirar < 0
    if (statusFilter === 'ativos' && expirado) return false
    if (statusFilter === 'expirando' && !(diasParaExpirar !== null && diasParaExpirar >= 0 && diasParaExpirar <= 30)) return false
    if (statusFilter === 'expirados' && !expirado) return false
    if (statusFilter === 'administradores' && !(p.is_superadmin || (p.companies || []).some(c => c.is_admin || c.is_superadmin))) return false
    return true
  })

  const resumoPessoas = useMemo(() => {
    const hoje = new Date()
    hoje.setHours(0, 0, 0, 0)
    let expirados = 0
    let expirando = 0
    let administradores = 0
    const orgs = new Set<string>()
    const perfis = new Set<string>()
    for (const p of people) {
      if (p.expiration_date) {
        const data = new Date(p.expiration_date)
        if (!Number.isNaN(data.getTime())) {
          data.setHours(0, 0, 0, 0)
          const dias = Math.round((data.getTime() - hoje.getTime()) / 86400000)
          if (dias < 0) expirados += 1
          else if (dias <= 30) expirando += 1
        }
      }
      let admin = false
      for (const c of (p.companies || [])) {
        orgs.add(c.id)
        if (c.profile) perfis.add(c.profile)
        if (c.is_admin) admin = true
      }
      if (admin) administradores += 1
    }
    return {
      total: people.length,
      ativos: people.length - expirados,
      expirados,
      expirando,
      administradores,
      organizacoes: orgs.size,
      perfis: Array.from(perfis).sort((a, b) => a.localeCompare(b)),
    }
  }, [people])


  const perfilDaPessoa = (p: Person): { label: string; detalhe: string } => {
    const empresas = p.companies || []
    const perfis = Array.from(new Set(empresas.map(c => c.profile).filter((x): x is string => Boolean(x))))
    if (perfis.length === 0) return { label: '—', detalhe: 'Sem perfil definido' }
    if (perfis.length === 1) {
      return {
        label: perfis[0],
        detalhe: empresas.map(c => `${c.name}: ${c.profile || '—'}`).join(' · '),
      }
    }
    return {
      label: `${perfis[0]} +${perfis.length - 1}`,
      detalhe: empresas.map(c => `${c.name}: ${c.profile || '—'}`).join(' · '),
    }
  }

  const limparFiltrosPessoas = () => {
    setSearch('')
    setEnvFilter('all')
    setOrgFilter('all')
    setPerfilFilter('all')
    setStatusFilter('all')
  }
  const filtrosPessoasAtivos = Boolean(search.trim()) || envFilter !== 'all' || orgFilter !== 'all' || perfilFilter !== 'all' || statusFilter !== 'all'

  // Organização em foco para a pessoa: a filtrada, senão a selecionada,
  // senão a primeira do vínculo. Ações nunca caem na companies[0] à toa.
  const orgPreferida = (p: Person) => {
    const empresas = p.companies || []
    return empresas.find(c => orgFilter !== 'all' && c.id === orgFilter)
      || empresas.find(c => c.id === selectedCompany)
      || empresas[0]
  }
  const ehAdministrador = (p: Person, c?: NonNullable<Person['companies']>[number]) =>
    Boolean(p.is_superadmin || c?.is_admin || c?.is_superadmin)

  const areasDaPessoa = (p: Person): { label: string; detalhe: string } => {
    const empresas = p.companies || []
    if (empresas.length === 0) return { label: 'Sem vínculo', detalhe: 'Sem vínculo com organização' }
    const ambiente = (c: NonNullable<Person['companies']>[number]) => c.is_demo ? 'homologação' : 'produção'
    const textoDe = (c: NonNullable<Person['companies']>[number]) => {
      if (ehAdministrador(p, c) || c.access_mode === 'all_enabled') return 'todas as áreas'
      if (c.areas_enabled == null || !(c.areas_granted ?? 0)) return 'áreas não configuradas'
      return `trabalha em ${c.areas_granted} de ${c.areas_enabled} áreas`
    }
    const detalhe = empresas.map(c => `${c.name} (${ambiente(c)}): ${textoDe(c)}`).join(' · ')
    const preferida = orgPreferida(p) || empresas[0]
    if (ehAdministrador(p, preferida) || preferida.access_mode === 'all_enabled') {
      return { label: 'Todas as áreas', detalhe }
    }
    if (preferida.areas_enabled == null || !(preferida.areas_granted ?? 0)) {
      return { label: 'Áreas não configuradas', detalhe }
    }
    return {
      label: `Trabalha em ${preferida.areas_granted} de ${preferida.areas_enabled} áreas`,
      detalhe,
    }
  }

  // Gerenciar acessos leva direto ao painel de Acessos, já na organização da
  // pessoa (produção ou homologação explícitas no topo do painel).
  const abrirAcessos = async (person: Person) => {
    const org = orgPreferida(person)
    if (!org) {
      toast.error('Esta pessoa ainda não tem organização. Convide-a para uma organização primeiro.')
      return
    }
    setSelectedCompany(org.id)
    setMembroAcesso(person.id)
    setTab('acessos')
    await loadMembers(org.id, { force: true })
  }

  const alterarValidade = (person: Person, modo: 'renovar' | 'desativar') => {
    const org = orgPreferida(person)
    if (!org) {
      toast.error('Esta pessoa ainda não tem organização para conferir a validade.')
      return
    }
    const hoje = new Date()
    hoje.setHours(0, 0, 0, 0)
    let novaData: string
    let mensagem: string
    if (modo === 'renovar') {
      const base = person.expiration_date ? new Date(person.expiration_date) : hoje
      const inicio = base.getTime() > hoje.getTime() ? base : hoje
      const fim = new Date(inicio.getTime() + 90 * 86400000)
      novaData = fim.toISOString().slice(0, 10)
      mensagem = `Renovar o acesso de ${person.name} em ${org.name} (${org.is_demo ? 'homologação' : 'produção'}) por mais 90 dias, até ${fim.toLocaleDateString('pt-BR')}?`
    } else {
      const ontem = new Date(hoje.getTime() - 86400000)
      novaData = ontem.toISOString().slice(0, 10)
      mensagem = `Desativar o login de ${person.name} (vínculo em ${org.name}, ${org.is_demo ? 'homologação' : 'produção'})? A pessoa não consegue mais entrar. O cadastro e os vínculos continuam guardados e dá para renovar depois.`
    }
    setConfirmacao({
      titulo: modo === 'renovar' ? 'Renovar acesso' : 'Desativar login',
      mensagem,
      confirmarLabel: modo === 'renovar' ? 'Renovar por 90 dias' : 'Desativar login',
      perigo: modo === 'desativar',
      executar: async () => {
        await unified('set_expiration', {
          user_id: person.id,
          organization_id: org.id,
          environment: org.is_demo ? 'test' : 'production',
          expiration_date: novaData,
        })
        toast.success(modo === 'renovar' ? `Acesso de ${person.name} renovado.` : `Login de ${person.name} desativado.`)
        await load({ silent: true })
      },
    })
  }

  // MFA: ligar é direto; desligar e resetar (celular perdido) confirmam em
  // modal nomeando pessoa, organização e ambiente.
  const mfaComConfirmacao = (person: Person, action: 'admin_set_required' | 'admin_reset') => {
    if (action === 'admin_set_required' && !person.mfa_required) {
      void mfaAction(person, action)
      return
    }
    const org = orgPreferida(person)
    const onde = org ? ` em ${org.name} (${org.is_demo ? 'homologação' : 'produção'})` : ''
    setConfirmacao({
      titulo: action === 'admin_reset' ? 'Desligar código do celular' : 'Parar de pedir código do celular',
      mensagem: action === 'admin_reset'
        ? `Desligar o código do celular de ${person.name}${onde} para ela cadastrar outro aparelho? Até cadastrar, o login não pede código.`
        : `O login de ${person.name}${onde} vai parar de pedir o código do celular ao entrar. Continuar?`,
      confirmarLabel: action === 'admin_reset' ? 'Desligar para recadastrar' : 'Parar de pedir código',
      perigo: true,
      executar: async () => { await mfaAction(person, action) },
    })
  }

  const entrarNaOrganizacao = (empresa: Company) => {
    if (empresa.id === activeOrganizationId) {
      toast.info('Você já está nesta organização.')
      return
    }
    // A troca de sessão é uma ação operacional explícita, não a forma de
    // administrar outra organização. Administrar é feito pelo painel.
    setConfirmacao({
      titulo: 'Usar esta organização no sistema',
      mensagem: `Usar ${empresa.name} (${empresa.is_demo ? 'homologação' : 'produção'}) como organização ativa? As operações do sistema (clientes, processos, prazos) passam a ser desta organização até você trocar de novo.`,
      confirmarLabel: 'Usar esta organização',
      executar: async () => {
        const resultado = await switchOrganization(empresa.id, { reload: false })
        if (!resultado.success) {
          throw new Error(resultado.error || 'Não foi possível entrar na organização.')
        }
        // Reaplica a configuração de aparência da organização escolhida e só
        // então recarrega, para o sistema já abrir pintado corretamente.
        document.documentElement.dataset.env = empresa.is_demo ? 'test' : 'production'
        try { localStorage.setItem('inovejuris.active_org_env', empresa.is_demo ? 'test' : 'production') } catch { /* opcional */ }
        document.cookie = `app_env=${empresa.is_demo ? 'test' : 'production'}; path=/; max-age=31536000; SameSite=Lax`
        window.location.reload()
      },
    })
  }

  return (
    <DashboardLayout>
      <div className="space-y-4 pb-24 lg:pb-6">
        <div className="overflow-hidden rounded-3xl bg-gradient-to-r from-blue-700 via-blue-600 to-cyan-500 p-4 sm:px-7 sm:py-6 text-white shadow-[0_18px_40px_-18px_rgba(37,99,235,.65)]">
          <div className="flex items-start gap-3.5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/15 sm:h-11 sm:w-11 text-white ring-1 ring-white/25">
              <Users size={22} />
            </span>
            <div className="min-w-0">
              <h1 className="break-words text-xl font-extrabold leading-tight tracking-tight sm:text-3xl">Usuários &amp; Organizações</h1>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-blue-50">
                Quem entra no sistema, em qual organização trabalha e o que cada pessoa pode ver e fazer.
                Produção e homologação ficam sempre separadas.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-3">
          <div className="-mx-1 min-w-0 flex-1 px-1">
            <div className="ij-tabbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1">
              {([
                ['pessoas', 'Pessoas', Users],
                ['empresas', 'Organizações', Building2],
                ['acessos', 'Acessos', ShieldCheck],
                ['convites', 'Convites', MailPlus],
              ] as const).map(([id, label, Icon]) => {
                const ativo = tab === id
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={ativo ? 'page' : undefined}
                    onClick={() => setTab(id)}
                    className={`flex shrink-0 items-center gap-1.5 min-h-[44px] whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-semibold transition sm:px-3.5 md:min-h-0 ${
                      ativo
                        ? 'border-transparent bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_10px_22px_-10px_rgba(37,99,235,.7)]'
                        : 'border-[#e3e8f2] bg-white text-slate-500 hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700'
                    }`}
                  >
                    <Icon size={15} /> {label}
                  </button>
                )
              })}
              <button
                type="button"
                aria-expanded={mostrarAvancado}
                aria-controls="organizacao-avancado"
                onClick={() => setMostrarAvancado(v => !v)}
                className={`flex shrink-0 items-center gap-1.5 min-h-[44px] whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-semibold transition sm:px-3.5 md:min-h-0 ${
                  AVANCADAS.some(x => x[0] === tab)
                    ? 'border-transparent bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_10px_22px_-10px_rgba(37,99,235,.7)]'
                    : 'border-dashed border-[#e3e8f2] bg-white text-slate-500 hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700'
                }`}
              >
                <Settings2 size={15} /> Avançado
                <ChevronDown size={14} className={`transition-transform ${mostrarAvancado ? 'rotate-180' : ''}`} />
              </button>
            </div>
            {(mostrarAvancado || AVANCADAS.some(x => x[0] === tab)) && (
              <div id="organizacao-avancado" className="ij-tabbar mt-1.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto rounded-xl border border-dashed border-[#e3e8f2] bg-[#f9fbfe] px-2 py-2">
                <span className="px-1 text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Avançado</span>
                {AVANCADAS.map(([id, label, Icon]) => {
                  const ativo = tab === id
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-current={ativo ? 'page' : undefined}
                      onClick={() => setTab(id)}
                      className={`flex shrink-0 items-center gap-1.5 min-h-[44px] whitespace-nowrap rounded-full border px-2.5 py-1 text-[12px] font-semibold transition md:min-h-0 ${
                        ativo
                          ? 'border-transparent bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_10px_22px_-10px_rgba(37,99,235,.7)]'
                          : 'border-[#e3e8f2] bg-white text-slate-500 hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700'
                      }`}
                    >
                      <Icon size={13} /> {label}
                    </button>
                  )
                })}
                <a
                  href="/auditoria"
                  className="flex shrink-0 items-center gap-1.5 min-h-[44px] whitespace-nowrap rounded-full border border-[#e3e8f2] bg-white px-2.5 py-1 text-[12px] md:min-h-0 font-semibold text-slate-500 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
                >
                  <Activity size={13} /> Auditoria
                </a>
              </div>
            )}
          </div>
          {!AVANCADAS.some(x => x[0] === tab) && (
            <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row lg:ml-auto">
              {tab === 'pessoas' && (
                <button
                  type="button"
                  onClick={() => { setTab('convites'); setInviteOpen(true) }}
                  className={BTN_SECONDARY + ' w-full sm:w-auto min-h-[44px] md:min-h-0'}
                >
                  <MailPlus size={16} /> Convidar
                </button>
              )}
              {(tab !== 'empresas' || canManageOrganizations) && (
                <BtnAcao
                  slug="members.manage"
                  onClick={() => {
                    if (tab === 'empresas') openOnboarding()
                    else if (tab === 'convites') setInviteOpen(true)
                    else openWizard()
                  }}
                  className={BTN_PRIMARY + ' w-full sm:w-auto min-h-[44px] md:min-h-0'}
                >
                  {tab === 'convites' ? <MailPlus size={16} /> : <Plus size={16} />}
                  {tab === 'empresas' ? 'Nova organização' : tab === 'convites' ? 'Convidar' : 'Novo usuário'}
                </BtnAcao>
              )}
            </div>
          )}
        </div>

        {loading && <div className="text-sm text-slate-500">Carregando…</div>}

        {tab === 'pessoas' && !loading && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:gap-2.5 sm:grid-cols-3 xl:grid-cols-5" aria-label="Resumo de pessoas (toque para filtrar)">
              {([
                { id: 'total', rotulo: 'Pessoas no total', valor: resumoPessoas.total, ativo: !filtrosPessoasAtivos, acao: limparFiltrosPessoas, faixa: 'from-blue-600 to-cyan-500' },
                { id: 'ativos', rotulo: 'Ativas', valor: resumoPessoas.ativos, ativo: statusFilter === 'ativos', acao: () => setStatusFilter('ativos'), faixa: 'from-emerald-500 to-teal-400' },
                { id: 'expirando', rotulo: 'Expirando em 30 dias', valor: resumoPessoas.expirando, ativo: statusFilter === 'expirando', acao: () => setStatusFilter('expirando'), faixa: 'from-amber-500 to-orange-400' },
                { id: 'administradores', rotulo: 'Administradores', valor: resumoPessoas.administradores, ativo: statusFilter === 'administradores', acao: () => setStatusFilter('administradores'), faixa: 'from-violet-600 to-blue-500' },
                { id: 'expirados', rotulo: 'Expiradas', valor: resumoPessoas.expirados, ativo: statusFilter === 'expirados', acao: () => setStatusFilter('expirados'), faixa: 'from-red-500 to-rose-400' },
              ] as const).map(kpi => (
                <button
                  key={kpi.id}
                  type="button"
                  aria-pressed={kpi.ativo}
                  onClick={kpi.acao}
                  className={`overflow-hidden rounded-2xl border bg-white text-left shadow-[0_10px_26px_-14px_rgba(20,35,70,.28)] transition hover:-translate-y-0.5 hover:shadow-[0_16px_32px_-14px_rgba(20,35,70,.35)] ${kpi.ativo ? 'border-blue-400 ring-2 ring-blue-500/25' : 'border-[#e3e8f2]'}`}
                >
                  <span className={`block h-1.5 bg-gradient-to-r ${kpi.faixa}`} />
                  <span className="block p-3 sm:p-3.5">
                    <span className="block text-[20px] font-black sm:text-[26px] leading-none tracking-tight text-slate-900">{kpi.valor}</span>
                    <span className="mt-1.5 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{kpi.rotulo}</span>
                    {kpi.ativo && <span className="mt-1 block text-[10px] font-bold text-blue-600">Filtro ligado</span>}
                  </span>
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3 shadow-[0_10px_26px_-18px_rgba(20,35,70,.3)] sm:p-4">
              <div>
                <label htmlFor="pessoas-busca" className={SYNAPSE_LABEL}>Buscar</label>
                <div className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-full border border-[#e3e8f2] bg-white px-3 py-2 transition-colors focus-within:border-blue-300 md:min-h-0">
                  <Search size={16} className="shrink-0 text-slate-400" />
                  <input
                    id="pessoas-busca"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Buscar por nome ou e-mail…"
                    className="w-full min-w-0 text-sm outline-none"
                  />
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 [&>div]:min-w-0 lg:grid-cols-4">
                <div>
                  <label htmlFor="pessoas-ambiente" className={SYNAPSE_LABEL}>Ambiente</label>
                  <select
                    id="pessoas-ambiente"
                    value={envFilter}
                    onChange={e => setEnvFilter(e.target.value as typeof envFilter)}
                    className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-2.5 py-2 text-xs text-slate-700 md:min-h-0"
                  >
                    <option value="all">Todos os ambientes</option>
                    <option value="prod">Produção (pode também ter homologação)</option>
                    <option value="demo">Somente homologação</option>
                    <option value="none">Sem organização em nenhum ambiente</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pessoas-organizacao" className={SYNAPSE_LABEL}>Organização</label>
                  <select
                    id="pessoas-organizacao"
                    value={orgFilter}
                    onChange={e => setOrgFilter(e.target.value)}
                    className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-2.5 py-2 text-xs text-slate-700 md:min-h-0"
                  >
                    <option value="all">Todas as organizações</option>
                    {companies.map(c => <option key={c.id} value={c.id}>{c.name} · {c.is_demo ? 'Homologação' : 'Produção'}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="pessoas-perfil" className={SYNAPSE_LABEL}>Perfil</label>
                  <select
                    id="pessoas-perfil"
                    value={perfilFilter}
                    onChange={e => setPerfilFilter(e.target.value)}
                    className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-2.5 py-2 text-xs text-slate-700 md:min-h-0"
                  >
                    <option value="all">Todos os perfis</option>
                    {resumoPessoas.perfis.map(x => <option key={x} value={x}>{x}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="pessoas-estado" className={SYNAPSE_LABEL}>Estado</label>
                  <select
                    id="pessoas-estado"
                    value={statusFilter}
                    onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
                    className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-2.5 py-2 text-xs text-slate-700 md:min-h-0"
                  >
                    <option value="all">Qualquer estado</option>
                    <option value="ativos">Ativas</option>
                    <option value="expirando">Expirando em 30 dias</option>
                    <option value="expirados">Expiradas</option>
                    <option value="administradores">Administradores</option>
                  </select>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Mostrando <b className="text-slate-800">{filteredPeople.length}</b> de {people.length} pessoa(s)</span>
                {filtrosPessoasAtivos && (
                  <button type="button" onClick={limparFiltrosPessoas} className="inline-flex items-center gap-1 min-h-[44px] rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 font-bold text-blue-700 md:min-h-0 transition-colors hover:bg-blue-100">
                    <RotateCcw size={12} /> Limpar filtros
                  </button>
                )}
              </div>
            </div>

            <div className="hidden grid-cols-[minmax(180px,1.35fr)_minmax(120px,1fr)_minmax(110px,0.9fr)_minmax(120px,1fr)_minmax(150px,1.05fr)_auto] gap-3 px-4 text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-400 xl:grid">
              <span>Pessoa</span><span>Organização</span><span>Perfil</span><span>Áreas</span><span>Código no celular</span><span className="text-right">Ações</span>
            </div>

            <div className="space-y-2.5">
              {filteredPeople.map(p => {
                const perfil = perfilDaPessoa(p)
                const areas = areasDaPessoa(p)
                const estado = estadoAcesso(p.expiration_date)
                const org = orgPreferida(p)
                const superadmin = Boolean(p.is_superadmin || (p.companies || []).some(c => c.is_superadmin))
                const administrador = ehAdministrador(p, org)
                return (
                  <article
                    key={p.id}
                    className="grid gap-2.5 rounded-2xl border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_26px_-16px_rgba(20,35,70,.32)] transition hover:border-blue-200 xl:grid-cols-[minmax(180px,1.35fr)_minmax(120px,1fr)_minmax(110px,0.9fr)_minmax(120px,1fr)_minmax(150px,1.05fr)_auto] xl:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-[12px] font-black text-white shadow-[0_10px_20px_-10px_rgba(37,99,235,.8)]" aria-hidden="true">{iniciais(p.name)}</span>
                      <div className="min-w-0">
                        <button type="button" onClick={() => { setOrgNova(''); setFicha360(p) }} className="min-h-[44px] break-words text-left font-bold leading-snug text-slate-900 md:min-h-0 transition-colors hover:text-blue-700 hover:underline">{p.name}</button>
                        <div className="break-all text-xs text-slate-500">{p.email}</div>
                        <span className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${ESTADO_TONE[estado.tone]}`}>{estado.label}</span>
                      </div>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-1 block text-[10px] font-extrabold uppercase tracking-wide text-slate-400 xl:hidden">Organização</span>
                      {(p.companies || []).length === 0 && <span className="text-xs text-slate-400">Sem vínculo</span>}
                      <div className="flex flex-wrap gap-1">
                        {(p.companies || []).map(c => (
                          <span key={c.id} title={`${c.name} · ${c.is_demo ? 'Homologação' : 'Produção'}`} className={`inline-block max-w-full break-words rounded-full border px-2 py-0.5 text-[10px] font-semibold ${c.is_demo ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
                            {c.name} · {c.is_demo ? 'Homologação' : 'Produção'}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-1 block text-[10px] font-extrabold uppercase tracking-wide text-slate-400 xl:hidden">Perfil</span>
                      <div className="flex flex-wrap gap-1">
                        <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700" title={perfil.detalhe}>{perfil.label}</span>
                        {superadmin ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-extrabold text-violet-700"><ShieldCheck size={11} /> Superadmin</span>
                        ) : administrador ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-extrabold text-violet-700"><ShieldCheck size={11} /> Administrador</span>
                        ) : null}
                      </div>
                      <div className="mt-1 text-[10px] leading-snug text-slate-400">{perfil.detalhe}</div>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-1 block text-[10px] font-extrabold uppercase tracking-wide text-slate-400 xl:hidden">Áreas</span>
                      <span
                        title={areas.detalhe}
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          areas.label === 'Todas as áreas'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : areas.label === 'Áreas não configuradas' || areas.label === 'Sem vínculo'
                              ? 'border-amber-200 bg-amber-50 text-amber-700'
                              : 'border-[#e3e8f2] bg-[#f9fbfe] text-slate-600'
                        }`}
                      >
                        {areas.label}
                      </span>
                      <div className="mt-1 text-[10px] leading-snug text-slate-400">{areas.detalhe}</div>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-1 block text-[10px] font-extrabold uppercase tracking-wide text-slate-400 xl:hidden">Código no celular</span>
                      <p className="text-[11px] font-semibold leading-snug text-slate-600">
                        {p.mfa_required || p.mfa_enabled ? 'Pede um código do celular ao entrar' : 'Não pede código do celular ao entrar'}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        {p.mfa_enabled ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700"><ShieldCheck size={11} /> Ativa</span>
                        ) : p.mfa_required ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700"><Shield size={11} /> Pendente de cadastro</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-500">Desligada</span>
                        )}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(p.mfa_required)}
                          aria-label={`Código no celular de ${p.name}`}
                          onClick={() => mfaComConfirmacao(p, 'admin_set_required')}
                          disabled={mfaBusy === p.id}
                          title={p.mfa_required ? 'Ligado: pede o código do celular ao entrar. Clique para desligar.' : 'Desligado: entrar não pede código. Clique para ligar.'}
                          className={`relative inline-flex h-11 w-11 shrink-0 items-center rounded-full md:h-10 transition-colors before:absolute before:inset-x-0 before:top-1/2 before:h-6 before:-translate-y-1/2 before:rounded-full before:transition-colors disabled:cursor-not-allowed disabled:opacity-40 md:h-6 ${p.mfa_required ? 'before:bg-blue-600' : 'before:bg-slate-300'}`}
                        >
                          <span className={`absolute h-5 w-5 rounded-full bg-white shadow-sm transition-all ${p.mfa_required ? 'left-[22px]' : 'left-0.5'}`} />
                        </button>
                        {(p.mfa_enabled || p.mfa_required) && (
                          <button
                            type="button"
                            onClick={() => mfaComConfirmacao(p, 'admin_reset')}
                            disabled={mfaBusy === p.id}
                            title="Celular perdido: desligar o código para cadastrar outro"
                            aria-label={`Desligar código do celular de ${p.name} para cadastrar outro`}
                            className={`${BTN_ICON_DANGER} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}
                          >
                            <RotateCcw size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 [&_button]:justify-center [&_button]:text-center xl:flex xl:flex-col xl:items-end">
                      <button onClick={() => void abrirAcessos(p)} className="col-span-2 inline-flex items-center gap-1.5 min-h-[44px] whitespace-nowrap rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 md:min-h-0 transition-colors hover:bg-blue-100 xl:col-span-1">
                        <ShieldCheck size={14} /> Gerenciar acessos
                      </button>
                      <div className="contents xl:flex xl:flex-wrap xl:items-center xl:gap-1">
                        {p.expiration_date && (
                          <button onClick={() => alterarValidade(p, 'renovar')} className="min-h-[44px] whitespace-nowrap rounded-lg px-2 py-1 text-xs font-bold text-emerald-700 md:min-h-0 transition-colors hover:bg-emerald-50">
                            Renovar
                          </button>
                        )}
                        {estado.tone !== 'bad' && (
                          <button onClick={() => alterarValidade(p, 'desativar')} className="min-h-[44px] whitespace-nowrap rounded-lg px-2 py-1 text-xs font-bold text-red-600 md:min-h-0 transition-colors hover:bg-red-50">
                            Desativar
                          </button>
                        )}
                        <button onClick={() => void openWizard(p, org?.id)} className="inline-flex items-center gap-1.5 min-h-[44px] whitespace-nowrap rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 md:min-h-0 transition-colors hover:bg-slate-50" title="Editar nome, e-mail, validade e perfil">
                          <Pencil size={13} /> Editar pessoa
                        </button>
                      </div>
                    </div>
                  </article>
                )
              })}
              {filteredPeople.length === 0 && (
                <div className="rounded-2xl border border-dashed border-[#c9d6ee] bg-white p-4 sm:p-8 text-center shadow-[0_10px_26px_-18px_rgba(20,35,70,.3)]">
                  <p className="text-sm font-bold text-slate-800">Nenhuma pessoa encontrada com esses filtros.</p>
                  <p className="mt-1 text-xs text-slate-500">Confira a busca, o ambiente, a organização, o perfil e o estado — ou limpe tudo e veja a lista inteira.</p>
                  <button type="button" onClick={limparFiltrosPessoas} className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0 mt-4`}>
                    <RotateCcw size={15} /> Limpar filtros
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3.5 text-[12px] leading-relaxed text-blue-900">
              <b>Como ler esta lista:</b> cada cartão é uma pessoa. <b>Organização</b> mostra onde ela trabalha e se é produção ou homologação.
              <b> Perfil</b> é o ponto de partida do que ela pode fazer. <b>Áreas</b> mostra em quantas áreas jurídicas ela trabalha —
              administrador e superadmin trabalham em <b>todas as áreas</b>, inclusive as habilitadas no futuro.
              <b> Código no celular</b> diz se o login pede um código do aparelho ao entrar.
            </div>
          </div>
        )}

        {tab === 'convites' && !loading && (
          <ConvitesTab
            companies={companies}
            defaultOrganizationId={selectedCompany}
            inviteOpen={inviteOpen}
            onInviteOpenChange={setInviteOpen}
            highlightInviteId={inviteHighlight}
          />
        )}

        {tab === 'empresas' && !loading && (() => {
          const filteredCompanies = companies.filter(c => {
            const q = orgSearch.trim().toLowerCase()
            if (!q) return true
            return [c.name, (c as any).documento, (c as any).cidade, (c as any).uf, c.id]
              .filter(Boolean).some(v => String(v).toLowerCase().includes(q))
          })
          const drawerCompany = companies.find(c => c.id === selectedCompany) || null
          return (
          <div className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-xs">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={orgSearch}
                  onChange={e => setOrgSearch(e.target.value)}
                  placeholder="Buscar organização..."
                  className="min-h-[44px] w-full min-w-0 rounded-full border border-[#e3e8f2] bg-white py-2 pl-9 pr-3 text-sm outline-none transition-colors focus:border-blue-300 md:min-h-0"
                />
              </div>
              <div className="text-xs text-slate-500">{filteredCompanies.length} organização(ões)</div>
            </div>

            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {filteredCompanies.map(c => {
                const active = selectedCompany === c.id
                const stats = overview?.organizations.find(o => o.id === c.id)
                const totalMembros = stats?.members ?? c.members ?? 0
                const totalAdmins = stats?.admins ?? 0
                const totalAreas = stats?.areas_enabled ?? 0
                return (
                  <article
                    key={c.id}
                    className={`group overflow-hidden rounded-2xl border bg-white shadow-[0_14px_32px_-16px_rgba(20,35,70,.35)] transition hover:-translate-y-0.5 hover:shadow-[0_20px_38px_-16px_rgba(20,35,70,.4)] ${active && orgDrawerOpen ? 'border-blue-400 ring-2 ring-blue-500/25' : 'border-[#e3e8f2] hover:border-blue-200'}`}
                  >
                    <span className={`block h-1.5 bg-gradient-to-r ${c.is_demo ? 'from-amber-500 to-orange-400' : 'from-blue-600 to-cyan-500'}`} />
                    <div className="p-3.5 sm:p-4">
                    <button
                      type="button"
                      onClick={() => { setSelectedCompany(c.id); setOrgTab('pessoas'); setOrgDrawerOpen(true) }}
                      className="w-full text-left"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-[15px] font-extrabold tracking-tight text-slate-900">{c.name}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${c.is_demo ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
                          {c.is_demo ? 'Homologação' : 'Produção'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {[(c as any).documento, [(c as any).cidade, (c as any).uf].filter(Boolean).join('/')].filter(Boolean).join(' · ') || 'Sem dados cadastrais'}
                      </p>
                    </button>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-center [&_div]:min-w-0 [&_div]:break-words">
                      <div className="rounded-xl bg-[#f9fbfe] p-2.5"><div className="text-lg font-black text-slate-900">{totalMembros}</div><div className="text-[10px] font-semibold text-slate-500">pessoas</div></div>
                      <div className="rounded-xl bg-[#f9fbfe] p-2.5"><div className="text-lg font-black text-slate-900">{totalAdmins}</div><div className="text-[10px] font-semibold text-slate-500">administradores</div></div>
                      <div className="rounded-xl bg-[#f9fbfe] p-2.5"><div className="text-lg font-black text-slate-900">{totalAreas}</div><div className="text-[10px] font-semibold text-slate-500">áreas habilitadas</div></div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 [&_button]:justify-center [&_button]:text-center sm:flex sm:flex-wrap">
                      <button
                        type="button"
                        onClick={() => { setOrgFilter(c.id); setTab('pessoas') }}
                        className="min-h-[44px] rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3 py-2 text-xs font-bold text-white md:min-h-0 shadow-[0_10px_22px_-10px_rgba(37,99,235,.7)] transition hover:opacity-95"
                      >
                        Ver pessoas
                      </button>
                      <button
                        type="button"
                        onClick={() => { setSelectedCompany(c.id); setTab('convites'); setInviteOpen(true) }}
                        className="min-h-[44px] rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-[#f6faff] hover:text-blue-700 md:min-h-0"
                      >
                        Convidar para cá
                      </button>
                      <button
                        type="button"
                        onClick={() => { setSelectedCompany(c.id); setOrgTab('areas'); setOrgDrawerOpen(true) }}
                        className="min-h-[44px] rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-[#f6faff] hover:text-blue-700 md:min-h-0"
                      >
                        Áreas
                      </button>
                      <button
                        type="button"
                        onClick={() => { setSelectedCompany(c.id); setOrgTab('pessoas'); setOrgDrawerOpen(true) }}
                        className="min-h-[44px] rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-[#f6faff] hover:text-blue-700 md:min-h-0"
                      >
                        Abrir painel
                      </button>
                    </div>
                    </div>
                  </article>
                )
              })}
              {filteredCompanies.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#e3e8f2] p-4 sm:p-6 text-sm text-slate-500 md:col-span-2 xl:col-span-3">
                  Nenhuma organização encontrada.
                </div>
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                <h2 className="text-sm font-black text-slate-900">Como o ambiente é decidido</h2>
                <ul className="mt-3 space-y-2 text-xs text-slate-600">
                  <li className="rounded-xl bg-[#f9fbfe] p-2"><b>Organização de homologação</b>: dados de teste, separados dos reais.</li>
                  <li className="rounded-xl bg-[#f9fbfe] p-2"><b>Organização de produção</b>: os dados reais do escritório.</li>
                  <li className="rounded-xl bg-[#f9fbfe] p-2">O ambiente vem do vínculo da pessoa com a organização, nunca de um campo digitado.</li>
                </ul>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                <b>Trocar de organização troca o ambiente da sessão.</b> Ao abrir a ficha de outra organização, o cartão de acesso por área avisa e não consulta dados antes de você entrar na organização correta.
              </div>
            </div>

            {orgDrawerOpen && drawerCompany && (
              <div className="fixed inset-0 z-40">
                <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOrgDrawerOpen(false)} />
                <aside className={`absolute inset-y-0 right-0 flex w-full max-w-2xl flex-col border-l-4 bg-white shadow-2xl ${drawerCompany.is_demo ? 'border-amber-400' : 'border-[#e3e8f2]'}`}>
                  <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#e3e8f2] bg-[#f9fbfe] px-4 py-4 sm:px-6">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="break-words text-lg font-bold text-slate-900">{drawerCompany.name}</h2>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${drawerCompany.is_demo ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
                          {drawerCompany.is_demo ? 'Homologação' : 'Produção'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {drawerCompany.is_demo
                          ? 'Ambiente de homologação: dados de teste, separados dos reais.'
                          : 'Ambiente de produção: os dados reais do escritório.'}
                      </p>
                    </div>
                    <button onClick={() => setOrgDrawerOpen(false)} className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}><X size={20} /></button>
                  </div>

                  <div className="ij-tabbar flex shrink-0 gap-1 overflow-x-auto border-b border-[#e3e8f2] bg-white px-4 sm:px-6">
                    {([['pessoas', 'Pessoas'], ['areas', 'Áreas de atuação'], ['como', 'Como funciona']] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setOrgTab(id)}
                        aria-current={orgTab === id ? 'page' : undefined}
                        className={`min-h-[44px] shrink-0 border-b-2 px-3 py-2.5 text-xs font-bold md:min-h-0 transition-colors ${orgTab === id ? 'border-teal-600 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 space-y-4">
                    {orgTab === 'pessoas' && (<>
                    <div className="rounded-xl border border-[#e3e8f2] bg-[#f9fbfe] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Detalhes</div>
                        {canManageOrganizations && (
                        <BtnAcao
                          slug="members.manage"
                          onClick={() => openOfficeForm(drawerCompany)}
                          className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
                        >
                          <Pencil size={13} /> Editar organização
                        </BtnAcao>
                        )}
                      </div>
                      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                        <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Documento</dt><dd className="text-slate-800">{(drawerCompany as any).documento || '-'}</dd></div>
                        <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Cidade/UF</dt><dd className="text-slate-800">{[(drawerCompany as any).cidade, (drawerCompany as any).uf].filter(Boolean).join('/') || '-'}</dd></div>
                        <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Ambiente</dt><dd className="text-slate-800">{drawerCompany.is_demo ? 'Homologação' : 'Produção'}</dd></div>
                        <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Pessoas</dt><dd className="text-slate-800">{overview?.organizations.find(o => o.id === drawerCompany.id)?.members ?? drawerCompany.members ?? members.length}</dd></div>
                        <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Administradores</dt><dd className="text-slate-800">{overview?.organizations.find(o => o.id === drawerCompany.id)?.admins ?? '—'}</dd></div>
                        <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Áreas habilitadas</dt><dd className="text-slate-800">{overview?.organizations.find(o => o.id === drawerCompany.id)?.areas_enabled ?? '—'}</dd></div>
                      </dl>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setOrgTab('areas')}
                          className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
                        >
                          <Briefcase size={13} /> Áreas habilitadas
                        </button>
                        {drawerCompany.id !== activeOrganizationId ? (
                          <button
                            type="button"
                            onClick={() => void entrarNaOrganizacao(drawerCompany)}
                            className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
                          >
                            <Building2 size={13} /> Usar esta organização no sistema
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
                            <Check size={12} /> Você está usando esta organização agora
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#e3e8f2] bg-white p-4">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Configurações padrão / status</div>
                      <ul className="mt-2 space-y-1 text-xs text-slate-600">
                        <li>• Perfis e permissões: gerenciados por ambiente ({drawerCompany.is_demo ? 'homologação' : 'produção'}).</li>
                        <li>• Ao criar, dá para já deixar uma pessoa como administradora inicial.</li>
                        <li>• Cada organização enxerga só os próprios dados; produção e homologação não se misturam.</li>
                      </ul>
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-[#e3e8f2]">
                      <div className="flex flex-col gap-2 border-b border-[#eef2f9] bg-[#f9fbfe] p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <b className="text-sm text-slate-900">Pessoas nesta organização</b>
                          <p className="text-xs text-slate-500">{members.length} pessoa(s) com acesso aqui</p>
                        </div>
                        <BtnAcao slug="members.manage" onClick={openMemberPicker} className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}>
                          <UserPlus size={15} /> Adicionar pessoa
                        </BtnAcao>
                      </div>
                      <div className="divide-y divide-[#eef2f9]">
                        {members.map(m => (
                          <div key={m.user_id} className="flex flex-col gap-2 p-4 transition-colors hover:bg-[#f6faff] sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <p className="break-words font-semibold text-slate-900">{m.name}</p>
                              <p className="break-all text-xs text-slate-500">{m.email}</p>
                              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                                <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">{m.profile || 'Sem perfil definido'}</span>
                                {m.is_superadmin && <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-extrabold text-violet-700">Superadmin</span>}
                              </p>
                              <p className="mt-1 text-[11px] leading-snug text-slate-500">{resumirAcesso(m.keys, MODULOS_RESUMO).frase}</p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {m.is_superadmin && !user?.is_superadmin ? (
                                <span className="rounded-full border border-[#e3e8f2] bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">Superadmin</span>
                              ) : (
                                <>
                                  <BtnAcao slug="members.manage" onClick={() => void openWizard(m)} className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-blue-700 md:min-h-0 transition-colors hover:bg-blue-50">
                                    <Pencil size={14} /> Editar
                                  </BtnAcao>
                                  <BtnAcao slug="members.manage" onClick={() => void removeMember(m)} className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-red-600 md:min-h-0 transition-colors hover:bg-red-50">
                                    <X size={14} /> Revogar
                                  </BtnAcao>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                        {members.length === 0 && <p className="p-4 sm:p-6 text-center text-sm text-slate-500">Nenhuma pessoa nesta organização ainda.</p>}
                      </div>
                    </div>
                    </>)}

                    {orgTab === 'areas' && (
                      <div className="space-y-3">
                        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Áreas de atuação</div>
                          <p className="mt-2 text-sm text-slate-600">
                            Habilitar uma área aqui define o <b>teto desta organização</b>: se está desligada, ninguém recebe a área — nem por perfil, nem por exceção.
                          </p>
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <div className="min-w-0 rounded-xl border border-[#eef2f9] bg-[#f9fbfe] p-3">
                              <div className="text-xl sm:text-2xl font-black text-slate-900">{overview?.organizations.find(o => o.id === drawerCompany.id)?.areas_enabled ?? '—'}</div>
                              <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">áreas habilitadas</div>
                            </div>
                            <div className="rounded-xl border border-[#eef2f9] bg-[#f9fbfe] p-3">
                              <div className="text-xl sm:text-2xl font-black text-slate-900">{members.length}</div>
                              <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">pessoas nesta organização</div>
                            </div>
                          </div>
                          <p className="mt-2 text-[11px] text-slate-500">
                            Depois, na ficha de cada pessoa, você decide quem usa cada área: Herdar, Liberar ou Bloquear.
                          </p>
                        </div>
                        <AreasAtuacaoOrgTab organizationId={drawerCompany.id} />
                        <div className="rounded-2xl border border-[#e3e8f2] bg-[#f9fbfe] p-4 text-xs text-slate-600">
                          <b className="text-slate-800">Duas camadas:</b> a organização define o que existe; a pessoa define o que ela pode. Uma área liberada para a pessoa continua invisível se estiver desligada aqui.
                        </div>
                      </div>
                    )}

                    {orgTab === 'como' && (
                      <div className="space-y-3">
                        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                          <b className="text-sm text-slate-900">Organização é a pasta</b>
                          <p className="mt-1 text-xs text-slate-600">Produção e homologação nunca se misturam. A mesma pessoa pode ser administradora numa e assistente na outra.</p>
                        </div>
                        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                          <b className="text-sm text-slate-900">Pessoa é quem entra</b>
                          <p className="mt-1 text-xs text-slate-600">Um login só. A pessoa pode ter 1, 2, 3 ou mais acessos — um por organização, cada um com o próprio perfil.</p>
                        </div>
                        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                          <b className="text-sm text-slate-900">Acesso é a ficha dentro da pasta</b>
                          <p className="mt-1 text-xs text-slate-600">Perfil, áreas e módulos valem só ali. Nada se soma entre organizações: o que é permitido numa organização não vale na outra por causa disso.</p>
                        </div>
                        <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                          <b className="text-sm text-slate-900">O ambiente vem da organização</b>
                          <p className="mt-1 text-xs text-slate-600">Organização de homologação grava no ambiente de teste; organização de produção grava nos dados reais. Você não escolhe o ambiente na mão.</p>
                        </div>
                        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                          <b>Regra de ouro:</b> antes de editar, confira o endereço no topo do assistente: <b>Pessoa › Organização</b>. Se não é a organização certa, troque ali mesmo.
                        </div>
                      </div>
                    )}
                  </div>
                </aside>
              </div>
            )}
          </div>
          )
        })()}

        {tab === 'perfis' && !loading && (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-xl font-black tracking-tight text-slate-900">Perfis prontos</h2>
                <p className="text-sm text-slate-500">Um perfil pronto é o ponto de partida do que a pessoa pode fazer. Ajustes individuais são feitos na ficha de cada pessoa.</p>
                <p className="mt-1 text-xs text-slate-500">
                  {showAllEnvs
                    ? 'Mostrando perfis de todos os ambientes'
                    : `Mostrando perfis de ${ENV_LABEL[activeEnv]}`}
                  {' · '}{visibleProfiles.length} perfil(is)
                </p>
              </div>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600 md:min-h-0">
                <input
                  type="checkbox"
                  checked={showAllEnvs}
                  onChange={e => setShowAllEnvs(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                {activeEnv === 'production' ? 'Mostrar homologação' : 'Mostrar produção'}
              </label>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {visibleProfiles.map(p => (
                <div key={p.id} className="flex flex-col rounded-2xl border border-[#e3e8f2] bg-white p-3.5 transition-colors sm:p-4 hover:bg-[#f6faff]">
                  <div className="flex items-start justify-between gap-2">
                    <b className="text-sm text-slate-900">{p.name}</b>
                    <ShieldCheck size={16} className="shrink-0 text-blue-500" />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{p.description || '—'}</p>
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="rounded-full border border-[#e3e8f2] bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">{p.keys.length} permissões</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${envBadgeClass(p.environment)}`}>
                      {ENV_LABEL[p.environment] ?? p.environment}
                    </span>
                  </p>
                  {(() => {
                    const r = resumirAcesso(p.keys, MODULOS_RESUMO)
                    const comNivel = r.niveis.filter(n => n.nivel !== 'none')
                    const usos = members.filter(m => m.profile === p.name).length
                    return (
                      <>
                        <p className="mt-2 text-[11px] leading-snug text-slate-500" title={r.frase}>{r.frase}</p>
                        <details className="mt-1 text-[11px] text-slate-500">
                          <summary className="min-h-[44px] cursor-pointer py-2 font-bold text-slate-400 md:min-h-0 md:py-0">Ver módulos ({comNivel.length})</summary>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {comNivel.map(n => (
                              <span key={n.prefixo} className="rounded-full border border-[#e3e8f2] bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600">{n.rotulo} · {ROTULO_NIVEL[n.nivel]}</span>
                            ))}
                            {comNivel.length === 0 && <span className="text-[10px] text-slate-400">Nenhum módulo concedido.</span>}
                          </div>
                        </details>
                        <p className="mt-1 text-[10px] text-slate-400">Perfil é o ponto de partida; exceções são por pessoa.</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await openWizard()
                              set('profileId', p.id)
                              set('profileMode', 'new')
                              set('newProfileName', `${p.name} — cópia`)
                              set('newProfileDescription', p.description || '')
                              setStep(3)
                            }}
                            className="min-h-[44px] rounded-lg border border-[#e3e8f2] px-2 py-1 text-xs font-bold text-blue-700 md:min-h-0 transition-colors hover:bg-blue-50"
                          >
                            Duplicar
                          </button>
                          <button
                            type="button"
                            onClick={() => { setPerfilFilter(p.name); setTab('pessoas') }}
                            className="min-h-[44px] rounded-lg bg-[#f9fbfe] px-2 py-1 text-xs font-bold text-blue-700 md:min-h-0 transition-colors hover:bg-blue-50"
                          >
                            Ver {usos} membro(s)
                          </button>
                        </div>
                      </>
                    )
                  })()}
                </div>
              ))}
              {visibleProfiles.length === 0 && (
                <p className="rounded-xl border border-dashed border-[#e3e8f2] p-4 text-sm text-slate-500 md:col-span-3">
                  Nenhum perfil de {ENV_LABEL[activeEnv]} encontrado.
                </p>
              )}
            </div>
          </div>
        )}

        {tab === 'central' && !loading && (() => {
          const covStateClass = (s: CovState) => s === 'ok' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : s === 'warn' ? 'bg-amber-50 text-amber-700 border-amber-200' : s === 'bad' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-slate-50 text-slate-400 border-[#e3e8f2]'
          const covIcon = (s: CovState) => s === 'ok' ? '✓' : s === 'warn' ? '!' : s === 'bad' ? '×' : '—'
          const allActions = MODULES.flatMap(m => m.actions.map(a => ({ prefix: m.prefix, action: (a[1].split('.')[1] || 'read') as 'read'|'create'|'update'|'delete' })))
          const total = allActions.length
          const countLayer = (layer: 'ui'|'api'|'rls'|'test') => allActions.filter(a => (COVERAGE[a.prefix]?.actions?.[a.action]?.[layer] || 'warn') === 'ok').length
          const pct = (n: number) => total ? Math.round((n / total) * 100) : 0
          const blind = allActions.filter(a => {
            const c = COVERAGE[a.prefix]?.actions?.[a.action]
            return !c || c.ui === 'bad' || c.api === 'bad' || c.rls === 'bad'
          }).length
          const selected = MODULES.find(m => m.prefix === centralResource) || MODULES[0]
          const selectedCov = COVERAGE[selected.prefix]
          const impactModule = MODULES.find(m => m.prefix === impactPrefix) || MODULES[0]
          const impactActions = impactModule.actions.map(([label, key]) => ({ label, action: key.split('.')[1] as CrudAction }))
          const activeImpactAction = impactActions.some(a => a.action === impactAction) ? impactAction : impactActions[0].action
          const impactKey = `${impactModule.prefix}.${activeImpactAction}`
          const impactMember = members.find(m => m.user_id === (impactMemberId ?? members[0]?.user_id)) || members[0]
          const impactProfile = (impactMember?.role_id ? profiles.find(p => p.id === impactMember.role_id) : undefined)
            ?? (impactMember?.profile ? profiles.find(p => p.name === impactMember.profile) : undefined)
            ?? profiles.find(p => p.id === (impactProfileId ?? profiles[0]?.id))
            ?? profiles[0]
          const impactKeys = (() => {
            const base = new Set<string>(impactMember?.keys || impactProfile?.keys || [])
            impactMember?.overrides.forEach(o => { if (o.allow) base.add(o.key); else base.delete(o.key) })
            return Array.from(base)
          })()
          const hasImpactKey = impactKeys.includes(impactKey)
          const impactOverride = impactMember?.overrides.find(o => o.key === impactKey)
          const impactSameProfile = impactProfile ? members.filter(m => m.role_id === impactProfile.id) : []
          const impactMeta = MODULE_IMPACT[impactModule.prefix] || { entity: impactModule.label.toLowerCase(), readSurface: `a área de ${impactModule.label.toLowerCase()}` }
          const impactConsequences: string[] = []
          const granting = !hasImpactKey
          if (activeImpactAction === 'read') {
            impactConsequences.push(granting ? `Passa a ver ${impactMeta.readSurface}.` : `Some da interface ${impactMeta.readSurface}.`)
            impactConsequences.push(granting ? `Rotas e APIs de leitura de ${impactMeta.entity} passam a autorizar.` : `Rotas e APIs de leitura de ${impactMeta.entity} passam a negar acesso.`)
          } else if (activeImpactAction === 'create') {
            impactConsequences.push(granting ? `Passa a ver e usar o botão de cadastro/envio de ${impactMeta.entity}.` : `O botão de cadastro/envio de ${impactMeta.entity} some ou fica bloqueado.`)
            impactConsequences.push(granting ? `POST de ${impactMeta.entity} passa a ser aceito.` : `POST de ${impactMeta.entity} passa a retornar sem permissão.`)
          } else if (activeImpactAction === 'update') {
            impactConsequences.push(granting ? `Passa a ver e usar os botões de edição de ${impactMeta.entity}.` : `Os botões de editar/salvar de ${impactMeta.entity} somem ou ficam desabilitados.`)
            impactConsequences.push(granting ? `PATCH/PUT de ${impactMeta.entity} passa a ser aceito.` : `PATCH/PUT de ${impactMeta.entity} passa a ser negado.`)
          } else {
            impactConsequences.push(granting ? `Passa a ver e usar o botão de excluir/lixeira de ${impactMeta.entity}.` : `O botão de excluir/lixeira de ${impactMeta.entity} some.`)
            impactConsequences.push(granting ? `DELETE de ${impactMeta.entity} passa a ser aceito.` : `DELETE de ${impactMeta.entity} passa a ser negado.`)
          }
          if (!granting) {
            if (impactOverride?.allow) impactConsequences.push('Hoje o acesso vem de uma exceção individual (permitir). Remover exige editar o vínculo, não só o perfil.')
            else if (impactProfile?.keys.includes(impactKey)) impactConsequences.push('O acesso vem do perfil. A remoção vale para todos os colaboradores com esse perfil.')
          } else if (impactOverride && !impactOverride.allow) {
            impactConsequences.push('Hoje o acesso é negado por uma exceção individual. Adicionar exige editar o vínculo, não só o perfil.')
          }
          if (impactMeta.note) impactConsequences.push(impactMeta.note)
          const impactRls = COVERAGE[impactModule.prefix]?.actions?.[activeImpactAction]?.rls
          if (activeEnv === 'test') {
            impactConsequences.push(impactRls === 'ok'
              ? (granting ? 'Em Homologação, a policy de RLS também passa a liberar a ação no banco.' : 'Em Homologação, a policy de RLS também passa a bloquear a ação no banco.')
              : 'Em Homologação, a cobertura de RLS deste recurso ainda é parcial; o efeito principal é em UI/API.')
          }
          const impactSubjectName = impactMember?.name || impactProfile?.name || '—'
          const impactSubjectProfile = impactMember ? (impactProfile?.name || impactMember.profile || 'sem perfil definido') : 'perfil base'
          const impactStateLabel = impactOverride
            ? (impactOverride.allow ? 'Exceção: permitir' : 'Exceção: negar')
            : impactProfile?.keys.includes(impactKey) ? 'Herdado do perfil' : 'Sem acesso'

          return (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-black tracking-tight text-slate-900">Quem pode o quê</h2>
                <p className="mt-1 max-w-2xl text-sm text-slate-500">
                  Veja, módulo a módulo, o que cada perfil e cada pessoa podem ver e fazer — e o que muda se um acesso for ligado ou desligado.
                  O detalhe técnico fica recolhido no fim desta tela.
                </p>
              </div>
              <details className="rounded-2xl border border-dashed border-[#c9d6ee] bg-[#f9fbfe] p-4">
                <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-bold text-slate-700 md:min-h-0">Detalhe técnico (cobertura, ações de criar/editar/excluir, proteção no banco e códigos)</summary>
                <div className="mt-4 space-y-4 sm:space-y-5">
              <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-6">
                <div className="min-w-0 rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-4"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Módulos</div><div className="mt-1 text-xl sm:text-2xl font-black">{MODULES.length}</div><div className="text-xs text-slate-500">mapeados na matriz</div></div>
                <div className="min-w-0 rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-4"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Ações CRUD</div><div className="mt-1 text-xl sm:text-2xl font-black">{total}</div><div className="text-xs text-slate-500">permissões de ação</div></div>
                <div className="min-w-0 rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-4"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Cobertura UI</div><div className="mt-1 text-xl sm:text-2xl font-black">{pct(countLayer('ui'))}%</div><div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${pct(countLayer('ui'))}%` }} /></div></div>
                <div className="min-w-0 rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-4"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Cobertura API</div><div className="mt-1 text-xl sm:text-2xl font-black">{pct(countLayer('api'))}%</div><div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-blue-500" style={{ width: `${pct(countLayer('api'))}%` }} /></div></div>
                <div className="min-w-0 rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-4"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">RLS/Test</div><div className="mt-1 text-xl sm:text-2xl font-black">{pct(countLayer('rls'))}%</div><div className="text-xs text-slate-500">teste {pct(countLayer('test'))}%</div></div>
                <div className="min-w-0 rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-4"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Pontos cegos</div><div className="mt-1 text-xl sm:text-2xl font-black text-red-600">{blind}</div><div className="text-xs text-red-500">revisar cobertura</div></div>
              </div>

              <div className="grid gap-3 sm:gap-5 xl:grid-cols-[1.65fr,1fr]">
                <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white">
                  <div className="border-b border-slate-100 p-4">
                    <h3 className="font-bold text-slate-900">Matriz de cobertura por módulo</h3>
                    <p className="text-sm text-slate-500">Cada célula mostra o estado da ação. Legenda: UI/API/RLS/Teste resumidos por cor.</p>
                  </div>
                  {/* Celular/tablet: um cartão por módulo (a tabela de 920px só rolava de lado) */}
                  <div className="divide-y divide-[#eef2f9] lg:hidden">
                    {MODULES.map(m => {
                      const cov = COVERAGE[m.prefix]
                      const acoes = (['read', 'create', 'update', 'delete'] as const).map(action => {
                        const has = m.actions.some(([, k]) => k.endsWith(`.${action}`))
                        const c = cov?.actions?.[action]
                        const worst = !has ? 'na' : !c ? 'warn' : (['ui', 'api', 'rls', 'test'] as const).some(l => c[l] === 'bad') ? 'bad' : (['ui', 'api', 'rls', 'test'] as const).some(l => c[l] === 'warn') ? 'warn' : 'ok'
                        return { action, has, c, worst }
                      })
                      const validas = acoes.filter(a => a.has)
                      const worstOverall = validas.some(a => a.worst === 'bad') ? 'bad' : validas.some(a => a.worst === 'warn') ? 'warn' : 'ok'
                      const rotulos = { read: 'Ler', create: 'Criar', update: 'Editar', delete: 'Excluir' } as const
                      return (
                        <button
                          key={m.prefix}
                          type="button"
                          onClick={() => setCentralResource(m.prefix)}
                          aria-current={centralResource === m.prefix ? 'true' : undefined}
                          className={`block min-h-[44px] w-full p-3.5 text-left sm:p-4 transition-colors hover:bg-[#f6faff] ${centralResource === m.prefix ? 'bg-blue-50/50' : ''}`}
                        >
                          <span className="flex flex-wrap items-center justify-between gap-2">
                            <span className="min-w-0">
                              <span className="block break-words font-semibold text-slate-900">{m.label}</span>
                              <span className="ij-break block text-xs text-slate-400">{m.prefix}.* · {cov?.owner || 'base'}</span>
                            </span>
                            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${worstOverall === 'ok' ? 'bg-emerald-50 text-emerald-700' : worstOverall === 'warn' ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'}`}>{worstOverall === 'ok' ? 'Completo' : worstOverall === 'warn' ? 'Parcial / validar' : 'Risco'}</span>
                          </span>
                          <span className="mt-3 grid grid-cols-4 gap-1.5">
                            {acoes.map(({ action, c, worst }) => (
                              <span key={action} className="min-w-0 text-center">
                                <span className={`mx-auto grid h-9 w-9 place-items-center rounded-lg border text-xs font-bold ${covStateClass(worst as CovState)}`}>{covIcon(worst as CovState)}</span>
                                <span className="mt-1 block truncate text-[10px] font-semibold text-slate-500">{rotulos[action]}</span>
                                <span className="block text-[9px] text-slate-400">{c ? `${c.ui}/${c.api}/${c.rls}/${c.test}`.replaceAll('ok', '✓').replaceAll('warn', '!').replaceAll('bad', '×').replaceAll('na', '—') : '—'}</span>
                              </span>
                            ))}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <div className="ij-table-wrap syn-scroll hidden overflow-x-auto lg:block">
                    <table className="w-full min-w-[920px] text-sm">
                      <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-4 py-3 text-left">Módulo / recurso</th>
                          <th className="px-3 py-3 text-center">Ler</th>
                          <th className="px-3 py-3 text-center">Criar</th>
                          <th className="px-3 py-3 text-center">Editar</th>
                          <th className="px-3 py-3 text-center">Excluir</th>
                          <th className="px-3 py-3 text-left">Cobertura</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#eef2f9]">
                        {MODULES.map(m => {
                          const cov = COVERAGE[m.prefix]
                          const get = (action: 'read'|'create'|'update'|'delete') => cov?.actions?.[action]
                          const actionCell = (action: 'read'|'create'|'update'|'delete') => {
                            const has = m.actions.some(([, k]) => k.endsWith(`.${action}`))
                            if (!has) return <td className="px-3 py-3 text-center"><span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-bold ${covStateClass('na')}`}>—</span></td>
                            const c = get(action)
                            const worst = !c ? 'warn' : (['ui','api','rls','test'] as const).some(l => c[l] === 'bad') ? 'bad' : (['ui','api','rls','test'] as const).some(l => c[l] === 'warn') ? 'warn' : 'ok'
                            return (
                              <td className="px-3 py-3 text-center">
                                <div className={`mx-auto inline-flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-bold ${covStateClass(worst)}`}>{covIcon(worst)}</div>
                                <div className="mt-1 text-[10px] text-slate-400">{c ? `${c.ui}/${c.api}/${c.rls}/${c.test}`.replaceAll('ok','✓').replaceAll('warn','!').replaceAll('bad','×').replaceAll('na','—') : '! ! ! !'}</div>
                              </td>
                            )
                          }
                          const all = (['read','create','update','delete'] as const).filter(a => m.actions.some(([,k]) => k.endsWith(`.${a}`)))
                          const worstOverall = all.some(a => { const c = get(a); return c && (c.ui==='bad'||c.api==='bad'||c.rls==='bad'||c.test==='bad') }) ? 'bad' : all.some(a => { const c = get(a); return !c || c.ui==='warn'||c.api==='warn'||c.rls==='warn'||c.test==='warn' }) ? 'warn' : 'ok'
                          return (
                            <tr key={m.prefix} className={`cursor-pointer transition-colors hover:bg-[#f6faff] ${centralResource===m.prefix?'bg-blue-50/50':''}`} onClick={() => setCentralResource(m.prefix)}>
                              <td className="px-4 py-3"><div className="font-semibold text-slate-900">{m.label}</div><div className="text-xs text-slate-400">{m.prefix}.* · {cov?.owner || 'base'}</div></td>
                              {actionCell('read')}
                              {actionCell('create')}
                              {actionCell('update')}
                              {actionCell('delete')}
                              <td className="px-3 py-3"><span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${worstOverall==='ok'?'bg-emerald-50 text-emerald-700':worstOverall==='warn'?'bg-amber-50 text-amber-700':'bg-red-50 text-red-700'}`}>{worstOverall==='ok'?'Completo':worstOverall==='warn'?'Parcial / validar':'Risco'}</span></td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap gap-2 border-t border-slate-100 p-4 text-xs">
                    <span className={`rounded-full border px-2.5 py-1 ${covStateClass('ok')}`}>✓ coberto</span>
                    <span className={`rounded-full border px-2.5 py-1 ${covStateClass('warn')}`}>! parcial/validar</span>
                    <span className={`rounded-full border px-2.5 py-1 ${covStateClass('bad')}`}>× risco</span>
                    <span className={`rounded-full border px-2.5 py-1 ${covStateClass('na')}`}>— n/a</span>
                    <span className="self-center text-slate-400">Sublegenda na célula: UI / API / RLS / Teste</span>
                  </div>
                </div>

                <div className="space-y-4 sm:space-y-5">
                  <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-5">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Recurso selecionado</div>
                    <h3 className="mt-1 text-lg font-bold text-slate-900">{selected.label}</h3>
                    <p className="text-sm text-slate-500">{selected.prefix}.* · {selectedCov?.owner || 'base'}</p>
                    <p className="mt-3 text-sm text-slate-600">{selectedCov?.note || 'Sem nota de cobertura cadastrada.'}</p>
                    <div className="mt-4 space-y-2">
                      {selected.actions.map(([label, key]) => {
                        const action = key.split('.')[1] as 'read'|'create'|'update'|'delete'
                        const c = selectedCov?.actions?.[action]
                        const worst = !c ? 'warn' : (['ui','api','rls','test'] as const).some(l => c[l] === 'bad') ? 'bad' : (['ui','api','rls','test'] as const).some(l => c[l] === 'warn') ? 'warn' : 'ok'
                        return (
                          <div key={key} className="flex items-center justify-between rounded-xl border border-[#e3e8f2] bg-white p-3 transition-colors hover:bg-[#f6faff]">
                            <div>
                              <div className="text-sm font-semibold">{label}</div>
                              <div className="text-xs text-slate-400">{key}</div>
                            </div>
                            <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${covStateClass(worst)}`}>{worst==='ok'?'Coberto':worst==='warn'?'Validar':'Risco'}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#0f1b2e] p-3.5 sm:p-5 text-slate-100 shadow-[0_10px_30px_rgba(20,35,70,.18)]">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Simulador de impacto</div>
                        <h3 className="mt-1 text-lg font-bold">O que muda para esta pessoa?</h3>
                      </div>
                      <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${ACTION_LEVEL[activeImpactAction].className}`}>{ACTION_LEVEL[activeImpactAction].label}</span>
                    </div>

                    <div className="mt-4 grid gap-2">
                      <div>
                        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Colaborador simulado</div>
                        {members.length > 0 ? (
                          <select className="min-h-[44px] w-full min-w-0 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm md:min-h-0" value={impactMember?.user_id ?? ''} onChange={e => setImpactMemberId(Number(e.target.value))}>
                            {members.map(m => <option key={m.user_id} value={m.user_id} className="text-slate-900">{m.name} · {m.profile || 'sem perfil definido'}</option>)}
                          </select>
                        ) : (
                          <select className="min-h-[44px] w-full min-w-0 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm md:min-h-0" value={impactProfile?.id ?? ''} onChange={e => setImpactProfileId(Number(e.target.value))}>
                            {profiles.map(p => <option key={p.id} value={p.id} className="text-slate-900">{p.name} · {ENV_LABEL[p.environment] ?? p.environment}</option>)}
                          </select>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <select className="min-h-[44px] w-full min-w-0 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm md:min-h-0" value={impactModule.prefix} onChange={e => {
                          const next = MODULES.find(m => m.prefix === e.target.value)
                          if (!next) return
                          setImpactPrefix(next.prefix)
                          const nextActions = next.actions.map(([, k]) => k.split('.')[1] as CrudAction)
                          if (!nextActions.includes(impactAction) && nextActions[0]) setImpactAction(nextActions[0])
                        }}>
                          {MODULES.map(m => <option key={m.prefix} value={m.prefix} className="text-slate-900">{m.label}</option>)}
                        </select>
                        <select className="min-h-[44px] w-full min-w-0 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm md:min-h-0" value={activeImpactAction} onChange={e => setImpactAction(e.target.value as CrudAction)}>
                          {impactActions.map(a => <option key={a.action} value={a.action} className="text-slate-900">{ACTION_LABEL[a.action]} · {a.label}</option>)}
                        </select>
                      </div>
                    </div>

                    <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3 text-sm">
                      <div className="text-slate-400 text-xs">Mudança simulada</div>
                      <div className="mt-1 font-semibold">{granting ? 'Adicionar' : 'Remover'} <span className="text-amber-300">{impactKey}</span> em <span className="text-emerald-300">{impactSubjectName}</span></div>
                      <div className="mt-1 text-[11px] text-slate-400">{impactSubjectProfile} · {impactStateLabel} · {members.length > 0 ? 'aplicado ao vínculo do colaborador' : 'simulação por perfil'}</div>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3"><div className="text-slate-400">Colaboradores com este perfil</div><div className="mt-1 text-lg font-bold">{impactSameProfile.length}</div></div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3"><div className="text-slate-400">Chaves efetivas</div><div className="mt-1 text-lg font-bold">{impactKeys.length}</div></div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3"><div className="text-slate-400">Estado atual</div><div className={`mt-1 text-sm font-bold ${hasImpactKey ? 'text-emerald-300' : 'text-slate-300'}`}>{hasImpactKey ? 'Permitido' : 'Não permitido'}</div></div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3"><div className="text-slate-400">RLS em {ENV_LABEL[activeEnv] ?? activeEnv}</div><div className="mt-1 text-sm font-bold">{impactRls === 'ok' ? 'Aplicada' : impactRls === 'bad' ? 'Ausente' : 'Parcial'}</div></div>
                    </div>

                    <div className={`mt-4 rounded-xl border p-3 text-xs ${granting ? 'border-emerald-400/20 bg-emerald-500/10 text-emerald-200' : 'border-amber-400/20 bg-amber-500/10 text-amber-200'}`}>
                      <div className="font-semibold">{granting ? 'O que passa a funcionar' : 'O que deixa de funcionar'}</div>
                      <ul className="mt-2 space-y-1.5">
                        {impactConsequences.map(item => <li key={item} className="flex gap-1.5"><span className="mt-[3px] inline-block h-1 w-1 shrink-0 rounded-full bg-current" />{item}</li>)}
                      </ul>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2">
                      {impactMember ? (
                        <BtnAcao
                          slug="members.manage"
                          onClick={() => void openWizard(impactMember)}
                          variant="primary"
                        >
                          Editar acesso do colaborador
                        </BtnAcao>
                      ) : (
                        <div className="text-[11px] text-slate-400">Selecione um colaborador no simulador para editar o acesso individual.</div>
                      )}
                      <button
                        onClick={() => setTab('pessoas')}
                        className="min-h-[44px] rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 md:min-h-0 transition-colors hover:bg-white/10"
                      >
                        Ir para Usuários
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Quem tem acesso nesta organização</div>
                        <div className="text-sm font-semibold text-slate-900">{impactKey}</div>
                      </div>
                      <span className="text-[11px] text-slate-500">{members.filter(m => { const b=new Set<string>(m.keys||[]); m.overrides.forEach(o=>{if(o.allow)b.add(o.key); else b.delete(o.key)}); return b.has(impactKey)}).length}/{members.length}</span>
                    </div>
                    <div className="mt-3 max-h-64 overflow-auto divide-y divide-[#eef2f9]">
                      {members.map(m => {
                        const b = new Set<string>(m.keys || [])
                        m.overrides.forEach(o => { if (o.allow) b.add(o.key); else b.delete(o.key) })
                        const has = b.has(impactKey)
                        const ov = m.overrides.find(o => o.key === impactKey)
                        const status = ov ? (ov.allow ? 'Exceção: permitir' : 'Exceção: negar') : has ? 'Herdado do perfil' : 'Sem acesso'
                        return (
                          <div key={m.user_id} className="flex items-center justify-between gap-2 py-2">
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-slate-800">{m.name}</div>
                              <div className="truncate text-[11px] text-slate-500">{m.profile || 'sem perfil definido'}</div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${has ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{status}</span>
                              <BtnAcao slug="members.manage" onClick={() => void openWizard(m)} className="min-h-[44px] rounded-lg px-2 py-1 text-[11px] font-semibold text-blue-700 md:min-h-0 transition-colors hover:bg-blue-50">Ajustar</BtnAcao>
                            </div>
                          </div>
                        )
                      })}
                      {members.length === 0 && <p className="py-3 text-xs text-slate-500">Selecione uma organização na aba Organizações para ver membros.</p>}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 sm:p-5">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Comparação rápida de perfis</div>
                    <ul className="mt-3 divide-y divide-[#eef2f9] sm:hidden">
                      {MODULES.slice(0, 8).map(m => (
                        <li key={m.prefix} className="py-2.5">
                          <div className="text-xs font-semibold text-slate-700">{m.label}</div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {profiles.slice(0, 3).map(p => {
                              const keys = m.actions.map(([, k]) => k)
                              const has = keys.filter(k => p.keys.includes(k)).length
                              const all = has === keys.length && keys.length > 0
                              const any = has > 0
                              return (
                                <span key={p.id} className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-semibold ${all ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : any ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-400 border-[#e3e8f2]'}`}>
                                  <span className="min-w-0 truncate">{p.name}</span>
                                  <b>{all ? 'F' : any ? 'P' : '·'}</b>
                                </span>
                              )
                            })}
                          </div>
                        </li>
                      ))}
                    </ul>
                    <div className="ij-table-wrap syn-scroll mt-3 hidden overflow-x-auto sm:block">
                      <table className="w-full min-w-[320px] text-xs">
                        <thead className="bg-slate-50 text-[10px] uppercase text-slate-400"><tr><th className="py-2 text-left">Módulo</th>{profiles.slice(0,3).map(p => <th key={p.id} className="py-2">{p.name.slice(0,6)}.</th>)}</tr></thead>
                        <tbody className="divide-y divide-[#eef2f9]">
                          {MODULES.slice(0,8).map(m => (
                            <tr key={m.prefix}>
                              <td className="py-2 font-medium text-slate-700">{m.label}</td>
                              {profiles.slice(0,3).map(p => {
                                const keys = m.actions.map(([,k]) => k)
                                const has = keys.filter(k => p.keys.includes(k)).length
                                const all = has === keys.length && keys.length > 0
                                const any = has > 0
                                return <td key={p.id} className="py-2 text-center"><span className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border font-bold ${all ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : any ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-400 border-[#e3e8f2]'}`}>{all ? 'F' : any ? 'P' : '·'}</span></td>
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-2 text-[11px] text-slate-400">F = todas as ações do módulo · P = parcial · · = sem acesso</div>
                  </div>
                </div>
              </div>
                </div>
              </details>
            </div>
          )
        })()}

        {tab === 'catalogo' && !loading && (
          <div className="space-y-3">
            <div>
              <h2 className="text-xl font-black tracking-tight text-slate-900">Lista de acessos</h2>
              <p className="mt-1 max-w-2xl text-sm text-slate-500">
                Tudo o que pode ser liberado para uma pessoa, em linguagem simples. O código pequeno embaixo de cada item é só para conferência técnica.
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {permissions.map(p => (
                <div key={p.slug} className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_26px_-18px_rgba(20,35,70,.3)] transition hover:border-blue-200 hover:bg-[#f6faff]">
                  <p className="text-[13px] font-semibold leading-snug text-slate-800">{p.description || 'Acesso do sistema'}</p>
                  <p className="ij-break mt-1 font-mono text-[10px] text-slate-400">{p.slug}</p>
                </div>
              ))}
            </div>
            {permissions.length === 0 && (
              <p className="rounded-xl border border-dashed border-[#e3e8f2] bg-white p-4 sm:p-6 text-center text-sm text-slate-500">Nenhum acesso carregado.</p>
            )}
          </div>
        )}

        {tab === 'acesso' && !loading && (
          <div className="space-y-3">
            <div>
              <h2 className="text-xl font-black tracking-tight text-slate-900">Acesso antigo</h2>
              <p className="mt-1 max-w-2xl text-sm text-slate-500">
                O jeito anterior de liberar acessos, mantido para ninguém perder o que já tinha. Para o dia a dia, use Pessoas e Acessos.
              </p>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Estes 12 acessos antigos valem <b>somente na homologação</b> e são o mecanismo anterior à lista atual de acessos.
              Eles continuam aqui para você não perder o &ldquo;Definir acesso&rdquo; enquanto a transição não é concluída.
            </div>
            <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-semibold text-slate-600">Pessoa</label>
                <select
                  className="min-h-[44px] w-full min-w-0 max-w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-sm md:min-h-0 sm:w-auto"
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
                  className={BTN_PRIMARY + ' w-full sm:ml-auto sm:w-auto min-h-[44px] md:min-h-0'}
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
                      className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors md:min-h-0 ${
                        added ? 'border-blue-300 bg-blue-50' : removed ? 'border-red-300 bg-red-50' : on ? 'border-emerald-300 bg-emerald-50' : 'border-[#e3e8f2] bg-white hover:bg-[#f6faff]'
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

            <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <b className="text-sm">O que cada acesso antigo libera hoje</b>
                  <p className="text-[11px] text-slate-500">
                    Cada acesso antigo acende os acessos atuais correspondentes. Alguns acessos atuais não têm equivalente antigo.
                  </p>
                </div>
                <button
                  onClick={() => syncFromCrud(legacyCrudKeys)}
                  className={BTN_OUTLINE + ' w-full shrink-0 sm:w-auto min-h-[44px] md:min-h-0'}
                >
                  ↔ Atualizar a partir da lista atual
                </button>
              </div>
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                {Array.from(new Set(aliases.flatMap(a => [a.legacy_slug]))).map(legacy => {
                  const on = legacyKeys.includes(legacy)
                  const mapped = aliases.filter(a => a.legacy_slug === legacy).map(a => a.new_slug)
                  return (
                    <div key={legacy} className={`rounded-xl border p-2 text-xs transition-colors ${on ? 'border-emerald-300 bg-emerald-50' : 'border-[#e3e8f2] bg-white hover:bg-[#f6faff]'}`}>
                      <button onClick={() => toggleLegacyKey(legacy)} className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left font-semibold md:min-h-0">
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
                <b className="text-xs">Acessos atuais sem equivalente antigo</b>
                <div className="mt-2 flex flex-wrap gap-1">
                  {Array.from(new Set(aliases.map(a => a.new_slug)))
                    .filter(k => !aliases.some(a => a.new_slug === k && a.legacy_slug.startsWith('p')))
                    .map(k => (
                      <span key={k} className="rounded-full border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-semibold text-blue-700">novo · {k}</span>
                    ))}
                  {permissions
                    .filter(p => (p.slug.includes('.create') || p.slug.includes('.update') || p.slug.includes('.delete'))
                      && !aliases.some(a => a.new_slug === p.slug))
                    .map(p => (
                      <span key={p.slug} className="rounded-full border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-semibold text-blue-700">novo · {p.slug}</span>
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'areas' && !loading && (
          <>
            {(() => {
              const org = areasOrgFoco ? companies.find(c => c.id === areasOrgFoco) : null
              return org?.is_demo ? (
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900">
                  <span className="rounded-full border border-amber-400 bg-amber-200/60 px-2 py-0.5 uppercase tracking-wide">Homologação</span>
                  Áreas de {org.name}
                  {org.id !== activeOrganizationId && <span className="font-normal text-amber-800/80">· outro contexto: alterações exigem “Usar esta organização no sistema”.</span>}
                </div>
              ) : null
            })()}
            <AreasAtuacaoOrgTab organizationId={areasOrgFoco || undefined} />
          </>
        )}

        {tab === 'acessos' && !loading && (
          <div className="space-y-3">
            <AcessosPanel
              companies={companies}
              selectedCompany={selectedCompany}
              onSelectCompany={(id) => { setSelectedCompany(id); void loadMembers(id, { force: true }) }}
              members={members}
              profiles={profiles}
              initialMemberId={membroAcesso}
              onSelectPerson={setMembroAcesso}
              onReload={async () => {
                membersCache.current.delete(selectedCompany)
                await loadMembers(selectedCompany, { force: true })
                await load({ silent: true })
              }}
            />
            <details className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
              <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-bold text-slate-800 md:min-h-0">
                Áreas de atuação da pessoa selecionada
              </summary>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                Além do que a pessoa pode ver e mexer (acima), cada organização limita as áreas
                de atuação dela. Escolha a pessoa na lista de Pessoas e toque em “Gerenciar
                acessos”, ou selecione aqui pelo painel da organização.
              </p>
              {membroAcesso ? (
                <div className="mt-3">
                  <AcessoPorAreaCard
                    key={`${selectedCompany}:${membroAcesso}`}
                    userId={membroAcesso}
                    nome={members.find(m => m.user_id === membroAcesso)?.name}
                    organizationId={selectedCompany}
                    organizationNome={companies.find(c => c.id === selectedCompany)?.name}
                    activeOrganizationId={activeOrganizationId}
                  />
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">Nenhuma pessoa selecionada ainda.</p>
              )}
            </details>
          </div>
        )}

        {picker && (
          <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/60 p-0 sm:items-center sm:p-6">
            <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:max-h-[calc(100dvh-3rem)] sm:rounded-2xl border border-[#e3e8f2] bg-white shadow-2xl">
              <SynapseModalHeader
                title="Adicionar membro"
                description={`Escolha uma pessoa já cadastrada em ${companies.find(c => c.id === selectedCompany)?.name || 'uma organização'}.`}
                onClose={() => setPicker(false)}
              />
              <div className="shrink-0 border-b border-[#eef2f9] p-3 sm:p-4">
                <label htmlFor="member-picker-search" className={SYNAPSE_LABEL}>Buscar pessoa</label>
                <div className="flex items-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 transition focus-within:border-blue-400 focus-within:ring-4 focus-within:ring-blue-500/10">
                  <Search size={16} className="shrink-0 text-slate-400" />
                  <input
                    id="member-picker-search"
                    autoFocus
                    value={pickerSearch}
                    onChange={e => setPickerSearch(e.target.value)}
                    placeholder="Buscar por nome ou e-mail…"
                    className="w-full min-w-0 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400"
                  />
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-auto px-2 py-2 sm:px-4">
                {people
                  .filter(p => `${p.name} ${p.email}`.toLowerCase().includes(pickerSearch.toLowerCase()))
                  .filter(p => !members.some(m => m.user_id === p.id))
                  .map(p => (
                    <BtnAcao
                      slug="members.manage"
                      key={p.id}
                      onClick={() => void chooseExistingPerson(p)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-3 text-left transition-colors hover:bg-[#f6faff]"
                    >
                      <span className="min-w-0">
                        <b className="block break-words text-sm text-slate-900">{p.name}</b>
                        <span className="block break-all text-xs text-slate-500">{p.email}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[10px] font-bold text-blue-700">
                        Selecionar <ArrowRight size={12} />
                      </span>
                    </BtnAcao>
                  ))}
                {people.filter(p => `${p.name} ${p.email}`.toLowerCase().includes(pickerSearch.toLowerCase())).filter(p => !members.some(m => m.user_id === p.id)).length === 0 && (
                  <p className="px-3 py-4 sm:py-6 text-center text-sm text-slate-500">
                    Nenhuma pessoa disponível com esse filtro.
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-col gap-3 border-t border-[#e3e8f2] bg-[#f9fbfe] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
                <span className="text-xs text-slate-500">Um clique vincula a pessoa ao escritório. Perfil e permissões podem ser ajustados depois em Gerenciar.</span>
                <BtnAcao slug="members.manage" onClick={createNewPerson} className={BTN_OUTLINE + ' w-full shrink-0 justify-center whitespace-nowrap min-h-[44px] md:min-h-0 sm:w-auto'}>
                  <Plus size={15} /> Cadastrar nova pessoa
                </BtnAcao>
              </div>
            </div>
          </div>
        )}

        {onboardingOpen && canManageOrganizations && (
          <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/60 p-0 sm:items-center sm:p-6">
            <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl sm:max-h-[calc(100dvh-3rem)] sm:rounded-2xl border border-[#e3e8f2] bg-white shadow-2xl">
              <SynapseModalHeader
                title="Nova organização"
                description="Crie a organização e, se quiser, já deixe uma pessoa como administradora inicial."
                onClose={() => setOnboardingOpen(false)}
              />
              <div className="ij-tabbar flex shrink-0 gap-1 overflow-x-auto border-b border-[#e3e8f2] bg-[#f9fbfe] p-2">
                {['Organização', 'Administrador inicial', 'Confirmação'].map((label, i) => (
                  <div key={label} className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-center text-[11px] font-bold sm:flex-1 ${onboardingStep === i + 1 ? 'border-blue-200 bg-blue-50 text-blue-700' : onboardingStep > i + 1 ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-[#e3e8f2] bg-white text-slate-400'}`}>
                    {i + 1} · {label}
                  </div>
                ))}
              </div>
              <div className="min-h-0 flex-1 overflow-auto px-4 py-4 space-y-4 sm:px-6 sm:py-5">
                {onboardingStep === 1 && (
                  <>
                    <FormSection title="Identidade da organização" icon={Building2}>
                      <div>
                        <label className={SYNAPSE_LABEL} htmlFor="onboarding-name">Nome da organização</label>
                        <input id="onboarding-name" className={SYNAPSE_INPUT} value={onboardingForm.name} onChange={e => setOnboardingForm(p => ({ ...p, name: e.target.value }))} />
                      </div>
                      {(() => {
                        const qName = onboardingForm.name.trim().toLowerCase()
                        const qDoc = onboardingForm.documento.replace(/\D/g, '')
                        const dups = companies.filter(c => {
                          if (!qName && !qDoc) return false
                          const sameName = qName && c.name.trim().toLowerCase() === qName
                          const cDoc = String((c as any).documento || '').replace(/\D/g, '')
                          const sameDoc = qDoc.length >= 8 && cDoc && cDoc === qDoc
                          return sameName || sameDoc
                        })
                        if (!dups.length) return null
                        return (
                          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                            <b>Possível duplicidade:</b> já existe organização com nome/documento semelhante ({dups.map(d => d.name).join(', ')}). Confirme antes de criar.
                          </div>
                        )
                      })()}
<div>
                        <span className={SYNAPSE_LABEL}>Ambiente da organização</span>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <button type="button" aria-pressed={!onboardingForm.isDemo} onClick={() => setOnboardingForm(p => ({ ...p, isDemo: false }))} className={`rounded-2xl border p-3 text-left transition ${!onboardingForm.isDemo ? 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-500/20' : 'border-[#e3e8f2] bg-white hover:border-emerald-200'}`}>
                            <span className="block text-sm font-extrabold text-slate-900">Produção</span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">Os dados reais do escritório. É aqui que a equipe trabalha no dia a dia.</span>
                          </button>
                          <button type="button" aria-pressed={onboardingForm.isDemo} onClick={() => setOnboardingForm(p => ({ ...p, isDemo: true }))} className={`rounded-2xl border p-3 text-left transition ${onboardingForm.isDemo ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-500/20' : 'border-[#e3e8f2] bg-white hover:border-amber-200'}`}>
                            <span className="block text-sm font-extrabold text-slate-900">Homologação</span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">Ambiente de teste, com dados separados. Serve para treinar e experimentar sem tocar nos dados reais.</span>
                          </button>
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <label className={SYNAPSE_LABEL} htmlFor="onboarding-doc">CPF/CNPJ</label>
                          <input id="onboarding-doc" className={SYNAPSE_INPUT} value={onboardingForm.documento} onChange={e => setOnboardingForm(p => ({ ...p, documento: e.target.value }))} />
                        </div>
                        <div>
                          <label className={SYNAPSE_LABEL} htmlFor="onboarding-city">Cidade</label>
                          <input id="onboarding-city" className={SYNAPSE_INPUT} value={onboardingForm.cidade} onChange={e => setOnboardingForm(p => ({ ...p, cidade: e.target.value }))} />
                        </div>
                        <div>
                          <label className={SYNAPSE_LABEL} htmlFor="onboarding-uf">UF</label>
                          <input id="onboarding-uf" className={SYNAPSE_INPUT} maxLength={2} value={onboardingForm.uf} onChange={e => setOnboardingForm(p => ({ ...p, uf: e.target.value.toUpperCase() }))} />
                        </div>
                      </div>
                    </FormSection>
                    <div className="rounded-lg border border-[#e3e8f2] bg-slate-50 p-3 text-xs text-slate-600">
                      Ao criar, a pessoa escolhida entra como administradora inicial, com o perfil <b>Administrador</b> de {onboardingForm.isDemo ? 'homologação' : 'produção'}, quando ele existir.
                    </div>
                  </>
                )}
                {onboardingStep === 2 && (
                  <FormSection title="Administrador inicial" icon={Users}>
                    <p className="text-sm text-slate-600">Escolha uma pessoa já cadastrada para ser a administradora inicial da organização. Se preferir, pule esta etapa e crie a organização agora.</p>
                    <div>
                      <label className={SYNAPSE_LABEL} htmlFor="onboarding-admin">Usuário administrador</label>
                      <select
                        id="onboarding-admin"
                        className={SYNAPSE_INPUT}
                        value={onboardingForm.adminUserId ?? ''}
                        onChange={e => setOnboardingForm(p => ({ ...p, adminUserId: e.target.value ? Number(e.target.value) : null }))}
                      >
                        <option value="">Selecione...</option>
                        {people.map(p => (
                          <option key={p.id} value={p.id}>{p.name} ({p.email})</option>
                        ))}
                      </select>
                    </div>
                    <p className="text-xs text-slate-500">A pessoa entra na nova organização já com o perfil Administrador, quando ele existir neste ambiente.</p>
                  </FormSection>
                )}
                {onboardingStep === 3 && (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                      <div className="font-semibold">Organização criada</div>
                      <div className="mt-1 text-emerald-800">{onboardingResult?.message || 'Organização criada.'}</div>
                    </div>
                    <div className="text-xs text-slate-600">
                      <div><b>Organização:</b> {onboardingForm.name}</div>
                      <div><b>Ambiente:</b> {onboardingForm.isDemo ? 'Homologação' : 'Produção'}</div>
                      <div><b>Administrador inicial:</b> {people.find(p => p.id === onboardingForm.adminUserId)?.name || '-'}</div>
                    </div>
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-col gap-2 border-t border-[#e3e8f2] bg-[#f9fbfe] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <button onClick={() => setOnboardingOpen(false)} className={BTN_SECONDARY + ' min-h-[44px] md:min-h-0'}>Fechar</button>
                <div className="flex flex-wrap justify-end gap-2 [&_button]:flex-1 sm:[&_button]:flex-none">
                  {onboardingStep === 2 && (
                    <button onClick={() => setOnboardingStep(1)} className={BTN_SECONDARY + ' min-h-[44px] md:min-h-0'}>Voltar</button>
                  )}
                  {onboardingStep === 1 && (
                    <button onClick={() => { if (!onboardingForm.name.trim()) { toast.error('Informe o nome da organização.'); return; } setOnboardingStep(2); }} className={BTN_PRIMARY_FOOTER + ' min-h-[44px] md:min-h-0'}>
                      Continuar <ArrowRight size={15} />
                    </button>
                  )}
                  {onboardingStep === 2 && (
                    <>
                      <BtnAcao slug="members.manage" onClick={() => void saveOnboarding({ skipAdmin: true })} disabled={onboardingSaving} className={BTN_OUTLINE + ' w-full sm:w-auto min-h-[44px] md:min-h-0'}>
                        {onboardingSaving ? 'Criando...' : 'Criar sem administrador inicial'}
                      </BtnAcao>
                      <BtnAcao slug="members.manage" onClick={() => void saveOnboarding()} disabled={onboardingSaving} className={BTN_PRIMARY_FOOTER + ' min-h-[44px] md:min-h-0'}>
                        {onboardingSaving ? 'Salvando...' : 'Salvar'}
                      </BtnAcao>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {officeOpen && canManageOrganizations && (
          <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/60 p-0 sm:items-center sm:p-6">
            <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:max-h-[calc(100dvh-3rem)] sm:rounded-2xl border border-[#e3e8f2] bg-white shadow-2xl">
              <SynapseModalHeader
                title={officeEditingId ? 'Editar organização' : 'Nova organização'}
                description={officeEditingId
                  ? 'Altere o nome ou o ambiente desta organização. Não cria usuário nem vínculo.'
                  : 'Cadastre a organização. Depois você adiciona as pessoas em Membros.'}
                onClose={() => setOfficeOpen(false)}
              />
              <div className="min-h-0 flex-1 space-y-4 overflow-auto px-4 py-4 sm:px-6 sm:py-5">
                <FormSection title="Identidade da organização" icon={Building2}>
                  <div>
                    <label className={SYNAPSE_LABEL} htmlFor="office-name">Nome da organização</label>
                    <input
                      id="office-name"
                      autoFocus
                      className={SYNAPSE_INPUT}
                      value={officeName}
                      onChange={e => setOfficeName(e.target.value)}
                      placeholder="Ex.: Alcântara Advocacia"
                    />
                  </div>
                  {(() => {
                    const qName = officeName.trim().toLowerCase()
                    const qDoc = officeDocumento.replace(/\D/g, '')
                    const dups = companies.filter(c => {
                      if (c.id === officeEditingId) return false
                      if (!qName && !qDoc) return false
                      const sameName = qName && c.name.trim().toLowerCase() === qName
                      const cDoc = String((c as any).documento || '').replace(/\D/g, '')
                      const sameDoc = qDoc.length >= 8 && cDoc && cDoc === qDoc
                      return sameName || sameDoc
                    })
                    if (!dups.length) return null
                    return (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                        <b>Possível duplicidade:</b> já existe organização com nome/documento semelhante ({dups.map(d => d.name).join(', ')}).
                      </div>
                    )
                  })()}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-1">
                      <label className={SYNAPSE_LABEL} htmlFor="office-doc">CPF / CNPJ</label>
                      <input
                        id="office-doc"
                        className={SYNAPSE_INPUT}
                        value={officeDocumento}
                        onChange={e => setOfficeDocumento(e.target.value)}
                        placeholder="CPF ou CNPJ"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={SYNAPSE_LABEL} htmlFor="office-city">Cidade</label>
                      <input
                        id="office-city"
                        className={SYNAPSE_INPUT}
                        value={officeCidade}
                        onChange={e => setOfficeCidade(e.target.value)}
                        placeholder="Ex.: São Paulo"
                      />
                    </div>
                  </div>
                  <div>
                    <label className={SYNAPSE_LABEL} htmlFor="office-uf">UF</label>
                    <input
                      id="office-uf"
                      className={`${SYNAPSE_INPUT} sm:max-w-24`}
                      value={officeUf}
                      onChange={e => setOfficeUf(e.target.value.toUpperCase().slice(0, 2))}
                      placeholder="SP"
                      maxLength={2}
                    />
                  </div>
                </FormSection>
                <div>
                        <span className={SYNAPSE_LABEL}>Ambiente da organização</span>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <button type="button" aria-pressed={!officeDemo} onClick={() => setOfficeDemo(false)} className={`rounded-2xl border p-3 text-left transition ${!officeDemo ? 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-500/20' : 'border-[#e3e8f2] bg-white hover:border-emerald-200'}`}>
                            <span className="block text-sm font-extrabold text-slate-900">Produção</span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">Os dados reais do escritório. É aqui que a equipe trabalha no dia a dia.</span>
                          </button>
                          <button type="button" aria-pressed={officeDemo} onClick={() => setOfficeDemo(true)} className={`rounded-2xl border p-3 text-left transition ${officeDemo ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-500/20' : 'border-[#e3e8f2] bg-white hover:border-amber-200'}`}>
                            <span className="block text-sm font-extrabold text-slate-900">Homologação</span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">Ambiente de teste, com dados separados. Serve para treinar e experimentar sem tocar nos dados reais.</span>
                          </button>
                        </div>
                      </div>
                {officeEditingId && (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                    Alterar o ambiente de uma organização já existente muda o selo de ambiente exibido para as pessoas vinculadas.
                  </p>
                )}
              </div>
              <div className="sticky bottom-0 z-10 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
                <button onClick={() => setOfficeOpen(false)} className={BTN_SECONDARY + ' min-h-[44px] md:min-h-0'}>
                  <X size={16} />
                  Cancelar
                </button>
                <BtnAcao slug="members.manage" onClick={() => void saveOffice()} disabled={officeSaving} className={BTN_PRIMARY_FOOTER + ' min-h-[44px] md:min-h-0'}>
                  {officeSaving ? 'Salvando…' : 'Salvar'}
                </BtnAcao>
              </div>
            </div>
          </div>
        )}

        {ficha360 && (
          <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/60 p-0 sm:items-center sm:p-6">
            <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl sm:max-h-[calc(100dvh-3rem)] sm:rounded-2xl border border-[#e3e8f2] bg-white shadow-2xl">
              <SynapseModalHeader title={`Acessos de ${ficha360.name}`} onClose={() => setFicha360(null)} />
              <div className="min-h-0 flex-1 overflow-auto p-4 sm:p-6">
                <p className="text-sm text-slate-600">
                  Uma pessoa, várias organizações. Cada cartão abaixo é um acesso <b>independente</b> — editar um não muda os outros.
                </p>
                <div className="mt-4 grid gap-3">
                  {(ficha360.companies || []).map(org => (
                    <div key={org.id} className="rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_4px_14px_rgba(20,35,70,.04)]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-black ${org.is_demo ? 'bg-amber-100 text-amber-800' : 'bg-[#0b2b3c] text-emerald-100'}`}>
                            {org.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate font-bold text-slate-900">{org.name}</div>
                            <div className="text-[11px] text-slate-500">
                              {org.is_demo ? 'Homologação' : 'Produção'}{org.is_admin ? ' · administrador' : ''}
                            </div>
                          </div>
                        </div>
                        <span className="rounded-full border border-[#e3e8f2] bg-[#f9fbfe] px-2 py-0.5 text-[11px] font-bold text-slate-600">
                          {org.profile || 'Sem perfil'}
                        </span>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#eef2f9] pt-3">
                        <span className="text-[11px] text-slate-500">Perfil, áreas e módulos válidos só nesta organização.</span>
                        <button
                          type="button"
                          onClick={() => { const alvo = ficha360; setFicha360(null); void openWizard(alvo, org.id) }}
                          className="min-h-[44px] rounded-lg border border-[#e3e8f2] bg-white px-3 py-1.5 text-xs font-bold text-slate-700 md:min-h-0 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
                        >
                          Ajustar acesso
                        </button>
                      </div>
                    </div>
                  ))}
                  {(ficha360.companies || []).length === 0 && (
                    <p className="rounded-xl border border-dashed border-[#e3e8f2] p-4 text-sm text-slate-500">
                      Sem vínculo com nenhuma organização. Use o campo abaixo para convidar.
                    </p>
                  )}
                </div>
                {(() => {
                  const disponiveis = companies.filter(c => !(ficha360.companies || []).some(x => x.id === c.id))
                  return (
                    <div className="mt-5 rounded-2xl border border-[#e3e8f2] bg-[#f9fbfe] p-4">
                      <div className="text-sm font-bold text-slate-800">Adicionar a outra organização</div>
                      <p className="text-xs text-slate-500">A mesma pessoa pode ter 1, 2, 3 ou mais acessos. Cada um é configurado separadamente.</p>
                      {disponiveis.length ? (
                        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                          <select value={orgNova} onChange={e => setOrgNova(e.target.value)} className={SYNAPSE_INPUT}>
                            <option value="">Escolha a organização…</option>
                            {disponiveis.map(c => (
                              <option key={c.id} value={c.id}>{c.name} · {c.is_demo ? 'Homologação' : 'Produção'}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={!orgNova}
                            onClick={() => { const alvo = ficha360; const org = orgNova; setFicha360(null); convidarParaOrganizacao(alvo, org) }}
                            className={`${BTN_PRIMARY_FOOTER} min-h-[44px] md:min-h-0 disabled:cursor-not-allowed disabled:opacity-40`}
                          >
                            <Plus size={15} /> Abrir convite
                          </button>
                        </div>
                      ) : (
                        <p className="mt-2 rounded-xl border border-dashed border-[#e3e8f2] bg-white p-3 text-xs text-slate-500">
                          Esta pessoa já participa de todas as organizações que o seu acesso alcança. Para um novo acesso, um administrador precisa criar outra organização.
                        </p>
                      )}
                    </div>
                  )
                })()}
              </div>
              <div className="border-t border-[#e3e8f2] bg-[#f9fbfe] px-4 py-3 text-[11px] text-slate-500 sm:px-6">
                Dica: ajuste primeiro a organização em que a pessoa realmente trabalha e compare com as outras neste mesmo painel.
              </div>
            </div>
          </div>
        )}

        {confirmacao && (
          <div className="fixed inset-0 z-[60] flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/60 p-0 sm:items-center sm:p-6" role="alertdialog" aria-modal="true" aria-label={confirmacao.titulo}>
            <div className="max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl border border-[#e3e8f2] bg-white shadow-2xl sm:rounded-2xl">
              <SynapseModalHeader title={confirmacao.titulo} onClose={() => { if (!confirmando) setConfirmacao(null) }} />
              <p className="px-4 py-4 text-sm leading-relaxed text-slate-600 sm:px-6">{confirmacao.mensagem}</p>
              <div className="flex flex-col-reverse gap-2 border-t border-[#e3e8f2] bg-[#f9fbfe] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:px-6 sm:py-4 [&_button]:justify-center">
                <button type="button" disabled={confirmando} onClick={() => setConfirmacao(null)} className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0 disabled:cursor-not-allowed disabled:opacity-40`}>
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={confirmando}
                  onClick={async () => {
                    setConfirmando(true)
                    try {
                      await confirmacao.executar()
                      setConfirmacao(null)
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Não foi possível concluir.')
                    } finally {
                      setConfirmando(false)
                    }
                  }}
                  className={`${confirmacao.perigo ? 'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_10px_22px_-10px_rgba(220,38,38,.7)] transition hover:opacity-95 md:min-h-0' : BTN_PRIMARY_FOOTER + ' min-h-[44px] md:min-h-0'} disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  {confirmando ? 'Aguarde…' : confirmacao.confirmarLabel}
                </button>
              </div>
            </div>
          </div>
        )}

        {wizard && (
          <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/60 p-0 sm:items-center sm:p-6">
            <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl sm:max-h-[calc(100dvh-3rem)] sm:rounded-2xl border border-[#e3e8f2] bg-white shadow-2xl">
              <SynapseModalHeader
                title={editingMember ? `Gerenciar ${editingMember.name}` : 'Novo usuário — assistente'}
                onClose={() => setWizard(false)}
              />
              {editingMember && orgDoAssistente && (
                <div className="shrink-0 border-b border-white/10 bg-gradient-to-r from-[#0b2b3c] via-[#173f5f] to-[#0f4f52] px-4 py-3 text-white sm:px-6">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    <span className="text-sm font-semibold">{editingMember.name}</span>
                    <span className="text-white/40">›</span>
                    <span className="text-base font-black tracking-tight">{orgDoAssistente.name}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${orgDoAssistente.is_demo ? 'border-amber-300/40 bg-amber-300/15 text-amber-200' : 'border-emerald-300/40 bg-emerald-300/15 text-emerald-200'}`}>
                      {orgDoAssistente.is_demo ? 'Homologação' : 'Produção'}
                    </span>
                    {organizacoesDaPessoa.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-white/50">Acesso em</span>
                        {organizacoesDaPessoa.map(org => (
                          <button
                            key={org.id}
                            type="button"
                            onClick={() => void trocarOrganizacaoDaPessoa(org.id)}
                            aria-current={org.id === editingCompanyId ? 'true' : undefined}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors md:min-h-0 ${
                              org.id === editingCompanyId
                                ? 'border-white bg-white text-[#0b2b3c]'
                                : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${org.is_demo ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                            {org.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-white/70">
                    O que você ajustar aqui vale <b className="text-white">só para esta organização</b>. Perfil, áreas e permissões não se somam às outras.
                  </p>
                </div>
              )}
              <div className="ij-tabbar flex shrink-0 gap-1 overflow-x-auto border-b border-[#e3e8f2] bg-[#f9fbfe] p-2">
                {[
                  { label: 'Quem é', passos: [1] },
                  { label: 'Organização', passos: [2] },
                  { label: 'Perfil pronto', passos: [3] },
                  { label: 'Conferir e convidar', passos: [4] },
                ].map((grupo, i) => {
                  const ativo = grupoAtual === i + 1
                  const concluido = grupoAtual > i + 1
                  return (
                    <button
                      key={grupo.label}
                      type="button"
                      onClick={() => irParaGrupo(i + 1)}
                      aria-current={ativo ? 'step' : undefined}
                      className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-center text-[11px] font-bold transition-colors sm:flex-1 sm:px-3 md:min-h-0 ${
                        ativo ? 'border-blue-200 bg-blue-50 text-blue-700' : concluido ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-[#e3e8f2] bg-white text-slate-400'
                      }`}
                    >
                      {i + 1} · {grupo.label}
                    </button>
                  )
                })}
              </div>

              <div className="min-h-0 flex-1 overflow-auto px-4 py-4 sm:px-6 sm:py-5">
                {grupoAtual === 1 && (
                  <FormSection title="Identidade da pessoa" icon={UserPlus}>
                    <p className="text-sm text-slate-600">Identidade da pessoa. Isso cria o login — ainda não dá acesso a nenhum escritório.</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div>
                        <label className={SYNAPSE_LABEL} htmlFor="wizard-name">Nome completo</label>
                        <input id="wizard-name" name="name" autoComplete="off" className={SYNAPSE_INPUT} value={form.name} onChange={e => set('name', e.target.value)} />
                      </div>
                      <div>
                        <label className={SYNAPSE_LABEL} htmlFor="wizard-email">E-mail (login)</label>
                        <input id="wizard-email" name="username" type="email" autoComplete="username" className={SYNAPSE_INPUT} value={form.email} onChange={e => set('email', e.target.value)} />
                        {(() => {
                          const dup = emailDuplicado(form.email, people, form.personId)
                          return dup ? (
                            <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] font-semibold leading-relaxed text-amber-900">
                              Este e-mail já é de <b>{dup.name}</b>. Não crie outra conta: feche e use
                              “Gerenciar acessos” na lista de pessoas.
                            </p>
                          ) : null
                        })()}
                      </div>
                      <div>
                        <label className={SYNAPSE_LABEL} htmlFor="wizard-password">Senha {form.personId ? '(em branco = manter)' : ''}</label>
                        <form className="contents" onSubmit={e => e.preventDefault()}>
                          <div className="flex gap-2">
                            <input id="wizard-password" name="new-password" type="password" autoComplete="new-password" className={SYNAPSE_INPUT} value={form.password} onChange={e => set('password', e.target.value)} />
                            <button
                              type="button"
                              onClick={() => {
                                set('password', gerarSenhaForte())
                                toast.info('Senha forte gerada. Copie e entregue à pessoa por um canal seguro.')
                              }}
                              className="min-h-[44px] shrink-0 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold text-slate-600 md:min-h-0 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
                            >
                              Gerar
                            </button>
                          </div>
                        </form>
                        {form.password && (
                          <div className="mt-1.5" aria-live="polite">
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    forcaSenha(form.password).tone === 'bad' ? 'bg-red-500' : forcaSenha(form.password).tone === 'warn' ? 'bg-amber-500' : 'bg-emerald-500'
                                  }`}
                                  style={{ width: `${forcaSenha(form.password).pct}%` }}
                                />
                              </div>
                              <span className="shrink-0 text-[11px] font-bold text-slate-600">Força: {forcaSenha(form.password).label}</span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-400">Mínimo de 12 caracteres, com maiúscula, minúscula, número e símbolo.</p>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#e3e8f2] bg-slate-50 p-3">
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                        <label className={SYNAPSE_LABEL} htmlFor="wizard-expiration">Data de Expiração de Acesso</label>
                        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 md:min-h-0">
                          <input type="checkbox" className="h-5 w-5 shrink-0 accent-blue-600" checked={form.neverExpires} onChange={e => set('neverExpires', e.target.checked)} />
                          <span className="text-xs font-medium text-slate-500">Sem validade (não vence)</span>
                        </label>
                      </div>
                      <input
                        id="wizard-expiration"
                        type="date"
                        disabled={form.neverExpires}
                        className={SYNAPSE_INPUT}
                        value={form.expiration_date || ''}
                        onChange={e => set('expiration_date', e.target.value)}
                      />
                      {!form.neverExpires && (
                        <p className="mt-1 text-xs text-slate-400">Após esta data, o usuário não conseguirá mais fazer login.</p>
                      )}
                    </div>
                    <div className="rounded-lg border border-[#e3e8f2] bg-slate-50 p-3">
                      <div className="grid gap-3 md:grid-cols-2">
                        <div>
                          <label className={SYNAPSE_LABEL} htmlFor="wizard-max-sessions">Sessões simultâneas</label>
                          <input
                            id="wizard-max-sessions"
                            type="number"
                            min={1}
                            max={100}
                            disabled={!user?.is_superadmin}
                            className={SYNAPSE_INPUT}
                            value={form.maxSessions}
                            onChange={e => set('maxSessions', Math.max(1, Number(e.target.value) || 1))}
                          />
                        </div>
                        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 self-end text-sm text-slate-600 md:min-h-0 md:pb-2.5">
                          <input
                            type="checkbox"
                            className="accent-blue-600"
                            disabled={!user?.is_superadmin}
                            checked={form.sharedAccount}
                            onChange={e => set('sharedAccount', e.target.checked)}
                          />
                          Conta compartilhada
                        </label>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        Pessoas vinculadas a uma organização de homologação já recebem limite de sessões e travas de conta compartilhada automaticamente.
                      </p>
                    </div>
                  </FormSection>
                )}

                {grupoAtual === 2 && (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-600">Escolha uma organização existente ou crie uma nova aqui mesmo.</p>
                    {editingMember ? (
                      <div className="rounded-lg border border-[#e3e8f2] bg-slate-50 p-3">
                        <p className="text-xs font-semibold text-slate-500">Organização do vínculo</p>
                        <p className="break-words text-sm font-semibold">
                          {companies.find(c => c.id === (editingCompanyId || form.companyId))?.name || '—'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Para mover a pessoa de organização, revogue o vínculo aqui e adicione-a na outra organização.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-2">
                          <button onClick={() => set('companyMode', 'existing')} className={`min-h-[44px] flex-1 rounded-lg border px-3 py-2 text-sm md:min-h-0 sm:flex-none sm:px-4 ${form.companyMode === 'existing' ? 'border-emerald-500 bg-emerald-50' : 'border-[#e3e8f2]'}`}>Organização existente</button>
                          {canManageOrganizations && (
                          <button onClick={() => set('companyMode', 'new')} className={`min-h-[44px] flex-1 rounded-lg border px-3 py-2 text-sm md:min-h-0 sm:flex-none sm:px-4 ${form.companyMode === 'new' ? 'border-emerald-500 bg-emerald-50' : 'border-[#e3e8f2]'}`}>+ Criar organização</button>
                          )}
                        </div>
                        {form.companyMode === 'existing' ? (
                          <select className={SYNAPSE_INPUT} value={form.companyId} onChange={e => set('companyId', e.target.value)}>
                            {companies.map(c => <option key={c.id} value={c.id}>{c.name}{c.is_demo ? ' (homologação)' : ''}</option>)}
                          </select>
                        ) : null}
                        {!editingMember && (() => {
                          const jaMembro = new Set(
                            (form.personId
                              ? people.find(p => Number(p.id) === Number(form.personId))?.companies?.map(c => c.id)
                              : []) || []
                          )
                          const opcoes = companies.filter(c => c.id !== form.companyId && !jaMembro.has(c.id))
                          if (!opcoes.length) return null
                          return (
                            <div className="mt-3 rounded-xl border border-[#e3e8f2] bg-white p-3">
                              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Também adicionar a</p>
                              <p className="text-[11px] text-slate-500">Marque outras organizações para convidar a mesma pessoa de uma vez. Cada uma recebe um perfil próprio.</p>
                              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                {opcoes.map(c => {
                                  const on = loteOrgs.includes(c.id)
                                  return (
                                    <label key={c.id} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors md:min-h-0 ${on ? 'border-teal-500 bg-teal-50 text-teal-800' : 'border-[#e3e8f2] text-slate-600 hover:bg-[#f6faff]'}`}>
                                      <input type="checkbox" checked={on} onChange={() => alternarLote(c.id, form.profileId)} />
                                      <span className="min-w-0 truncate">{c.name}</span>
                                      <span className={`ml-auto rounded-full px-1.5 py-0.5 text-[9px] font-bold ${c.is_demo ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>{c.is_demo ? 'Homologação' : 'Produção'}</span>
                                    </label>
                                  )
                                })}
                              </div>
                            </div>
                          )
                        })()}
                      </>
                    )}
                    {form.companyMode === 'existing' && (() => {
                      const chosen = companies.find(c => c.id === form.companyId)
                      const shouldRestrict = Boolean(chosen?.is_demo) || form.newCompanyDemo
                      return (
                        <div className={`mt-3 rounded-lg border p-3 text-xs ${shouldRestrict ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-[#e3e8f2] bg-slate-50 text-slate-600'}`}>
                          <p>
                            O acesso a ambiente segue a organização vinculada:{' '}
                            <b>{shouldRestrict ? 'Homologação' : 'Produção'}</b>
                            {shouldRestrict ? ' (ambiente de teste)' : ''}.
                          </p>
                          {shouldRestrict && (
                            <p className="mt-2 font-semibold">
                              Organização de homologação: o acesso à base de produção foi bloqueado automaticamente.
                            </p>
                          )}
                        </div>
                      )
                    })()}
                    {form.companyMode === 'new' && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className={SYNAPSE_LABEL}>Nome da organização
                          <input className={SYNAPSE_INPUT} value={form.newCompanyName} onChange={e => set('newCompanyName', e.target.value)} />
                        </label>
                        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm md:min-h-0 sm:items-end sm:pb-2">
                          <input type="checkbox" checked={form.newCompanyDemo} onChange={e => set('newCompanyDemo', e.target.checked)} />
                          É homologação (ambiente de teste)
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {grupoAtual === 3 && (
                  <div className="space-y-4">
                    <div>
                      <p className="text-sm text-slate-600">
                        Escolha um <b>perfil pronto</b>: ele já vem com o conjunto certo de acessos para cada função.
                        Se precisar de um ajuste fino, ele fica recolhido em &ldquo;Ajuste avançado&rdquo;, logo abaixo.
                      </p>
                      {(() => {
                        const company = companies.find(c => c.id === form.companyId)
                        const companyEnv = form.companyMode === 'new' ? (form.newCompanyDemo ? 'test' : 'production') : (company?.is_demo ? 'test' : 'production')
                        const doAmbiente = profiles.filter(p => p.environment === companyEnv)
                        const opcoes = doAmbiente.length ? doAmbiente : profileOptions
                        const comAtual = form.profileId && !opcoes.some(p => p.id === form.profileId)
                          ? [...opcoes, ...profiles.filter(p => p.id === form.profileId)]
                          : opcoes
                        return (
                          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {comAtual.map(perfil => {
                              const ativo = form.profileMode === 'existing' && form.profileId === perfil.id
                              return (
                                <button
                                  key={perfil.id}
                                  type="button"
                                  aria-pressed={ativo}
                                  onClick={() => { set('profileMode', 'existing'); set('profileId', perfil.id); setAllow([]); setDeny([]) }}
                                  className={`rounded-2xl border p-4 text-left shadow-[0_10px_26px_-18px_rgba(20,35,70,.35)] transition hover:-translate-y-0.5 ${ativo ? 'border-blue-400 bg-blue-50/60 ring-2 ring-blue-500/25' : 'border-[#e3e8f2] bg-white hover:border-blue-200 hover:bg-[#f6faff]'}`}
                                >
                                  <span className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-extrabold text-slate-900">{perfil.name}</span>
                                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${ativo ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white' : 'bg-slate-100 text-slate-500'}`}>{ativo ? 'Escolhido' : 'Escolher'}</span>
                                  </span>
                                  <span className="mt-1.5 block text-xs leading-relaxed text-slate-600">{resumirAcesso(perfil.keys, MODULOS_RESUMO).frase}</span>
                                  {perfil.description && <span className="mt-1 block text-[11px] leading-snug text-slate-400">{perfil.description}</span>}
                                  <span className={`mt-2 inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${envBadgeClass(perfil.environment)}`}>{ENV_LABEL[perfil.environment] ?? perfil.environment}</span>
                                </button>
                              )
                            })}
                            {comAtual.length === 0 && (
                              <p className="rounded-xl border border-dashed border-[#e3e8f2] p-4 text-sm text-slate-500 sm:col-span-2">
                                Nenhum perfil pronto neste ambiente ainda. Crie um perfil novo abaixo.
                              </p>
                            )}
                          </div>
                        )
                      })()}
                      <div className="mt-3">
                        {form.profileMode === 'new' ? (
                          <div className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4">
                            <div className="grid gap-3 md:grid-cols-2">
                              <label className={SYNAPSE_LABEL}>Nome do perfil novo
                                <input className={SYNAPSE_INPUT} value={form.newProfileName} onChange={e => set('newProfileName', e.target.value)} placeholder="Ex.: Coordenador" />
                              </label>
                              <label className={SYNAPSE_LABEL}>Descrição
                                <input className={SYNAPSE_INPUT} value={form.newProfileDescription} onChange={e => set('newProfileDescription', e.target.value)} placeholder="Para quem é este perfil" />
                              </label>
                            </div>
                            <p className="mt-2 text-[11px] text-slate-500">Depois abra &ldquo;Ajuste avançado&rdquo; e escolha o que este perfil pode fazer.</p>
                            <button type="button" onClick={() => set('profileMode', 'existing')} className="mt-2 inline-flex min-h-[44px] items-center text-xs font-bold text-blue-700 underline md:min-h-0">Voltar aos perfis prontos</button>
                          </div>
                        ) : (
                          <button type="button" onClick={() => set('profileMode', 'new')} className="inline-flex min-h-[44px] items-center text-xs font-bold text-blue-700 underline md:min-h-0">
                            + Criar um perfil novo em vez de usar um pronto
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {grupoAtual === 3 && (
                  <details className="rounded-2xl border border-dashed border-[#c9d6ee] bg-[#f9fbfe] p-4">
                    <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-bold text-slate-700 md:min-h-0">
                      Ajuste avançado <span className="font-semibold text-slate-400">(só se o perfil pronto não bastar)</span>
                    </summary>
                    <div className="mt-4 space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm text-slate-600">Ajuste por pacote no modo simples, ou ação por ação no modo avançado. Isso vale só para esta pessoa, nesta organização.</p>
                        <p className="text-xs text-slate-500">Perfil escolhido: <b className="text-slate-700">{selectedProfile?.name || (form.profileMode === 'new' ? form.newProfileName || 'Perfil novo' : 'Nenhum ainda')}</b></p>
                      </div>
                      <div className="flex w-full rounded-xl bg-slate-100 p-1 text-sm font-semibold sm:inline-flex sm:w-auto">
                        <button type="button" onClick={() => setPermMode('simple')} className={`min-h-[44px] flex-1 rounded-lg px-3 py-2 md:min-h-0 sm:flex-none ${permMode === 'simple' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>Modo simples</button>
                        <button type="button" onClick={() => setPermMode('advanced')} className={`min-h-[44px] flex-1 rounded-lg px-3 py-2 md:min-h-0 sm:flex-none ${permMode === 'advanced' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>Modo avançado</button>
                      </div>
                    </div>

                    {permMode === 'simple' && (
                      <div className="space-y-3">
                        {SIMPLE_PACKAGES.map(pkg => {
                          const level = packageLevel(pkg)
                          const opts: Array<{ id: SimpleLevel; label: string }> = [
                            { id: 'none', label: 'Não vê' },
                            { id: 'read', label: 'Só vê' },
                            { id: 'operate', label: 'Pode mexer' },
                            { id: 'manage', label: 'Pode mexer e excluir' },
                          ]
                          return (
                            <div key={pkg.id} className="grid gap-3 rounded-xl border border-[#e3e8f2] bg-white p-4 transition-colors hover:bg-[#f6faff] md:grid-cols-[1fr,auto] md:items-center">
                              <div>
                                <div className="font-semibold text-slate-900">{pkg.label}</div>
                                <div className="text-xs text-slate-500">{pkg.description}</div>
                              </div>
                              <div className="grid grid-cols-3 gap-2 md:flex md:flex-wrap">
                                {level === 'personalizado' && (
                              <span className="col-span-3 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-center text-sm font-semibold text-violet-700 md:col-span-1 md:min-h-0">
                                Personalizado
                              </span>
                            )}
                            {opts.map(opt => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => applyPackageLevel(pkg, opt.id)}
                                    className={`min-h-[44px] rounded-xl px-2 py-2 text-[13px] font-semibold transition-colors md:min-h-0 sm:px-3 sm:text-sm ${level === opt.id ? (opt.id === 'none' ? 'bg-slate-800 text-white' : 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-sm') : 'border border-[#e3e8f2] bg-white text-slate-600 hover:bg-[#f6faff] hover:text-blue-700'}`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )
                        })}
                        <div className="rounded-xl border border-[#e3e8f2] bg-[#f9fbfe] p-3 text-sm text-slate-600">
                          <b className="text-slate-800">Precisa de exceção?</b> Use o <button type="button" onClick={() => setPermMode('advanced')} className="font-semibold text-blue-700 underline">modo avançado</button> para permitir/negar uma ação específica (ex.: pode editar, mas não excluir).
                        </div>
                      </div>
                    )}

                    {permMode === 'advanced' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap gap-2 text-xs">
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#e3e8f2] bg-slate-50 px-2.5 py-1 text-slate-500"><span className="inline-block h-2 w-2 rounded-full bg-slate-300" /> Sem acesso</span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-700"><span className="inline-block h-2 w-2 rounded-full bg-emerald-500" /> Herdado do perfil</span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-blue-700"><span className="inline-block h-2 w-2 rounded-full bg-blue-500" /> Exceção: permitir</span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-red-700"><span className="inline-block h-2 w-2 rounded-full bg-red-500" /> Exceção: negar</span>
                          <span className="self-center text-slate-400">Clique: efetivo → negar → limpar → permitir. Botão direito: negar.</span>
                        </div>
                        {/* Celular/tablet: um cartão por módulo, ações em grade de toque */}
                        <div className="space-y-2 lg:hidden">
                          {MODULES.map(m => (
                            <div key={m.prefix} className="rounded-xl border border-[#e3e8f2] bg-white p-3">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <b className="text-sm text-slate-800">{m.label}</b>
                                <span className="ij-break text-[10px] text-slate-400">{m.prefix}</span>
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-slate-600">{moduleEffect(m)}</p>
                              <div className="mt-2 grid grid-cols-2 gap-1.5">
                                {m.actions.map(([label, key]) => {
                                  const inBase = baseKeys.has(key)
                                  const granted = allow.includes(key)
                                  const denied = deny.includes(key)
                                  const effective = (inBase || granted) && !denied
                                  const stateLabel = denied ? 'Exceção: negar' : granted ? 'Exceção: permitir' : effective ? 'Herdado do perfil' : 'Sem acesso'
                                  return (
                                    <button
                                      key={key}
                                      type="button"
                                      onClick={() => cycleKey(key)}
                                      onContextMenu={e => { e.preventDefault(); cycleKey(key, 'deny') }}
                                      title={`${label} · ${stateLabel}`}
                                      aria-label={`${m.label} · ${label}: ${stateLabel}. Toque para alternar.`}
                                      className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-bold transition ${
                                        denied ? 'border-red-200 bg-red-50 text-red-600'
                                        : granted ? 'border-blue-200 bg-blue-50 text-blue-600'
                                        : effective ? 'border-emerald-200 bg-emerald-50 text-emerald-600'
                                        : 'border-[#e3e8f2] bg-slate-50 text-slate-400'
                                      }`}
                                    >
                                      <span className="shrink-0">{denied ? <X size={14} /> : effective ? <Check size={14} /> : '·'}</span>
                                      <span className="min-w-0">
                                        <span className="block truncate">{label}</span>
                                        <span className="block truncate text-[10px] font-semibold opacity-80">{stateLabel}</span>
                                      </span>
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="ij-table-wrap syn-scroll -mx-1 hidden overflow-x-auto px-1 lg:block">
                          <table className="w-full min-w-[760px] text-xs">
                            <thead className="text-[10px] uppercase text-slate-500">
                              <tr><th className="p-2 text-left">Módulo</th>{['Visualizar', 'Cadastrar', 'Editar', 'Excluir'].map(a => <th key={a} className="p-2 text-center">{a}</th>)}<th className="p-2 text-left">Efeito</th></tr>
                            </thead>
                            <tbody>
                              {MODULES.map(m => (
                                <tr key={m.prefix} className="border-t border-slate-100 align-top">
                                  <td className="whitespace-nowrap p-2 font-semibold text-slate-800">{m.label}<div className="text-[10px] font-normal text-slate-400">{m.prefix}</div></td>
                                  {[0, 1, 2, 3].map(i => {
                                    const entry = m.actions[i]
                                    if (!entry) return <td key={i} className="p-2 text-center text-slate-300">—</td>
                                    const [label, key] = entry
                                    const inBase = baseKeys.has(key)
                                    const granted = allow.includes(key)
                                    const denied = deny.includes(key)
                                    const effective = (inBase || granted) && !denied
                                    const stateLabel = denied ? 'Exceção: negar' : granted ? 'Exceção: permitir' : effective ? 'Herdado do perfil' : 'Sem acesso'
                                    return (
                                      <td key={i} className="p-2 text-center">
                                        <button
                                          type="button"
                                          onClick={() => cycleKey(key)}
                                          onContextMenu={e => { e.preventDefault(); cycleKey(key, 'deny') }}
                                          title={`${label} · ${stateLabel}`}
                                          className={`inline-flex h-11 w-11 items-center justify-center rounded-lg border font-bold transition md:h-7 md:w-7 ${
                                            denied ? 'border-red-200 bg-red-50 text-red-600'
                                            : granted ? 'border-blue-200 bg-blue-50 text-blue-600'
                                            : effective ? 'border-emerald-200 bg-emerald-50 text-emerald-600'
                                            : 'border-[#e3e8f2] bg-slate-50 text-slate-400'
                                          }`}
                                        >{denied ? <X size={13} /> : effective ? <Check size={13} /> : '·'}</button>
                                      </td>
                                    )
                                  })}
                                  <td className="p-2 text-xs text-slate-600 min-w-[220px]">{moduleEffect(m)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {consistencyWarnings.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 rounded-lg bg-amber-100 p-1.5 text-amber-700"><AlertTriangle size={16} /></div>
                          <div className="flex-1">
                            <div className="text-sm font-semibold text-amber-900">Avisos de consistência</div>
                            <div className="mt-2 space-y-2">
                              {consistencyWarnings.map(w => (
                                <div key={w.id} className="flex flex-col gap-1 text-xs text-amber-900/90 sm:flex-row sm:items-center sm:justify-between">
                                  <span>{w.text}</span>
                                  {w.fix && w.fixLabel && <button type="button" onClick={w.fix} className="inline-flex min-h-[44px] shrink-0 items-center font-semibold text-amber-800 underline md:min-h-0">{w.fixLabel}</button>}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                    {editingMember && (
                      <AcessoPorAreaCard key={`${editingCompanyId}:${editingMember.user_id}`} userId={editingMember.user_id} nome={editingMember.name} organizationId={editingCompanyId} organizationNome={companies.find(c => c.id === editingCompanyId)?.name} activeOrganizationId={activeOrganizationId} />
                    )}
                    {!editingMember && loteOrgs.length > 0 && (
                      <div className="rounded-2xl border border-teal-200 bg-white p-4">
                        <h3 className="text-sm font-semibold text-slate-900">Também entrará em {loteOrgs.length} organização(ões)</h3>
                        <p className="mt-1 text-xs text-slate-500">As permissões finas são as definidas acima. Escolha o perfil de cada organização; ajustes finos depois pela ficha 360.</p>
                        <div className="mt-3 space-y-2">
                          {loteOrgs.map(id => {
                            const org = companies.find(c => c.id === id)
                            const ambiente = org?.is_demo ? 'test' : 'production'
                            return (
                              <div key={id} className="flex flex-col gap-2 rounded-xl border border-[#eef2f9] p-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="min-w-0">
                                  <b className="text-sm text-slate-800">{org?.name || id}</b>
                                  <div className="text-[11px] text-slate-500">{org?.is_demo ? 'Homologação' : 'Produção'}</div>
                                </div>
                                <select
                                  aria-label={`Perfil em ${org?.name || id}`}
                                  className={`${SYNAPSE_INPUT} sm:max-w-[16rem]`}
                                  value={lotePerfis[id] ?? ''}
                                  onChange={e => setLotePerfis(prev => ({ ...prev, [id]: e.target.value ? Number(e.target.value) : null }))}
                                >
                                  <option value="">Mesmo perfil da principal</option>
                                  {profiles.filter(p => p.environment === ambiente).map(p => (
                                    <option key={p.id} value={p.id}>{p.name}</option>
                                  ))}
                                </select>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}
                    </div>
                  </details>
                )}
                {grupoAtual === 4 && (() => {
                  const orgEscolhida = form.companyMode === 'new' && !editingMember
                    ? null
                    : companies.find(c => c.id === (editingMember ? (editingCompanyId || form.companyId) : form.companyId))
                  const orgNome = form.companyMode === 'new' && !editingMember ? (form.newCompanyName || 'Nova organização') : (orgEscolhida?.name || '—')
                  const orgAmbiente = form.companyMode === 'new' && !editingMember
                    ? (form.newCompanyDemo ? 'homologação' : 'produção')
                    : (orgEscolhida?.is_demo ? 'homologação' : 'produção')
                  const perfilNome = form.profileMode === 'new' ? (form.newProfileName || 'Perfil novo') : (selectedProfile?.name || 'Sem perfil')
                  const ehAdmin = perfilNome.toLowerCase().includes('administrador')
                  const pessoaAtual = form.personId ? people.find(p => Number(p.id) === Number(form.personId)) : undefined
                  const vinculoAtual = pessoaAtual?.companies?.find(c => c.id === orgEscolhida?.id)
                  const areasTexto = ehAdmin
                    ? 'Todas as áreas jurídicas — inclusive as que forem habilitadas no futuro.'
                    : vinculoAtual
                      ? areasDaPessoa(pessoaAtual as Person).label === 'Todas as áreas'
                        ? 'Todas as áreas jurídicas.'
                        : `${areasDaPessoa(pessoaAtual as Person).label} em ${orgNome}. Para mudar, use "Gerenciar acessos" depois de salvar.`
                      : 'Áreas ainda não configuradas. Depois de salvar, abra "Gerenciar acessos" na lista de Pessoas e escolha as áreas dela.'
                  const codigoTexto = pessoaAtual?.mfa_enabled
                    ? 'Pede um código do celular ao entrar (já cadastrado).'
                    : pessoaAtual?.mfa_required
                      ? 'Vai pedir um código do celular ao entrar (ainda falta cadastrar o aparelho).'
                      : 'Não pede código do celular ao entrar. Dá para ligar depois, na lista de Pessoas.'
                  const validadeTexto = form.neverExpires
                    ? 'Ativa · sem validade — o acesso não vence.'
                    : form.expiration_date
                      ? `Vale até ${new Date(`${form.expiration_date}T12:00:00`).toLocaleDateString('pt-BR')}. Depois dessa data, a pessoa não consegue mais entrar.`
                      : 'Sem data definida.'
                  const linhas: Array<[string, string]> = [
                    ['Pessoa', `${form.name || '—'} · ${form.email || '—'}`],
                    ['Organização', `${orgNome} (${orgAmbiente})`],
                    ['Perfil', perfilNome],
                    ['Áreas jurídicas', areasTexto],
                    ['Código no celular', codigoTexto],
                    ['Validade do acesso', validadeTexto],
                  ]
                  if (!editingMember && loteOrgs.length > 0) {
                    linhas.push(['Também entra em', loteOrgs.map(id => {
                      const o = companies.find(c => c.id === id)
                      return o ? `${o.name} (${o.is_demo ? 'homologação' : 'produção'})` : id
                    }).join(' · ')])
                  }
                  return (
                  <div className="space-y-4">
                    <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_26px_-18px_rgba(20,35,70,.3)]">
                      <h3 className="text-sm font-extrabold text-slate-900">Confira antes de salvar</h3>
                      <p className="mt-1 text-xs text-slate-500">É exatamente isto que vai ficar valendo para esta pessoa, nesta organização.</p>
                      <dl className="mt-3 divide-y divide-[#eef2f9]">
                        {linhas.map(([rotulo, valor]) => (
                          <div key={rotulo} className="grid gap-0.5 py-2.5 sm:grid-cols-[170px,1fr] sm:gap-3">
                            <dt className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">{rotulo}</dt>
                            <dd className="text-sm font-semibold leading-snug text-slate-800">{valor}</dd>
                          </div>
                        ))}
                      </dl>
                      <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                        <div className="text-[11px] font-extrabold uppercase tracking-wide text-emerald-700">O que ela vai poder fazer</div>
                        <div className="mt-1 leading-relaxed">{resumirAcesso(effectiveKeys, MODULOS_RESUMO).frase}</div>
                      </div>
                      {humanSummary.length > 0 && (
                        <div className="mt-3 space-y-2">
                          {humanSummary.map((g, i) => (
                            <div key={i} className={`rounded-xl border p-3 text-xs ${g.tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : g.tone === 'warn' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
                              <div className="font-bold">{g.title}</div>
                              <div className="mt-0.5 opacity-90">{g.text}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {consistencyWarnings.length > 0 && (
                      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                        <div className="flex items-center gap-2 text-sm font-bold text-amber-900"><AlertTriangle size={16} /> Avisos antes de salvar</div>
                        <div className="mt-2 space-y-2">
                          {consistencyWarnings.map(w => (
                            <div key={w.id} className="text-xs text-amber-900/90">{w.text}</div>
                          ))}
                        </div>
                      </div>
                    )}

                    <details className="rounded-2xl border border-dashed border-[#c9d6ee] bg-[#f9fbfe] p-4">
                      <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-bold text-slate-700 md:min-h-0">Prévia do menu que ela vai ver</summary>
                      <div className="mt-3 rounded-xl border border-[#e3e8f2] bg-white p-3">
                        {MENU_KEYS.filter(m => effectiveKeys.includes(m.key)).map(m => (
                          <div key={m.key} className="mb-1 rounded-lg bg-[#f9fbfe] px-3 py-1.5 text-xs font-semibold text-slate-700">{m.label}</div>
                        ))}
                        {MENU_KEYS.filter(m => effectiveKeys.includes(m.key)).length === 0 && (
                          <div className="text-xs text-slate-400">Nenhum item de menu visível com este perfil.</div>
                        )}
                      </div>
                    </details>
                  </div>
                  )
                })()}

              </div>

              <div className="flex shrink-0 flex-col gap-2 border-t border-slate-100 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
                <span className="text-xs text-slate-500">
                  {editingMember
                    ? (alteracoesPendentes > 0
                        ? <span className="font-semibold text-amber-700">{alteracoesPendentes} mudança(s) pendente(s)</span>
                        : 'Nenhuma mudança pendente')
                    : 'Novo usuário'} · Passo {grupoAtual} de 4
                </span>
                <div className="flex w-full flex-nowrap items-center justify-end gap-2 sm:w-auto [&_button]:flex-1 [&_button]:justify-center sm:[&_button]:flex-none">
                  <button type="button" onClick={() => irParaGrupo(grupoAtual - 1)} disabled={grupoAtual === 1} className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0 disabled:cursor-not-allowed disabled:opacity-40`}>
                    <ArrowLeft size={15} /> Voltar
                  </button>
                  {grupoAtual < 4 ? (
                    <button type="button" onClick={() => irParaGrupo(grupoAtual + 1)} className={BTN_PRIMARY_FOOTER + ' min-h-[44px] md:min-h-0'}>
                      Continuar <ArrowRight size={15} />
                    </button>
                  ) : (
                    <BtnAcao slug="members.manage" onClick={() => void saveAll()} disabled={saving} className={BTN_PRIMARY_FOOTER + ' min-h-[44px] md:min-h-0'}>
                      <Check size={15} /> {saving ? 'Salvando…' : editingMember ? 'Salvar' : 'Criar e convidar'}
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
