'use client';

import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import { ModuleHeader } from '@/components/ModuleHeader'
import {
  Settings,
  Palette,
  Database,
  Webhook,
  Activity,
  FileCheck,
  Search,
  ChevronRight,
  Server,
  Target,
  Megaphone,
  Shield,
  Lock,
  KeyRound,
  Sparkles,
  FlaskConical,
  Briefcase,
  Check,
  ChevronDown,
  X
} from 'lucide-react';

import { SettingsSkeleton } from '@/components/settings/SettingsSkeleton';
import { SettingsPill } from '@/components/settings/SettingsPill';
import { useAuth } from '@/lib/auth';
import { getAppEnv } from '@/lib/env';
import { normalizeSearchText } from '@/lib/utils';
import { montarNavTabs } from '@/lib/settings-nav';
import { BTN_SECONDARY_SM } from '@/lib/button-styles';
import DashboardLayout from '../dashboard-layout';

const GeneralTab = lazy(() => import('@/components/settings/GeneralTab').then(m => ({ default: m.GeneralTab })));
const AppearanceTab = lazy(() => import('@/components/settings/AppearanceTab').then(m => ({ default: m.AppearanceTab })));
const BackupCenterTab = lazy(() => import('@/components/settings/BackupCenterTab').then(m => ({ default: m.BackupCenterTab })));
const SecurityAccessTab = lazy(() => import('@/components/settings/SecurityAccessTab').then(m => ({ default: m.SecurityAccessTab })));
const IntegrationsApiTab = lazy(() => import('@/components/settings/IntegrationsApiTab').then(m => ({ default: m.IntegrationsApiTab })));
const AuditLogsTab = lazy(() => import('@/components/settings/AuditLogsTab').then(m => ({ default: m.AuditLogsTab })));
const CompliancePrivacyTab = lazy(() => import('@/components/settings/CompliancePrivacyTab').then(m => ({ default: m.CompliancePrivacyTab })));
const SystemTab = lazy(() => import('@/components/settings/SystemTab').then(m => ({ default: m.SystemTab })));
const GoalsTab = lazy(() => import('@/components/settings/GoalsTab').then(m => ({ default: m.GoalsTab })));
const MarketingTab = lazy(() => import('@/components/settings/MarketingTab').then(m => ({ default: m.MarketingTab })));
const TrustedDevicesTab = lazy(() => import('@/components/settings/TrustedDevicesTab').then(m => ({ default: m.TrustedDevicesTab })));
const VaultTab = lazy(() => import('@/components/settings/VaultTab').then(m => ({ default: m.VaultTab })));
const EnvironmentIdentityTab = lazy(() => import('@/components/settings/EnvironmentIdentityTab').then(m => ({ default: m.EnvironmentIdentityTab })));
const AreasAtuacaoTab = lazy(() => import('@/components/settings/AreasAtuacaoTab').then(m => ({ default: m.AreasAtuacaoTab })));
const StorageTab = lazy(() => import('@/components/settings/StorageTab').then(m => ({ default: m.StorageTab })));

const tabs = [
  { id: 'general', name: 'Geral', icon: Settings, component: GeneralTab },
  { id: 'appearance', name: 'Aparência', icon: Palette, component: AppearanceTab },
  { id: 'environment', name: 'Identidade do Ambiente', icon: FlaskConical, component: EnvironmentIdentityTab },
  { id: 'areas', name: 'Áreas de Atuação', icon: Briefcase, component: AreasAtuacaoTab },
  { id: 'goals', name: 'Metas & Objetivos', icon: Target, component: GoalsTab },
  { id: 'marketing', name: 'Marketing & Relacionamento', icon: Megaphone, component: MarketingTab },
  { id: 'data', name: 'Gestão de Dados & Backup', icon: Database, component: BackupCenterTab },
  { id: 'storage', name: 'Armazenamento de Arquivos', icon: Database, component: StorageTab },
  { id: 'vault', name: 'Cofre de Segredos', icon: KeyRound, component: VaultTab },
  { id: 'security', name: 'Segurança & Acessos', icon: Lock, component: SecurityAccessTab },
  { id: 'trusted_devices', name: 'Dispositivos Confiáveis', icon: Shield, component: TrustedDevicesTab },
  { id: 'integrations', name: 'Integrações & API', icon: Webhook, component: IntegrationsApiTab },
  { id: 'audit', name: 'Auditoria (Logs)', icon: Activity, component: AuditLogsTab },
  { id: 'compliance', name: 'Conformidade (LGPD)', icon: FileCheck, component: CompliancePrivacyTab },
  { id: 'system', name: 'Sistema & Banco de Dados', icon: Server, component: SystemTab },
];

