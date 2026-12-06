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
  Shield,
  Webhook,
  Activity,
  FileCheck,
  Upload,
  Search,
  ChevronRight,
  Server,
  Target,
  Megaphone,
  Lock,
  KeyRound,
  Sparkles
} from 'lucide-react';

import { SettingsSkeleton } from '@/components/settings/SettingsSkeleton';
import { SettingsPill } from '@/components/settings/SettingsPill';
import { useAuth } from '@/lib/auth';
import { normalizeSearchText } from '@/lib/utils';

const GeneralTab = lazy(() => import('@/components/settings/GeneralTab').then(m => ({ default: m.GeneralTab })));
const AppearanceTab = lazy(() => import('@/components/settings/AppearanceTab').then(m => ({ default: m.AppearanceTab })));
const BackupCenterTab = lazy(() => import('@/components/settings/BackupCenterTab').then(m => ({ default: m.BackupCenterTab })));
const SecurityAccessTab = lazy(() => import('@/components/settings/SecurityAccessTab').then(m => ({ default: m.SecurityAccessTab })));
const ProfilesTab = lazy(() => import('@/components/settings/ProfilesTab').then(m => ({ default: m.ProfilesTab })));
const IntegrationsApiTab = lazy(() => import('@/components/settings/IntegrationsApiTab').then(m => ({ default: m.IntegrationsApiTab })));
const AuditLogsTab = lazy(() => import('@/components/settings/AuditLogsTab').then(m => ({ default: m.AuditLogsTab })));
const CompliancePrivacyTab = lazy(() => import('@/components/settings/CompliancePrivacyTab').then(m => ({ default: m.CompliancePrivacyTab })));
const DataImportTab = lazy(() => import('@/components/settings/DataImportTab').then(m => ({ default: m.DataImportTab })));
const SystemTab = lazy(() => import('@/components/settings/SystemTab').then(m => ({ default: m.SystemTab })));
const GoalsTab = lazy(() => import('@/components/settings/GoalsTab').then(m => ({ default: m.GoalsTab })));
const MarketingTab = lazy(() => import('@/components/settings/MarketingTab').then(m => ({ default: m.MarketingTab })));
const TrustedDevicesTab = lazy(() => import('@/components/settings/TrustedDevicesTab').then(m => ({ default: m.TrustedDevicesTab })));
const VaultTab = lazy(() => import('@/components/settings/VaultTab').then(m => ({ default: m.VaultTab })));

const tabs = [
  { id: 'general', name: 'Geral', icon: Settings, component: GeneralTab },
  { id: 'appearance', name: 'Aparência', icon: Palette, component: AppearanceTab },
  { id: 'goals', name: 'Metas & Objetivos', icon: Target, component: GoalsTab },
  { id: 'marketing', name: 'Marketing & Relacionamento', icon: Megaphone, component: MarketingTab },
  { id: 'profiles', name: 'Perfis e Permissões', icon: Shield, component: ProfilesTab },
  { id: 'data', name: 'Gestão de Dados & Backup', icon: Database, component: BackupCenterTab },
  { id: 'vault', name: 'Cofre de Segredos', icon: KeyRound, component: VaultTab },
  { id: 'security', name: 'Segurança & Acessos', icon: Lock, component: SecurityAccessTab },
  { id: 'trusted_devices', name: 'Dispositivos Confiáveis', icon: Shield, component: TrustedDevicesTab },
  { id: 'integrations', name: 'Integrações & API', icon: Webhook, component: IntegrationsApiTab },
  { id: 'audit', name: 'Auditoria (Logs)', icon: Activity, component: AuditLogsTab },
  { id: 'compliance', name: 'Conformidade (LGPD)', icon: FileCheck, component: CompliancePrivacyTab },
  { id: 'import', name: 'Importação de Dados', icon: Upload, component: DataImportTab },
  { id: 'system', name: 'Sistema / Banco de Dados', icon: Server, component: SystemTab },
];

export default function SettingsPage() {
  const router = useRouter();
  const { user, loading, can, crudMode, permissionsReady } = useAuth();
  const [activeTab, setActiveTab] = useState(tabs[0].id);
  const [searchQuery, setSearchQuery] = useState('');

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  // Na homologacao/CRUD o CRUD decide; enquanto carrega, nao bloqueia por flag antiga.
  const allowed = can('settings.read') || (crudMode && !permissionsReady);

  if (!allowed) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-4">
        <Shield className="h-16 w-16 text-slate-300" />
        <h1 className="text-2xl font-bold text-slate-900">Acesso Negado</h1>
        <p className="text-slate-500">Você não tem permissão para acessar as configurações do sistema.</p>
        <button
          onClick={() => router.push('/')}
          className="text-indigo-600 hover:text-indigo-800 font-medium"
        >
          Voltar para o Dashboard
        </button>
      </div>
    );
  }

  const normalizedSearchQuery = normalizeSearchText(searchQuery)
  const filteredTabs = tabs.filter(tab => {
    if (!normalizedSearchQuery) return true
    return normalizeSearchText(tab.name).includes(normalizedSearchQuery)
  });

  const activeTabMeta = tabs.find(t => t.id === activeTab);
  const ActiveComponent = activeTabMeta?.component || GeneralTab;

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

      {/* Abas em chips */}
      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Configurações">
        {filteredTabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-[12.5px] font-semibold transition-all ${
                isActive
                  ? 'border-transparent text-white shadow-[0_8px_20px_-8px_rgba(37,99,235,0.55)]'
                  : 'border-[#e3e8f2] bg-white text-[#556a80] hover:border-[#cfe2ff] hover:text-[#2563eb] hover:shadow-[0_6px_16px_rgba(20,35,70,0.06)]'
              }`}
              style={isActive ? { backgroundImage: 'linear-gradient(135deg, #2563eb, #06b6d4)' } : undefined}
            >
              <tab.icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span className="truncate">{tab.name}</span>
              {isActive && (
                <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em]">
                  Ativo
                </span>
              )}
            </button>
          );
        })}
        {filteredTabs.length === 0 && (
          <p className="px-3 py-2 text-sm text-[#6f83a0]">Nenhuma configuração encontrada.</p>
        )}
      </div>

      {/* Conteúdo da aba */}
      <main className="min-w-0">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#6f83a0]">
            {activeTabMeta?.name ?? 'Configurações'}
          </h2>
          <SettingsPill tone="slate">
            {filteredTabs.length} {filteredTabs.length === 1 ? 'aba' : 'abas'}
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
  );
}
