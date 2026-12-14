'use client';

import { useState, lazy, Suspense } from 'react';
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
  Briefcase
} from 'lucide-react';

import { SettingsSkeleton } from '@/components/settings/SettingsSkeleton';
import { SettingsPill } from '@/components/settings/SettingsPill';
import { useAuth } from '@/lib/auth';
import { getAppEnv } from '@/lib/env';
import { normalizeSearchText } from '@/lib/utils';
import { BTN_SECONDARY_SM } from '@/lib/button-styles';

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

const tabs = [
  { id: 'general', name: 'Geral', icon: Settings, component: GeneralTab },
  { id: 'appearance', name: 'Aparência', icon: Palette, component: AppearanceTab },
  { id: 'environment', name: 'Identidade do Ambiente', icon: FlaskConical, component: EnvironmentIdentityTab },
  { id: 'areas', name: 'Áreas de Atuação', icon: Briefcase, component: AreasAtuacaoTab },
  { id: 'goals', name: 'Metas & Objetivos', icon: Target, component: GoalsTab },
  { id: 'marketing', name: 'Marketing & Relacionamento', icon: Megaphone, component: MarketingTab },
  { id: 'data', name: 'Gestão de Dados & Backup', icon: Database, component: BackupCenterTab },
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
  const { user, loading, can, permissionsReady } = useAuth();
  const [activeTab, setActiveTab] = useState(tabs[0].id);
  const [searchQuery, setSearchQuery] = useState('');

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  // CRUD decide; enquanto carrega, não bloqueia.
  const allowed = can('settings.read') || !permissionsReady;

  if (!allowed) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-4">
        <Shield className="h-16 w-16 text-slate-300" />
        <h1 className="text-2xl font-bold text-slate-900">Acesso Negado</h1>
        <p className="text-slate-500">Você não tem permissão para acessar as configurações do sistema.</p>
        <button
          onClick={() => router.push('/')}
          className={BTN_SECONDARY_SM}
        >
          Voltar para o Dashboard
        </button>
      </div>
    );
  }

  const normalizedSearchQuery = normalizeSearchText(searchQuery)
  // A identidade do ambiente só é configurável por superadmin na homologação.
  const canConfigureEnvironment = user?.is_superadmin === true && getAppEnv() === 'test'
  const availableTabs = tabs.filter(tab => tab.id !== 'environment' || canConfigureEnvironment)
  const filteredTabs = availableTabs.filter(tab => {
    if (!normalizedSearchQuery) return true
    return normalizeSearchText(tab.name).includes(normalizedSearchQuery)
  });

  const activeTabMeta = availableTabs.find(t => t.id === activeTab);
  const ActiveComponent = activeTabMeta?.component || GeneralTab;
  // Mantem a secao ativa visivel na navegacao mesmo quando o filtro de busca
  // esconde o item ativo, evitando select/lista "vazios".
  const navTabs =
    activeTabMeta && !filteredTabs.some(tab => tab.id === activeTab)
      ? [activeTabMeta, ...filteredTabs]
      : filteredTabs;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <nav className="flex items-center text-sm text-[#6f83a0]" aria-label="Breadcrumb">
          <Link href="/" className="transition-colors hover:text-[#2563eb]">Dashboard</Link>
          <ChevronRight className="mx-2 h-4 w-4 text-[#9aabc2]" />
          <span className="font-semibold text-[#16263f]">Configurações</span>
          {activeTab !== 'general' && (
            <>
              <ChevronRight className="mx-2 h-4 w-4 text-[#9aabc2]" />
              <span className="font-semibold text-[#2563eb]">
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

      <div className="mb-6 md:flex md:items-center md:justify-between">
        <div className="min-w-0 flex-1">
          <ModuleHeader
            icon={Settings}
            title="Configurações do Sistema"
            description="Gerencie preferências, segurança, integrações e dados da plataforma."
          />
        </div>
        <div className="mt-4 flex md:ml-4 md:mt-0">
          <div className="relative w-full max-w-xs">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <Search className="h-4 w-4 text-[#6f83a0]" />
            </div>
            <input
              type="text"
              className="block w-full rounded-xl border border-[#e3e8f2] bg-white py-2.5 pl-10 pr-3 text-sm text-[#16263f] shadow-[0_2px_8px_rgba(20,35,70,0.04)] transition placeholder:text-[#9aabc2] focus:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10"
              placeholder="Buscar configurações... (Ctrl+K)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[264px_minmax(0,1fr)] lg:items-start">
        <aside className="min-w-0 lg:sticky lg:top-6 lg:self-start">
          {/* Mobile: select com todas as secoes */}
          <div className="lg:hidden">
            <label
              htmlFor="settings-section"
              className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#6f83a0]"
            >
              Seções
            </label>
            <select
              id="settings-section"
              value={activeTab}
              onChange={(event) => setActiveTab(event.target.value)}
              className="block w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm font-semibold text-[#16263f] shadow-[0_2px_8px_rgba(20,35,70,0.04)] transition focus:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10"
            >
              {navTabs.map((tab) => (
                <option key={tab.id} value={tab.id}>
                  {tab.name}
                </option>
              ))}
            </select>
            {filteredTabs.length === 0 && (
              <p className="mt-2 text-sm text-[#6f83a0]">Nenhuma configuração encontrada.</p>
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
                      className={`relative flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-semibold transition ${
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
  );
}
