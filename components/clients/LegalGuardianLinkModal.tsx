'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, Link2, Loader2, X } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { BtnAcao } from '@/components/BtnAcao'
import { GuardianPicker, type GuardianCandidate } from '@/components/clients/GuardianPicker'
import { supabase } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { useAuth } from '@/lib/auth'
import {
  GUARDIAN_RELATIONSHIP_OPTIONS,
  GUARDIANSHIP_OPTIONS,
  getGuardianRelationshipOption,
  normalizeGuardianLink,
  saveClientGuardians,
  type GuardianLink,
} from '@/lib/client-guardians'

interface LegalGuardianLinkModalProps {
  isOpen: boolean
  onClose: () => void
  minor: { id: number; name: string } | null
  existingGuardians?: GuardianLink[]
  onSaved?: (guardians: GuardianLink[]) => void
}

/**
 * Converte o representante legado (texto) em um vínculo com outro cliente
 * cadastrado. Grava em client_relationships via save_client_guardians e limpa
 * o campo legado legalRepresentative do menor.
 */
export function LegalGuardianLinkModal({
  isOpen,
  onClose,
  minor,
  existingGuardians = [],
  onSaved,
}: LegalGuardianLinkModalProps) {
  const { user } = useAuth()
  const [pick, setPick] = useState<GuardianCandidate | null>(null)
  const [relationshipKey, setRelationshipKey] = useState('mae')
  const [guardianshipType, setGuardianshipType] = useState('')
  const [isPrimary, setIsPrimary] = useState(true)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const normalizedGuardians = useMemo(
    () => existingGuardians.map(normalizeGuardianLink),
    [existingGuardians]
  )
  const hasExistingGuardians = normalizedGuardians.length > 0

  useEffect(() => {
    if (!isOpen) return
    setPick(null)
    setRelationshipKey('mae')
    setGuardianshipType('')
    setIsPrimary(!hasExistingGuardians)
    setError('')
  }, [isOpen, minor?.id, hasExistingGuardians])

  const handleSave = async () => {
    if (!minor) return
    if (!pick) {
      setError('Selecione o cliente responsável.')
      return
    }
    if (Number(pick.id) === Number(minor.id)) {
      setError('O responsável não pode ser o próprio menor.')
      return
    }
    if (normalizedGuardians.some(link => Number(link.related_client_id) === Number(pick.id))) {
      setError('Este responsável já está vinculado a este cliente.')
      return
    }

    const option = getGuardianRelationshipOption(relationshipKey)
    setIsSaving(true)
    setError('')

    try {
      // O responsável precisa existir no mesmo ambiente do menor.
      const { data: exists, error: existsError } = await supabase
        .from('clients')
        .select('id')
        .eq('id', pick.id)
        .eq('environment', getAppEnv())
        .maybeSingle()
      if (existsError) throw existsError
      if (!exists) {
        setError('Responsável não encontrado neste ambiente.')
        return
      }

      const base = isPrimary
        ? normalizedGuardians.map(link => ({ ...link, is_primary: false }))
        : normalizedGuardians
      const next: GuardianLink[] = [
        ...base,
        {
          related_client_id: Number(pick.id),
          guardian_name: pick.name,
          guardian_document: pick.document,
          relationship_type: option.type,
          relationship_label: option.text,
          guardianship_type: guardianshipType || null,
          is_primary: isPrimary || base.length === 0,
        },
      ]

      const { error: saveError } = await saveClientGuardians(
        minor.id,
        next,
        getAppEnv(),
        user?.id ?? null
      )
      if (saveError) {
        setError(saveError)
        return
      }

      // O vínculo passa a ser a fonte da verdade; remove o texto legado.
      const { error: legacyError } = await supabase
        .from('clients')
        .update({ legalRepresentative: null })
        .eq('id', minor.id)
      if (legacyError) {
        console.error('Erro ao limpar representante legado:', legacyError)
      }

      onSaved?.(next)
      onClose()
    } catch (saveError: any) {
      setError(saveError?.message || 'Erro ao vincular responsável.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Vincular responsável" className="max-w-xl z-[60]">
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4">
          <Link2 size={18} className="mt-0.5 shrink-0 text-blue-600" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-blue-900">Representante legado</p>
            <p className="text-xs leading-relaxed text-blue-800">
              {minor ? (
                <>
                  Vincule o responsável legal do menor <strong>{minor.name}</strong> a um cliente já
                  cadastrado. O texto legado será removido do cadastro do menor.
                </>
              ) : (
                'Selecione o cliente para vincular o responsável.'
              )}
            </p>
            <p className="mt-1 text-[11px] text-blue-700">A vinculação é registrada automaticamente na auditoria do sistema.</p>
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
            Responsável
          </label>
          <GuardianPicker
            excludeId={minor?.id}
            excludeIds={normalizedGuardians.map(link => link.related_client_id)}
            onSelect={candidate => {
              setPick(candidate)
              setError('')
            }}
          />
          {pick && (
            <p className="mt-1 text-xs font-semibold text-emerald-700">
              Selecionado: {pick.name}
              {pick.document ? ` · ${pick.document}` : ''}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              Parentesco
            </label>
            <select
              value={relationshipKey}
              onChange={event => setRelationshipKey(event.target.value)}
              className="w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
            >
              {GUARDIAN_RELATIONSHIP_OPTIONS.map(option => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              Tipo de guarda (opcional)
            </label>
            <select
              value={guardianshipType}
              onChange={event => setGuardianshipType(event.target.value)}
              className="w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
            >
              {GUARDIANSHIP_OPTIONS.map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            checked={isPrimary}
            onChange={event => setIsPrimary(event.target.checked)}
          />
          Responsável principal
        </label>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
          >
            <X size={16} />
            Cancelar
          </button>
          <BtnAcao
            slug="clients.update"
            onClick={() => void handleSave()}
            disabled={isSaving || !pick}
            className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
          >
            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} strokeWidth={3} />}
            {isSaving ? 'Salvando...' : 'Salvar vínculo'}
          </BtnAcao>
        </div>
      </div>
    </Modal>
  )
}
