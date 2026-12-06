'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { MENU_PERMISSION } from '@/lib/permissions'
import { WORKSPACE_OPEN_EVENT } from '@/lib/navigation'
import { useSettings } from '@/components/providers/SettingsProvider'
import { 
  LayoutDashboard, 
  Users, 
  FileText, 
  DollarSign, 
  Settings, 
  LogOut,
  Scale,
  Menu,
  X,
  UserCog,
  Package,
  Shield,
  BarChart3,
  Wallet,
  Info,
  Bell,
  Gavel,
  ShieldCheck,
  TrendingUp,
  Briefcase,
  MessageSquare,
  CalendarClock,
  CalendarDays,
  Newspaper,
  BadgeCheck,
  Sparkles,
  Copy,
  Check,
  MessageCircle,
  MapPin,
  Search,
} from 'lucide-react'
import { motion, AnimatePresence } from 'motion/react'
import Image from 'next/image'
import { cn } from '@/lib/utils'
import { UserMenu } from '@/components/UserMenu'
import { useAuth } from '@/lib/auth'
import { getIsProduction, getEnvName } from '@/lib/env'
import { APP_VERSION, BUILD_HASH, BUILD_DATE } from '@/lib/version'
import { supabase } from '@/lib/supabase'
import { useState, useEffect } from 'react'

function formatBuildDate(iso: string) {
  const [datePart] = iso.split('T')
  const [year, month, day] = datePart.split('-')
  if (!year || !month || !day) return iso
  return `${day}/${month}/${year}`
}

interface SidebarProps {
  /** Recolhimento controlado pelo layout (desktop). Sem a prop, a sidebar
   *  mantém o próprio estado (compatibilidade com o layout legado). */
  collapsed?: boolean
  onToggleCollapsed?: () => void
}

