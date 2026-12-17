'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FlaskConical,
  Lock,
  RotateCcw,
  Save,
  ShieldAlert,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import { getAppEnv } from '@/lib/env'
import { useSettings } from '@/components/providers/SettingsProvider'
import {
  ENV_UI_DEFAULTS,
  ENV_UI_GROUP_ORDER,
  ENV_UI_GROUP_TITLES,
  ENV_UI_ITEMS,
  ENV_UI_LOCKED,
  ENV_UI_PRESETS,
  activeEnvUiLayers,
  matchEnvUiPreset,
  presetEnvUi,
  resolveEnvUi,
  sameEnvUi,
  type EnvUiConfig,
  type EnvUiLayer,
} from '@/lib/env-appearance'
import { cn } from '@/lib/utils'
import { BTN_PRIMARY } from '@/lib/button-styles'
import { SettingsCard } from './SettingsCard'
import { SettingsPill } from './SettingsPill'
import { EnvironmentIdentityPreview } from './EnvironmentIdentityPreview'

const PRESET_LABELS: Record<keyof typeof ENV_UI_PRESETS, string> = {
  minimo: 'Mínimo',
  recomendado: 'Recomendado',
  maximo: 'Máximo',
}

/**
 * Configuração da identidade visual da homologação.
 *
 * Só aparece para superadmin e só permite salvar quando o ambiente atual é
 * `test` (a rota grava sempre a linha global de `test`; ver
 * /api/settings/environment-appearance).
 */