export default function SettingsPage() {
  const router = useRouter();
  const { user, loading, can, permissionsReady, demoMode } = useAuth();
  const [activeTab, setActiveTab] = useState(tabs[0].id);
  const [searchQuery, setSearchQuery] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const navTriggerRef = useRef<HTMLButtonElement>(null);
  const navPanelRef = useRef<HTMLDivElement>(null);

  const fecharNav = useCallback(() => {
    setNavOpen(false);
    requestAnimationFrame(() => navTriggerRef.current?.focus());
  }, []);

  // Painel modal da navegacao mobile: Escape, foco preso no painel, rolagem do
  // documento travada e foco devolvido ao acionador ao fechar.
  useEffect(() => {
    if (!navOpen) return;
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const foco = window.setTimeout(() => {
      const ativo = navPanelRef.current?.querySelector<HTMLElement>('[data-nav-item][aria-current="true"]');
      const primeiro = navPanelRef.current?.querySelector<HTMLElement>('[data-nav-item]');
      (ativo || primeiro)?.focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); fecharNav(); return; }
      if (e.key !== 'Tab' || !navPanelRef.current) return;
      const focaveis = Array.from(
        navPanelRef.current.querySelectorAll<HTMLElement>('button:not([disabled])')
      );
      if (!focaveis.length) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.clearTimeout(foco);
      document.body.style.overflow = overflowAnterior;
    };
  }, [navOpen, fecharNav]);

  // Deep-link ?tab=<id> (ex.: retorno do consentimento Google cai em
  // Integrações). Só aceita aba existente; o resto continua como estava.
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    // Apelido antigo do retorno OAuth: a aba real é `integrations`.
    const destino = tab === 'integracoes' ? 'integrations' : tab;
    if (destino && tabs.some((t) => t.id === destino)) setActiveTab(destino);
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center px-4">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  // CRUD decide; enquanto carrega, não bloqueia.
  const allowed = can('settings.read') || !permissionsReady;

  if (!allowed) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
        <Shield className="h-12 w-12 text-slate-300 sm:h-16 sm:w-16" />
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Acesso Negado</h1>
        <p className="text-slate-500">Você não tem permissão para acessar as configurações do sistema.</p>
        <button
          onClick={() => router.push('/')}
          className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}
        >
          Voltar para o Dashboard
        </button>
      </div>
    );
  }

  const normalizedSearchQuery = normalizeSearchText(searchQuery)
  // A identidade do ambiente só é configurável por superadmin na homologação.
  // A identidade do ambiente é editável quando há contexto de homologação:
  // deploy de testes OU organização ativa de demonstração (não depende do deploy).
  const canConfigureEnvironment = user?.is_superadmin === true && (getAppEnv() === 'test' || demoMode)
  const availableTabs = tabs.filter(tab => tab.id !== 'environment' || canConfigureEnvironment)
  const filteredTabs = availableTabs.filter(tab => {
    if (!normalizedSearchQuery) return true
    return normalizeSearchText(tab.name).includes(normalizedSearchQuery)
  });

  const activeTabMeta = availableTabs.find(t => t.id === activeTab);
  const ActiveComponent = activeTabMeta?.component || GeneralTab;
  // Mantem a secao ativa visivel na navegacao mesmo quando o filtro de busca
  // esconde o item ativo, evitando select/lista "vazios".
  const navTabs = montarNavTabs(availableTabs, filteredTabs, activeTab);

  return (
    <DashboardLayout>
    <div className="min-w-0 pb-24 lg:pb-6">
      <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex min-w-0 flex-wrap items-center gap-y-1 text-sm text-[#6f83a0]" aria-label="Breadcrumb">
          <Link href="/" className="inline-flex min-h-[44px] items-center transition-colors hover:text-[#2563eb] md:min-h-0">Dashboard</Link>
          <ChevronRight className="mx-2 h-4 w-4 shrink-0 text-[#9aabc2]" />
          <span className="font-semibold text-[#16263f]">Configurações</span>
          {activeTab !== 'general' && (
            <>
              <ChevronRight className="mx-2 h-4 w-4 shrink-0 text-[#9aabc2]" />
              <span className="min-w-0 break-words font-semibold text-[#2563eb]">
                {activeTabMeta?.name}
              </span>
            </>
          )}
        </nav>
        <span className="syn-pill hidden items-center gap-1 sm:inline-flex" style={{ background: '#e8f1ff', color: '#2563eb' }}>
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          SYNAPSE
        </span>
      </div>

      <div className="mb-4 sm:mb-6 md:flex md:items-center md:justify-between">
        <div className="min-w-0 flex-1">
          <ModuleHeader
            icon={Settings}
            title="Configurações do Sistema"
            description="Gerencie preferências, segurança, integrações e dados da plataforma."
          />
        </div>
        <div className="mt-4 flex md:ml-4 md:mt-0">
          <div className="relative w-full sm:max-w-xs">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <Search className="h-4 w-4 text-[#6f83a0]" />
            </div>
            <input
              type="text"
              className="block min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white py-2.5 pl-10 pr-3 text-sm md:min-h-0 text-[#16263f] shadow-[0_2px_8px_rgba(20,35,70,0.04)] transition placeholder:text-[#9aabc2] focus:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10"
              placeholder="Buscar configurações... (Ctrl+K)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:gap-6 lg:grid-cols-[264px_minmax(0,1fr)] lg:items-start">
        <aside className="min-w-0 lg:sticky lg:top-6 lg:self-start">
          {/* Mobile: navegacao Synapse (acionador + painel inferior) */}
          <div className="lg:hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#6f83a0]">Seções</span>
              <span className="text-[10px] font-semibold text-[#9aabc2]">{navTabs.length} de {availableTabs.length}</span>
            </div>
            <button
              id="settings-nav-trigger"
              ref={navTriggerRef}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={navOpen}
              aria-controls="settings-nav-panel"
              onClick={() => setNavOpen(true)}
              className="mt-1.5 flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-[#e3e8f2] bg-white px-3 py-3 text-left shadow-[0_2px_8px_rgba(20,35,70,0.04)] transition hover:border-blue-200 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20"
            >
              {activeTabMeta ? (
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#edf5ff] text-[#2563eb]">
                  <activeTabMeta.icon className="h-4 w-4" aria-hidden="true" />
                </span>
              ) : null}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-[#16263f]">{activeTabMeta?.name ?? 'Seções'}</span>
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#9aabc2]">Seção ativa · toque para trocar</span>
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-[#6f83a0]" aria-hidden="true" />
            </button>
            {filteredTabs.length === 0 && (
              <p className="mt-2 text-sm text-[#6f83a0]">Nenhuma configuração encontrada.</p>
            )}

            {navOpen && (
              <div className="fixed inset-0 z-[70]">
                <div className="absolute inset-0 bg-slate-900/50" aria-hidden="true" onClick={fecharNav} />
                <div
                  id="settings-nav-panel"
                  ref={navPanelRef}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="settings-nav-titulo"
                  className="absolute inset-x-0 bottom-0 flex max-h-[80dvh] flex-col rounded-t-3xl border-t border-[#e3e8f2] bg-white shadow-[0_-20px_50px_rgba(20,35,70,0.18)]"
                  style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
                >
                  <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-slate-300" aria-hidden="true" />
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <div>
                      <h2 id="settings-nav-titulo" className="text-sm font-bold text-[#16263f]">Seções</h2>
                      <p className="text-[11px] text-[#6f83a0]">Deslize a lista se precisar de mais opções.</p>
                    </div>
                    <button
                      type="button"
                      onClick={fecharNav}
                      aria-label="Fechar seções"
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20"
                    >
                      <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
                    {navTabs.map((tab) => {
                      const ativo = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          id={'settings-nav-item-' + tab.id}
                          data-nav-item
                          type="button"
                          aria-current={ativo ? 'true' : undefined}
                          onClick={() => { setActiveTab(tab.id); fecharNav(); }}
                          className={`flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20 ${
                            ativo ? 'bg-[#edf5ff] text-[#2563eb]' : 'text-[#556a80] hover:bg-[#f6faff]'
                          }`}
                        >
                          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${ativo ? 'bg-[#2563eb] text-white' : 'bg-slate-100 text-[#6f83a0]'}`}>
                            <tab.icon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1 truncate">{tab.name}</span>
                          {ativo && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                        </button>
                      );
                    })}
                    {navTabs.length === 0 && (
                      <p className="px-3 py-4 sm:py-6 text-center text-sm text-[#6f83a0]">Nenhuma configuração encontrada.</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Desktop: sidebar vertical sticky dentro da area de conteudo */}
          <nav className="hidden lg:block" aria-label="Configurações">
            <div className="rounded-2xl border border-[#e3e8f2] bg-white p-2 shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)]">
              <div className="px-3 pb-2 pt-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#6f83a0]">
                Seções
              </div>
              <div role="tablist" aria-orientation="vertical" className="space-y-0.5">
                {navTabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      id={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-semibold transition lg:min-h-0 ${
                        isActive
                          ? 'bg-[#edf5ff] text-[#2563eb]'
                          : 'text-[#556a80] hover:bg-[#f6faff] hover:text-[#2563eb]'
                      }`}
                    >
                      {isActive && (
                        <span
                          className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-[#2563eb]"
                          aria-hidden="true"
                        />
                      )}
                      <tab.icon
                        className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#2563eb]' : 'text-[#9aabc2]'}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{tab.name}</span>
                      {isActive && (
                        <ChevronRight
                          className="ml-auto h-3.5 w-3.5 shrink-0 text-[#2563eb]"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              {filteredTabs.length === 0 && (
                <p className="px-3 py-3 text-sm text-[#6f83a0]">Nenhuma configuração encontrada.</p>
              )}
            </div>
          </nav>
        </aside>

        {/* Conteúdo da aba */}
        <main className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#6f83a0]">
              {activeTabMeta?.name ?? 'Configurações'}
            </h2>
            <SettingsPill tone="slate">
              {filteredTabs.length} {filteredTabs.length === 1 ? 'seção' : 'seções'}
            </SettingsPill>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              <Suspense fallback={<SettingsSkeleton />}>
                <ActiveComponent />
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
    </DashboardLayout>
  );
}