export function Sidebar({ collapsed, onToggleCollapsed }: SidebarProps = {}) {
  const pathname = usePathname()
  const [internalOpen, setInternalOpen] = React.useState(true)
  const isControlled = typeof collapsed === 'boolean'
  const isOpen = isControlled ? !collapsed : internalOpen
  const toggleMenu = () => {
    if (isControlled) {
      onToggleCollapsed?.()
      return
    }
    setInternalOpen((value) => !value)
  }
  const [isMobileOpen, setIsMobileOpen] = React.useState(false)
  const [isAboutOpen, setIsAboutOpen] = React.useState(false)
  const [copiedPhone, setCopiedPhone] = React.useState(false)
  const copyTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const { user, logout, demoPermissions, permissionsReady, crudMode, can } = useAuth()
  const { settings } = useSettings()
  const [unreadCount, setUnreadCount] = useState(0)

  const isProduction = getIsProduction()
  const envName = getEnvName()

  const supportPhone = '(77) 9 9991-0345'
  const supportPhoneHref = 'https://wa.me/5577999910345'

  useEffect(() => {
    if (!isAboutOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsAboutOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isAboutOpen])

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current)
    }
  }, [])

  const handleCopyPhone = async () => {
    try {
      await navigator.clipboard.writeText(supportPhone)
      setCopiedPhone(true)
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current)
      copyTimeoutRef.current = setTimeout(() => setCopiedPhone(false), 2000)
    } catch {
      window.open('tel:+5577999910345', '_self')
    }
  }

  const aboutFeatures = [
    {
      icon: Scale,
      title: 'Processos',
      description: 'Prazos, publicações e andamentos sob controle.',
      gradient: 'from-blue-600 to-cyan-500',
    },
    {
      icon: Wallet,
      title: 'Financeiro',
      description: 'Receitas, despesas e recebíveis em tempo real.',
      gradient: 'from-emerald-500 to-teal-400',
    },
    {
      icon: Users,
      title: 'Clientes',
      description: 'Cadastro, documentos e relacionamento ágil.',
      gradient: 'from-sky-500 to-indigo-400',
    },
  ]

  const fetchUnreadCount = React.useCallback(async () => {
    if (!user?.id) return
    const { count, error } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('is_read', false)
      .eq('user_id', user.id)
    
    if (!error) setUnreadCount(count || 0)
  }, [user])

  useEffect(() => {
    if (!user?.id) return

    const initialize = async () => {
      await fetchUnreadCount()
    }
    initialize()
    
    // Subscribe to changes
    const channel = supabase
      .channel('notifications-count')
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'notifications',
        filter: `user_id=eq.${user.id}`
      }, () => {
        fetchUnreadCount()
      })
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user, fetchUnreadCount])

  // Na homologacao o menu reflete as permissoes concedidas. Fora dela, nada muda.
  // Fase 3: homologacao usa CRUD (`can`). As 12 chaves ficam apenas como
  // fallback enquanto o CRUD nao carrega (evita piscar o menu).
  const LEGACY_DEMO_PERMISSION: Record<string, string> = {
    '/': 'p1',
    '/clientes': 'p2',
    '/advogados': 'p2',
    '/processos': 'p2',
    '/documentos': 'p8',
    '/contratos': 'p2',
    '/contas-a-receber': 'p3',
    '/fluxo-caixa': 'p3',
    '/prazos': 'p2',
    '/calendario': 'p2',
    '/publicacoes': 'p4',
    '/produtos': 'p2',
    '/indicadores': 'p4',
    '/leads': 'p11',
    '/relatorios': 'p4',
    '/auditoria': 'p10',
    '/usuarios': 'p9',
    '/organizacao': 'p9',
    '/configuracoes': 'p10',
  }
  const inCrud = crudMode

  const navItems = [
    { name: 'Dashboard', href: '/', icon: LayoutDashboard, show: user?.canAccessDashboard, group: 'Gestão Jurídica' },
    { name: 'Clientes', href: '/clientes', icon: Users, show: user?.canAccessClients, group: 'Gestão Jurídica' },
    { name: 'Advogados', href: '/advogados', icon: UserCog, show: user?.canAccessLawyers, group: 'Gestão Jurídica' },
    { name: 'Processos', href: '/processos', icon: Gavel, show: user?.canAccessProcesses, group: 'Gestão Jurídica' },
    { name: 'Documentos', href: '/documentos', icon: FileText, show: user?.canAccessDocuments, group: 'Gestão Jurídica' },
    { name: 'Contratos', href: '/contratos', icon: Briefcase, show: user?.canAccessContracts, group: 'Controladoria' },
    { name: 'Contas a Receber', href: '/contas-a-receber', icon: Wallet, show: user?.canAccessReceivables, group: 'Controladoria' },
    { name: 'Fluxo de Caixa', href: '/fluxo-caixa', icon: TrendingUp, show: user?.canAccessCashFlow, group: 'Controladoria' },
    { name: 'Prazos', href: '/prazos', icon: CalendarClock, show: user?.canAccessPrazos, group: 'Operacional' },
    { name: 'Calendário', href: '/calendario', icon: CalendarDays, show: user?.canAccessCalendario, group: 'Operacional' },
    { name: 'Publicações', href: '/publicacoes', icon: Newspaper, show: user?.canAccessPublicacoes, group: 'Operacional' },
    { name: 'Notificações', href: '/notificacoes', icon: Bell, show: true, group: 'Operacional' },
    { name: 'Produtos', href: '/produtos', icon: Package, show: user?.canAccessProducts, group: 'Operacional' },
    { name: 'Indicadores', href: '/indicadores', icon: BarChart3, show: user?.canAccessIndicators, group: 'Operacional' },
    { name: 'Gestão de Leads', href: '/leads', icon: MessageSquare, show: user?.canAccessLeads, group: 'Operacional' },
    { name: 'Relatórios', href: '/relatorios', icon: FileText, show: user?.canAccessReports, group: 'Relatórios' },
    { name: 'Auditoria', href: '/auditoria', icon: ShieldCheck, show: user?.canAccessAudit, group: 'Administrativo' },
    { name: 'Usuários & Organizações', href: '/organizacao', icon: Users, show: user?.canAccessUsers, group: 'Administrativo' },
    { name: 'Configurações', href: '/configuracoes', icon: Settings, show: user?.canAccessSettings, group: 'Administrativo' },
  ].filter((item) => {
    // Producao em flags/shadow: comportamento original, flag global por item.
    if (!inCrud) return Boolean(item.show)

    // Homologacao/CRUD carregado: a flag global NAO gateia mais o menu.
    if (permissionsReady) {
      const slug = MENU_PERMISSION[item.href]
      return !slug || can(slug)
    }

    // Fallback (CRUD ainda carregando): regra antiga, flag E chave.
    if (!item.show) return false
    const permission = LEGACY_DEMO_PERMISSION[item.href]
    return !permission || demoPermissions.includes(permission)
  })

  const groupedNavItems = navItems.reduce((acc, item) => {
    if (!acc[item.group]) acc[item.group] = [];
    acc[item.group].push(item);
    return acc;
  }, {} as Record<string, typeof navItems>);

  return (
    <>
      {/* Mobile Header */}
      <div className={cn(
        "lg:hidden fixed top-0 left-0 right-0 h-16 border-b z-50 flex items-center px-4 justify-between transition-colors",
        isProduction ? "bg-white border-slate-200" : "bg-amber-50 border-amber-200"
      )}>
        <div className="flex items-center gap-2">
          <div className={cn(
            "p-1.5 rounded-lg text-white",
            isProduction ? "bg-gradient-to-br from-blue-600 to-cyan-500" : "bg-brand"
          )}>
            <Scale size={20} />
          </div>
          <div className="flex flex-col">
            <span className="font-bold text-lg text-slate-800 leading-none">InoveJuris</span>
            <span className={cn(
              "text-[10px] font-bold uppercase tracking-tighter mt-0.5",
              isProduction ? "text-cyan-600" : "text-amber-600"
            )}>
              {envName}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-50"
            onClick={() => window.dispatchEvent(new Event('open-global-search'))}
            title="Buscar no sistema"
          >
            <Search size={22} />
          </button>
          <Link
            href="/notificacoes"
            onClick={() => setIsMobileOpen(false)}
            className="relative rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-50"
            title="Notificações"
          >
            <Bell size={22} />
            {unreadCount > 0 && (
              <span className="absolute right-0.5 top-0.5 grid min-h-[15px] min-w-[15px] place-items-center rounded-full bg-rose-500 px-1 text-[8px] font-bold leading-none text-white ring-2 ring-white">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </Link>
          <button 
            className="p-2 text-slate-600 hover:bg-slate-50 rounded-lg transition-colors"
            onClick={() => setIsMobileOpen(!isMobileOpen)}
          >
            {isMobileOpen ? <X size={24} /> : <Menu size={24} />}
          </button>
          <UserMenu
            initials={
              user?.name
                ?.split(' ')
                .map((part: string) => part.charAt(0))
                .slice(0, 2)
                .join('')
                .toUpperCase() || 'U'
            }
          />
        </div>
      </div>

      {/* Mobile Sidebar Overlay */}
      <AnimatePresence>
        {isMobileOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsMobileOpen(false)}
            className="lg:hidden fixed inset-0 bg-black/50 z-40 backdrop-blur-sm"
          />
        )}
      </AnimatePresence>

      {/* Sidebar Container */}
      <aside className={cn(
        "fixed left-0 bottom-0 top-16 w-64 bg-white border-r border-slate-200 z-40 transition-all duration-300 ease-in-out lg:top-0",
        // A gaveta do mobile sempre ocupa a largura cheia; o recolhimento vale
        // apenas no desktop.
        isOpen ? "lg:w-64" : "lg:w-20",
        isMobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
      )}>
        <div className="flex flex-col h-full overflow-hidden">
          {/* Logo */}
          <div className={cn(
            "hidden lg:flex h-[72px] items-center gap-3 border-b border-slate-100 shrink-0",
            isOpen ? "px-4" : "justify-center px-2"
          )}>
            <button
              type="button"
              onClick={toggleMenu}
              title={isOpen ? 'Recolher menu' : 'Expandir menu'}
              aria-label={isOpen ? 'Recolher menu' : 'Expandir menu'}
              aria-expanded={isOpen}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]"
            >
              <Scale size={17} />
            </button>
            {isOpen && (
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col"
              >
                <span className="font-extrabold text-[15px] tracking-tight text-slate-900 leading-none">InoveJuris</span>
                <span className="text-[9px] font-bold uppercase tracking-[0.14em] mt-1 text-slate-400">
                  SYNAPSE
                </span>
              </motion.div>
            )}
            {isOpen && (
              <button
                onClick={toggleMenu}
                className="ml-auto rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                title="Recolher menu"
                aria-label="Recolher menu"
              >
                <Menu size={15} />
              </button>
            )}
          </div>

          {/* Navigation */}
          <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto syn-scroll">
            {Object.entries(groupedNavItems).map(([group, items], groupIndex) => (
              <div key={group}>
                {isOpen ? (
                  <h3 className="text-[9.5px] font-extrabold text-slate-400 uppercase tracking-[0.14em] mt-3 mb-1.5 px-2">
                    {group}
                  </h3>
                ) : (
                  groupIndex > 0 && <div className="mx-2 my-2 border-t border-slate-100" />
                )}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const isActive = pathname === item.href
                    return (
                      <Link 
                        key={item.name} 
                        href={item.href}
                        onClick={() => {
                          setIsMobileOpen(false)
                          // Avisa as abas: abrir o módulo mesmo se a rota já
                          // for a atual (aba fechada e reaberta pelo menu).
                          window.dispatchEvent(
                            new CustomEvent(WORKSPACE_OPEN_EVENT, {
                              detail: { path: item.href },
                            })
                          )
                        }}
                        title={!isOpen ? item.name : undefined}
                        className={cn(
                          "relative flex items-center gap-2.5 rounded-[10px] border transition-all duration-200 group",
                          isOpen
                            ? (item as any).isChild ? "pl-8 pr-2.5 py-1.5 text-xs" : "px-2.5 py-2 text-[12.5px] font-semibold"
                            : "justify-center px-0 py-2.5",
                          isActive 
                            ? "border-[#d7e6ff] bg-[#edf5ff] text-[#2563eb] font-bold before:absolute before:-left-3 before:top-1/2 before:h-[18px] before:w-[3px] before:-translate-y-1/2 before:rounded-r before:bg-[#2563eb]" 
                            : "border-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                        )}
                      >
                        <item.icon size={15} className={cn(
                          "shrink-0",
                          isActive ? "text-[#2563eb]" : "text-slate-400 group-hover:text-slate-600"
                        )} />
                        {isOpen && <span>{item.name}</span>}
                        {item.name === 'Notificações' && unreadCount > 0 && (
                          <span className={cn(
                            "ml-auto bg-rose-500 text-white text-[9px] font-bold px-1.5 py-0 rounded-full min-w-[16px] text-center",
                            !isOpen && "absolute top-1 right-1 border-2 border-white"
                          )}>
                            {unreadCount}
                          </span>
                        )}
                      </Link>
                    )
                  })}
                </div>
              </div>
            ))}

            <div className="pt-1 border-t border-slate-100">
              <button 
                onClick={() => {
                  setIsAboutOpen(true)
                  setIsMobileOpen(false)
                }}
                title={!isOpen ? 'Sobre' : undefined}
                className={cn(
                  "flex items-center gap-2 py-1 w-full rounded-lg transition-all duration-200 group text-slate-600 hover:bg-slate-50 hover:text-slate-900 text-xs",
                  isOpen ? "px-2" : "justify-center px-0 py-2"
                )}
              >
                <Info size={14} className="shrink-0 text-slate-500 group-hover:text-slate-600" />
                {isOpen && <span>Sobre</span>}
              </button>
            </div>
          </nav>


        </div>
      </aside>

      {/* About Modal */}
      <AnimatePresence>
        {isAboutOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAboutOpen(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-2xl"
              role="dialog"
              aria-modal="true"
              aria-label="Sobre o InoveJuris"
            >
              {/* Header */}
              <div className="relative h-36 shrink-0 overflow-hidden bg-gradient-to-br from-[#2563eb] via-[#0ea5e9] to-[#22d3ee]">
                <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-white/20 blur-3xl" />
                <div className="absolute -bottom-20 -left-12 h-40 w-40 rounded-full bg-blue-950/20 blur-3xl" />
                <div className="relative z-10 flex h-full items-center justify-between gap-3 px-5 sm:px-8">
                  <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                    <div className="relative flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1.5 shadow-lg sm:h-14 sm:w-28">
                      <Image
                        src={settings.office_logo || '/logo-alcantara.png'}
                        alt="Logomarca do escritório licenciado"
                        fill
                        className="object-contain p-1"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                          Inove<span className="text-cyan-100">Juris</span>
                        </h2>
                        <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white ring-1 ring-white/30 backdrop-blur">
                          v{APP_VERSION}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[10px] font-medium uppercase tracking-[0.18em] text-white/80 sm:text-[11px]">
                        Sistema de Gestão Jurídica
                      </p>
                      <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white ring-1 ring-white/25 backdrop-blur">
                        <span className={cn('h-1.5 w-1.5 rounded-full', isProduction ? 'bg-emerald-300' : 'bg-amber-300')} />
                        {isProduction ? 'Produção' : 'Homologação'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAboutOpen(false)}
                    aria-label="Fechar janela Sobre"
                    className="shrink-0 rounded-full bg-white/10 p-2 text-white/80 transition-colors hover:bg-white/20 hover:text-white"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto bg-[#f7f9fc] p-5 sm:p-7">
                {/* License */}
                <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-sm sm:p-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-4">
                      <div className="relative h-14 w-28 shrink-0 sm:h-16 sm:w-36">
                        <Image 
                          src={settings.office_logo || '/logo-alcantara.png'} 
                          alt="Logomarca do escritório licenciado" 
                          fill
                          className="object-contain"
                          referrerPolicy="no-referrer"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[#2563eb]">
                          <BadgeCheck size={13} /> Licenciado para
                        </div>
                        <p className="mt-1 text-sm font-semibold text-slate-800">Escritório licenciado</p>
                        <p className="text-xs text-slate-500">Uso autorizado do InoveJuris</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 self-start rounded-full bg-[#edf5ff] px-3 py-1.5 text-[11px] font-medium text-[#2563eb] sm:self-auto">
                      <ShieldCheck size={13} /> Licença ativa
                    </div>
                  </div>
                </div>

                {/* Intro + features */}
                <div className="mt-5 flex items-start gap-3 px-1">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-sm">
                    <Sparkles size={15} />
                  </div>
                  <p className="text-sm leading-relaxed text-slate-600">
                    Uma plataforma completa para a rotina do escritório: processos, financeiro e clientes em um só lugar, com informações organizadas e acesso controlado.
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {aboutFeatures.map((feature) => {
                    const Icon = feature.icon
                    return (
                      <div
                        key={feature.title}
                        className="group rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[#cfe2ff] hover:shadow-md"
                      >
                        <div className={`mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ${feature.gradient}`}>
                          <Icon size={17} />
                        </div>
                        <p className="text-sm font-semibold text-slate-800">{feature.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-slate-500">{feature.description}</p>
                      </div>
                    )
                  })}
                </div>

                {/* Developer + Support */}
                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-2xl border border-[#e3e8f2] bg-white p-5 shadow-sm">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                      Desenvolvido por
                    </p>
                    <div className="mt-4 flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 text-sm font-bold text-white shadow-md">
                        IT
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-800">Inove Tecnologia</p>
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                          <MapPin size={12} /> Barreiras - Bahia
                        </p>
                      </div>
                    </div>
                    <div className="mt-4 flex items-center gap-3 border-t border-slate-100 pt-4">
                      <UserCog size={16} className="shrink-0 text-slate-400" />
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Responsável
                        </p>
                        <p className="text-sm font-medium text-slate-700">Anderson Alcântara Silva</p>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[#e3e8f2] bg-white p-5 shadow-sm">
                    <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-600">
                      <MessageCircle size={13} /> Suporte técnico
                    </p>
                    <p className="mt-3 text-sm leading-relaxed text-slate-600">
                      Precisa de ajuda? Fale diretamente com o nosso time.
                    </p>
                    <a
                      href={supportPhoneHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 px-4 py-3 text-white shadow-md transition-all hover:brightness-110"
                    >
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        <MessageCircle size={17} /> WhatsApp
                      </span>
                      <span className="text-xs font-medium text-emerald-50">{supportPhone}</span>
                    </a>
                    <button
                      type="button"
                      onClick={handleCopyPhone}
                      className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-50"
                    >
                      {copiedPhone ? <Check size={14} /> : <Copy size={14} />}
                      {copiedPhone ? 'Telefone copiado!' : 'Copiar telefone'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="shrink-0 border-t border-[#e3e8f2] bg-white px-5 py-3 sm:px-8">
                <div className="flex flex-col items-center justify-between gap-1.5 sm:flex-row">
                  <p className="font-mono text-[10px] text-slate-400">
                    v{APP_VERSION} · build {BUILD_HASH} · {formatBuildDate(BUILD_DATE)}
                  </p>
                  <p className="text-[10px] text-slate-400">© 2026 Inove Tecnologia</p>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  )
}
