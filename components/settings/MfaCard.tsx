'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Copy, KeyRound, ShieldCheck, Smartphone } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Card } from '../ui/Card'
import { BTN_DANGER_SOFT, BTN_ICON, BTN_OUTLINE, BTN_PRIMARY, BTN_SECONDARY_SM } from '@/lib/button-styles'

type MfaStatus = { required: boolean; enabled: boolean; confirmed_at: string | null }

async function mfaApi(body: Record<string, unknown>) {
  const response = await fetch('/api/auth/mfa', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data?.error || 'Falha na operação de MFA.')
  return data
}

/**
 * MFA da própria conta (TOTP). O administrador pode EXIGIR a MFA em Usuários;
 * aqui o usuário cadastra o autenticador, vê os códigos de recuperação ou
 * desativa (quando não é exigida).
 */
export function MfaCard() {
  const [status, setStatus] = useState<MfaStatus>({ required: false, enabled: false, confirmed_at: null })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [enroll, setEnroll] = useState<{ secret: string; otpauthUrl: string } | null>(null)
  const [code, setCode] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await mfaApi({ action: 'status' })
      setStatus({ required: data.required === true, enabled: data.enabled === true, confirmed_at: data.confirmed_at || null })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao consultar a MFA.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const begin = async () => {
    setBusy(true)
    setError('')
    try {
      const data = await mfaApi({ action: 'begin' })
      setEnroll({ secret: data.secret, otpauthUrl: data.otpauthUrl })
      setRecoveryCodes(null)
      setCode('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao iniciar o cadastro.')
    } finally {
      setBusy(false)
    }
  }

  const confirm = async () => {
    setBusy(true)
    setError('')
    try {
      const data = await mfaApi({ action: 'confirm', code })
      setRecoveryCodes(data.recoveryCodes || [])
      setEnroll(null)
      setCode('')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código inválido.')
    } finally {
      setBusy(false)
    }
  }

  const disable = async () => {
    if (!window.confirm('Desativar a MFA desta conta? O próximo login não pedirá código.')) return
    setBusy(true)
    setError('')
    try {
      await mfaApi({ action: 'disable' })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao desativar.')
    } finally {
      setBusy(false)
    }
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard indisponível */
    }
  }

  return (
    <Card
      title="Autenticação em Duas Etapas (MFA)"
      description="Proteja sua conta com um código do aplicativo autenticador. Opcional - ative quando quiser."
    >
      {loading ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {status.enabled ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                <CheckCircle2 size={12} /> MFA ativa
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-500">
                <ShieldCheck size={12} /> MFA não configurada
              </span>
            )}
            {status.required && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700">
                <AlertTriangle size={12} /> Exigida no login
              </span>
            )}
          </div>

          {error && (
            <p className="flex items-center gap-1.5 rounded-lg border border-rose-100 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              <AlertTriangle size={13} /> {error}
            </p>
          )}

          {recoveryCodes ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <p className="text-sm font-bold text-amber-900">Guarde seus códigos de recuperação</p>
              <p className="mt-0.5 text-xs text-amber-800">
                Cada código pode ser usado uma vez, caso você perca o aparelho. Eles não serão exibidos novamente.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-1.5 font-mono text-[12px] font-bold text-amber-950 sm:grid-cols-5">
                {recoveryCodes.map((item) => (
                  <span key={item} className="rounded-md bg-white/80 px-2 py-1 text-center">{item}</span>
                ))}
              </div>
              <button type="button" onClick={() => void copy(recoveryCodes.join('\n'))} className={BTN_SECONDARY_SM + ' mt-3 min-h-[44px] md:min-h-0'}>
                <Copy size={14} /> {copied ? 'Copiado!' : 'Copiar códigos'}
              </button>
              <button type="button" onClick={() => setRecoveryCodes(null)} className={BTN_OUTLINE + ' mt-3 sm:ml-2 min-h-[44px] md:min-h-0'}>
                Já guardei
              </button>
            </div>
          ) : enroll ? (
            <div className="rounded-xl border border-[#e3e8f2] bg-white p-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="mx-auto shrink-0 rounded-xl border border-slate-200 bg-white p-3">
                  <QRCodeSVG value={enroll.otpauthUrl} size={148} />
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-sm font-semibold text-slate-800">1. Escaneie o QR code no autenticador</p>
                  <p className="text-xs text-slate-500">
                    Ou digite a chave manualmente:
                  </p>
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                    <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-slate-700">{enroll.secret}</code>
                    <button type="button" onClick={() => void copy(enroll.secret)} className={BTN_ICON + ' grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto'} title="Copiar chave">
                      <Copy size={14} />
                    </button>
                  </div>
                  <p className="text-sm font-semibold text-slate-800">2. Digite o código gerado</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      name="one-time-code" autoComplete="one-time-code"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="000000"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="min-h-[44px] w-36 max-w-full rounded-xl border border-[#e3e8f2] px-3 py-2 text-center font-mono text-lg tracking-[0.3em] outline-none focus:border-blue-400 md:min-h-0"
                    />
                    <button
                      type="button"
                      onClick={() => void confirm()}
                      disabled={busy || code.length !== 6}
                      className={BTN_PRIMARY + ' disabled:cursor-not-allowed disabled:opacity-40 min-h-[44px] md:min-h-0'}
                    >
                      <CheckCircle2 size={15} /> Confirmar
                    </button>
                    <button type="button" onClick={() => { setEnroll(null); setCode('') }} className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}>
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : status.enabled ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void disable()} disabled={busy || status.required} className={BTN_DANGER_SOFT + ' min-h-[44px] md:min-h-0'}>
                <Smartphone size={14} /> Desativar MFA
              </button>
              {status.required && (
                <span className="text-xs text-slate-500">
                  Desligue a chave “MFA no login” em Organização → Pessoas antes de remover.
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void begin()} disabled={busy} className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}>
                <KeyRound size={15} /> Ativar MFA
              </button>
              <span className="text-xs text-slate-500">Google Authenticator, Microsoft Authenticator e similares.</span>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
