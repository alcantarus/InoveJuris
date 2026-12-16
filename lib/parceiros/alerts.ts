// F5 — Alertas de ciclo de vida 16/18 e troca guiada de responsável.
// Sem cron novo: `computePartnerAlerts` é puro e a rota GET /api/parceiros/alertas
// calcula na leitura (e grava em partner_alerts quando o SQL F5 foi aplicado,
// com unicidade por cliente+tipo+data-marco). Agendar é decisão posterior.

import { birthdayDate, parseDateOnly } from './capacity'
import type { GuardianEndReason } from './custody'

export type PartnerAlertType = 'aniversario_16' | 'aniversario_18' | 'vinculo_vencendo' | 'menor_sem_responsavel' | 'menor_sem_nascimento'

export interface PartnerAlert {
  client_id: number
  type: PartnerAlertType
  milestone_date: string
  days_until: number
  message: string
}

export interface AlertPerson {
  id: number
  name?: string | null
  birthDate?: string | null
  isMinor?: boolean | null
  capacityStatus?: string | null
  activeGuardianCount?: number
  guardianValidUntil?: string | null
}

const WINDOWS = [90, 30, 0]

function daysBetween(fromIso: string, toIso: string): number {
  const from = parseDateOnly(fromIso)!
  const to = parseDateOnly(toIso)!
  return Math.round((to.getTime() - from.getTime()) / 86_400_000)
}

export function computePartnerAlerts(people: AlertPerson[], reference: Date = new Date()): PartnerAlert[] {
  const today = new Date(Date.UTC(reference.getFullYear(), reference.getMonth(), reference.getDate()))
    .toISOString().slice(0, 10)
  const alerts: PartnerAlert[] = []

  for (const person of people) {
    const emancipated = person.capacityStatus === 'emancipado'
    if (!emancipated) {
      for (const years of [16, 18] as const) {
        const milestone = birthdayDate(person.birthDate, years)
        if (!milestone) continue
        const days = daysBetween(today, milestone)
        if (days < 0 || days > Math.max(...WINDOWS)) continue
        alerts.push({
          client_id: person.id,
          type: years === 16 ? 'aniversario_16' : 'aniversario_18',
          milestone_date: milestone,
          days_until: days,
          message: years === 16
            ? 'Completa 16 anos: representação vira assistência (quem assina muda).'
            : 'Completa 18 anos: encerrar representação com vigência/motivo maioridade e avaliar nova procuração em nome próprio.',
        })
      }
    }

    const age16 = birthdayDate(person.birthDate, 18)
    const isMinor = person.isMinor || (age16 ? today < age16 : false)
    if (isMinor && !person.birthDate) {
      alerts.push({
        client_id: person.id, type: 'menor_sem_nascimento', milestone_date: today, days_until: 0,
        message: 'Menor sem data de nascimento: faixa impúbere/púbere não calculável.',
      })
    }
    if (isMinor && (person.activeGuardianCount ?? 0) === 0) {
      alerts.push({
        client_id: person.id, type: 'menor_sem_responsavel', milestone_date: today, days_until: 0,
        message: 'Menor sem responsável legal vigente vinculado.',
      })
    }
    if (person.guardianValidUntil) {
      const days = daysBetween(today, person.guardianValidUntil)
      if (days >= 0 && days <= 30) {
        alerts.push({
          client_id: person.id, type: 'vinculo_vencendo', milestone_date: person.guardianValidUntil, days_until: days,
          message: 'Vínculo de responsável vencendo em até 30 dias.',
        })
      }
    }
  }
  return alerts.sort((a, b) => a.days_until - b.days_until)
}

/**
 * Troca guiada: valida o encadeamento de vigências sem buraco.
 * O vínculo antigo encerra no dia anterior ao início do novo (ou na data
 * informada), sempre com motivo; documento comprobatório é opcional mas
 * recomendado para falecimento/troca de guarda.
 */
export function planGuardianSwap(input: {
  endReason: GuardianEndReason
  newValidFrom: string
  proofDocumentId?: string | number | null
}): { ok: boolean; reasons: string[]; closeValidUntil: string } {
  const reasons: string[] = []
  const start = parseDateOnly(input.newValidFrom)
  if (!start) reasons.push('Data de início do novo vínculo é obrigatória (yyyy-mm-dd).')
  if ((input.endReason === 'falecimento' || input.endReason === 'troca_guarda') && !input.proofDocumentId) {
    reasons.push('Recomendado anexar documento comprobatório para falecimento/troca de guarda.')
  }
  const close = start ? new Date(start.getTime() - 86_400_000).toISOString().slice(0, 10) : ''
  return { ok: reasons.every(r => r.startsWith('Recomendado')), reasons, closeValidUntil: close }
}
