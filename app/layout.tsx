import { JetBrains_Mono, Playfair_Display, Plus_Jakarta_Sans } from 'next/font/google'
import type { Metadata } from 'next'
import './globals.css'
import { EnvChrome } from '@/components/env/EnvChrome'
import { EnvUiProvider } from '@/components/env/EnvUiProvider'
import { OrganizacaoContextoBanner } from '@/components/env/OrganizacaoContextoBanner'
import { getEnvAppearance } from '@/lib/env-appearance.server'
import { activeEnvUiLayers } from '@/lib/env-appearance'
import { SessionMonitor } from '@/components/SessionMonitor'
import { SettingsProvider } from '@/components/providers/SettingsProvider'
import { PrivacyProvider } from '@/components/providers/PrivacyProvider'
import { GlobalSearch } from '@/components/GlobalSearch'
import { LeadsButton } from '@/components/LeadsButton'
import { Toaster } from 'sonner'
import { ResizeObserverFix } from '@/components/ResizeObserverFix'
import { GeminiLegacyCleanup } from '@/components/GeminiLegacyCleanup'
import { AuthProvider } from '@/lib/auth'
import { cookies } from 'next/headers'
import { cn } from "@/lib/utils";

const jakarta = Plus_Jakarta_Sans({subsets:['latin'],variable:'--font-sans'})

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  preload: false,
})

const playfairDisplay = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-serif',
  preload: false,
})

const APP_DESCRIPTION =
  'Sistema completo para gestão de escritórios de advocacia, processos e financeiro.'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const isTest = cookieStore.get('app_env')?.value === 'test'

  if (isTest) {
    const ui = await getEnvAppearance()
    if (ui.tabTitle) {
      return {
        title: {
          default: '[HOMOLOG] InoveJuris - Automação Jurídica',
          template: '[HOMOLOG] %s',
        },
        description: APP_DESCRIPTION,
      }
    }
  }

  return {
    title: 'InoveJuris - Automação Jurídica',
    description: APP_DESCRIPTION,
  }
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
}

export const dynamic = 'force-dynamic';

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Get environment from cookies or env var for consistent SSR
  const cookieStore = await cookies();
  const envCookie = cookieStore.get('app_env')?.value;
  const appEnv: 'production' | 'test' = envCookie === 'test' ? 'test' : 'production';
  // Aparência configurada para a homologação (nunca se aplica à produção).
  const envUi = appEnv === 'test' ? await getEnvAppearance() : null;
  const envUiLayers = envUi ? activeEnvUiLayers(envUi) : [];

  return (
    <html lang="pt-BR" className={cn(jetbrainsMono.variable, playfairDisplay.variable, "font-sans", jakarta.variable)} data-env={appEnv} data-env-ui={envUiLayers.length > 0 ? envUiLayers.join(' ') : undefined}>
      {/* A chave do Gemini nao e mais injetada no cliente. */}
      <body className="font-sans antialiased bg-slate-50 text-slate-900 overflow-x-hidden" suppressHydrationWarning>
        <GeminiLegacyCleanup />
        <ResizeObserverFix />
        <AuthProvider>
          <EnvUiProvider value={envUi}>
            <SettingsProvider>
              <PrivacyProvider>
                <EnvChrome env={appEnv} ui={envUi} />
                <OrganizacaoContextoBanner />
                <SessionMonitor />
                <GlobalSearch />
                <LeadsButton />
                <Toaster position="top-right" richColors />
                {children}
              </PrivacyProvider>
            </SettingsProvider>
          </EnvUiProvider>
        </AuthProvider>
      </body>
    </html>
  )
}