export function EnvironmentIdentityTab() {
  const { user } = useAuth()
  const { settings, loading, refreshSettings } = useSettings()
  const router = useRouter()

  const [env, setEnv] = useState<string | null>(null)
  useEffect(() => setEnv(getAppEnv()), [])

  const saved = useMemo(
    () => resolveEnvUi(settings.environment_appearance),
    [settings.environment_appearance]
  )
  const [draft, setDraft] = useState<EnvUiConfig>(saved)
  useEffect(() => setDraft(saved), [saved])

  const [saving, setSaving] = useState(false)
  const [showSuccess, setShowSuccess] = useState(false)

  const isSuperadmin = user?.is_superadmin === true
  const isTest = env === 'test'
  const dirty = !sameEnvUi(draft, saved)
  const activePreset = matchEnvUiPreset(draft)
  const activeCount = activeEnvUiLayers(draft).length

  const toggle = (layer: EnvUiLayer) => {
    if (ENV_UI_LOCKED.includes(layer)) return
    setDraft((previous) => resolveEnvUi({ ...previous, [layer]: !previous[layer] }))
  }

  const save = async () => {
    if (saving || !dirty || !isTest) return
    setSaving(true)
    try {
      const response = await fetch('/api/settings/environment-appearance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      const payload = response.headers.get('content-type')?.includes('application/json')
        ? await response.json().catch(() => null)
        : null

      if (!response.ok) {
        throw new Error(payload?.error || `Falha ao salvar (${response.status}).`)
      }

      await refreshSettings()
      router.refresh()
      setShowSuccess(true)
      setTimeout(() => setShowSuccess(false), 4000)
      toast.success('Identidade da homologação atualizada.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao salvar a configuração.')
    } finally {
      setSaving(false)
    }
  }

  if (!isSuperadmin) {
    return (
      <div className="rounded-2xl border border-[#e3e8f2] bg-white p-4 sm:p-10 text-center">
        <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-slate-300" />
        <h2 className="text-lg font-bold text-slate-900">Acesso restrito</h2>
        <p className="mt-1 text-sm text-slate-500">
          Apenas superadministradores podem ajustar a identidade do ambiente.
        </p>
      </div>
    )
  }

  return (
    <div className="grid gap-3 sm:gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0 space-y-4 sm:space-y-6">
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 sm:px-5 py-4 text-amber-900">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-sm leading-relaxed">
            <p className="font-bold">Estas opções valem apenas para a base de homologação.</p>
            <p className="mt-0.5 text-amber-800/80">
              A produção ignora qualquer configuração salva aqui. A faixa com texto e o selo ao
              lado do logo são sempre exibidos e não podem ser desligados.
            </p>
          </div>
        </div>

        {env !== null && !isTest && (
          <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 sm:px-5 py-4 text-rose-800">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
            <div className="text-sm leading-relaxed">
              <p className="font-bold">Você está na produção.</p>
              <p className="mt-0.5">
                Entre na homologação (menu do usuário → Organização / ambiente) para ajustar
                estas camadas.
              </p>
            </div>
          </div>
        )}

        <SettingsCard
          title="Camadas de sinalização"
          description="Ligue e desligue o que aparece na homologação. A prévia ao lado mostra o resultado em tempo real."
          icon={FlaskConical}
          actions={
            <SettingsPill tone="amber" dot>
              {activeCount} ativas
            </SettingsPill>
          }
        >
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {(Object.keys(ENV_UI_PRESETS) as Array<keyof typeof ENV_UI_PRESETS>).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setDraft(presetEnvUi(preset))}
                className={cn(
                  'inline-flex min-h-[44px] items-center rounded-lg border px-3 py-1.5 text-[11px] font-bold transition-colors md:min-h-0',
                  activePreset === preset
                    ? 'border-orange-300 bg-orange-50 text-orange-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                )}
              >
                {PRESET_LABELS[preset]}
              </button>
            ))}
            {activePreset === null && (
              <span className="rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-[11px] font-semibold text-slate-400">
                Personalizado
              </span>
            )}
          </div>

          {ENV_UI_GROUP_ORDER.map((group) => {
            const items = ENV_UI_ITEMS.filter((item) => item.group === group)
            if (items.length === 0) return null

            return (
              <div key={group} className="mb-5 last:mb-0">
                <p className="mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
                  {ENV_UI_GROUP_TITLES[group]}
                </p>
                <div className="rounded-xl border border-[#eef2f8] px-3">
                  {items.map((item) => {
                    const locked = ENV_UI_LOCKED.includes(item.id)
                    const checked = draft[item.id]

                    return (
                      <div
                        key={item.id}
                        className="flex items-start gap-3 border-b border-[#eef2f8] py-3 last:border-0"
                      >
                        <button
                          type="button"
                          role="switch"
                          aria-checked={checked}
                          aria-label={item.label}
                          disabled={locked || loading}
                          onClick={() => toggle(item.id)}
                          className={cn(
                            'relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors',
                            checked ? 'bg-orange-500' : 'bg-slate-300',
                            locked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
                          )}
                        >
                          <span
                            className={cn(
                              'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all',
                              checked ? 'left-[18px]' : 'left-0.5'
                            )}
                          />
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-[12.5px] font-bold text-[#16263f]">{item.label}</p>
                            {item.existing && (
                              <span className="rounded-full border border-blue-200 bg-blue-50 px-1.5 py-px text-[7.5px] font-extrabold uppercase tracking-wide text-blue-700">
                                Já existe
                              </span>
                            )}
                            {locked && (
                              <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-px text-[7.5px] font-extrabold uppercase tracking-wide text-amber-700">
                                <Lock size={7} />
                                Sempre ativo
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-[#6f83a0]">
                            {item.description}
                          </p>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </SettingsCard>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {showSuccess && (
            <SettingsPill tone="green" dot className="animate-in fade-in slide-in-from-right-2">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Configuração salva
            </SettingsPill>
          )}
          {dirty && !showSuccess && (
            <span className="text-[11px] font-semibold text-amber-600">Alterações não salvas</span>
          )}
          <button
            type="button"
            onClick={() => setDraft(resolveEnvUi(ENV_UI_DEFAULTS))}
            disabled={saving}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-60 md:min-h-0 sm:flex-none"
          >
            <RotateCcw size={14} />
            Restaurar padrão
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || loading || !dirty || !isTest}
            className={cn(BTN_PRIMARY, 'disabled:cursor-not-allowed disabled:opacity-50 min-h-[44px] md:min-h-0')}
          >
            <Save size={14} />
            {saving ? 'Salvando...' : 'Salvar na homologação'}
          </button>
        </div>
      </div>

      <div className="min-w-0 space-y-3 self-start xl:sticky xl:top-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
            <Eye size={14} className="text-slate-400" />
            Prévia ao vivo
          </h3>
          <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[8px] font-extrabold uppercase tracking-wide text-orange-700">
            Somente homologação
          </span>
        </div>
        <EnvironmentIdentityPreview config={draft} />
        <p className="text-[11px] leading-relaxed text-slate-500">
          Prévia ilustrativa com os mesmos componentes visuais. Nada aqui é aplicado ao sistema
          até você salvar.
        </p>
      </div>
    </div>
  )
}
