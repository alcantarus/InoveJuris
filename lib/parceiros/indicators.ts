// Indicadores -> papel `indicador` sem quebrar comissão/pagamento/portal.
//
// Estratégia de compatibilidade (pré e pós-SQL):
// - `indicators` NÃO é apagada nem renomeada; `contracts.indicator_id`,
//   `commission_payments.indicator_id`, `indicator_tokens.indicator_id`,
//   a RPC app_register_commission_payment, as views vw_indicator_commission_status
//   / vw_portal_commission_details e o portal por token seguem intactos.
// - O SQL F1 adiciona `indicators.client_id` (FK p/ clients, anulável) e
//   concede o papel `indicador` à pessoa correspondente quando a unificação
//   por documento normalizado é inequívoca. Conflitos vão para
//   partner_migration_conflicts (revisão humana, nunca mesclar automático).
// - Indicador novo criado pelo módulo Parceiros nasce como pessoa + papel
//   + linha em `indicators` ligada (client_id), para o fluxo atual funcionar.
// - Leitura unificada: pessoa com papel indicador OU linha legada em
//   indicators sem client_id (ainda não unificada) — ver `mergeIndicatorViews`.

import { normalizeDocument } from './document'

export interface LegacyIndicator {
  id: number
  name: string
  cpf?: string | null
  email?: string | null
  phone?: string | null
  pixKey?: string | null
  data_nascimento?: string | null
  organization_id?: string | null
  environment?: string | null
  client_id?: number | null
}

export interface PersonForMigration {
  id: number
  name: string
  document?: string | null
  document_normalized?: string | null
  organization_id?: string | null
  environment?: string | null
}

export type IndicatorMigrationAction =
  | { kind: 'link_existing_person'; indicator_id: number; client_id: number; document_normalized: string }
  | { kind: 'create_person'; indicator_id: number; document_normalized: string | null }
  | { kind: 'already_linked'; indicator_id: number; client_id: number }
  | { kind: 'conflict'; indicator_id: number; document_normalized: string; candidate_client_ids: number[]; reason: string }

const scopeKey = (org?: string | null, env?: string | null) => `${org || ''}|${env || ''}`

/**
 * Plano de migração (puro, testável com fixtures). Espelha o SQL F1:
 * unifica só quando há exatamente 1 pessoa e 1 indicador com o documento
 * no mesmo escopo org+ambiente. Sem documento: cria pessoa nova a partir
 * do indicador (não há com quem confundir). Documento repetido: conflito.
 */
export function planIndicatorMigration(
  indicators: LegacyIndicator[],
  people: PersonForMigration[],
): IndicatorMigrationAction[] {
  const peopleByDoc = new Map<string, PersonForMigration[]>()
  for (const person of people) {
    const doc = person.document_normalized || normalizeDocument(person.document)
    if (!doc) continue
    const key = `${scopeKey(person.organization_id, person.environment)}|${doc}`
    peopleByDoc.set(key, [...(peopleByDoc.get(key) || []), person])
  }
  const indicatorsByDoc = new Map<string, LegacyIndicator[]>()
  for (const indicator of indicators) {
    const doc = normalizeDocument(indicator.cpf)
    if (!doc) continue
    const key = `${scopeKey(indicator.organization_id, indicator.environment)}|${doc}`
    indicatorsByDoc.set(key, [...(indicatorsByDoc.get(key) || []), indicator])
  }

  return indicators.map(indicator => {
    if (indicator.client_id) {
      return { kind: 'already_linked', indicator_id: indicator.id, client_id: indicator.client_id }
    }
    const doc = normalizeDocument(indicator.cpf)
    if (!doc) return { kind: 'create_person', indicator_id: indicator.id, document_normalized: null }
    const key = `${scopeKey(indicator.organization_id, indicator.environment)}|${doc}`
    const candidates = peopleByDoc.get(key) || []
    const sameDocIndicators = indicatorsByDoc.get(key) || []
    if (candidates.length === 1 && sameDocIndicators.length === 1) {
      return { kind: 'link_existing_person', indicator_id: indicator.id, client_id: candidates[0].id, document_normalized: doc }
    }
    if (candidates.length === 0 && sameDocIndicators.length === 1) {
      return { kind: 'create_person', indicator_id: indicator.id, document_normalized: doc }
    }
    return {
      kind: 'conflict',
      indicator_id: indicator.id,
      document_normalized: doc,
      candidate_client_ids: candidates.map(c => c.id),
      reason: candidates.length > 1
        ? 'Mais de uma pessoa com o mesmo documento no escopo.'
        : 'Mais de um indicador com o mesmo documento no escopo.',
    }
  })
}

export interface IndicatorView {
  indicator_id: number | null
  client_id: number | null
  name: string
  document: string | null
  email: string | null
  phone: string | null
  pixKey: string | null
  linked: boolean
}

/** Lista unificada pré/pós migração, sem duplicar quem já foi ligado. */
export function mergeIndicatorViews(
  indicators: LegacyIndicator[],
  peopleWithRole: Array<{ id: number; name: string; document?: string | null; email?: string | null; phone?: string | null }>,
): IndicatorView[] {
  const byClient = new Map<number, LegacyIndicator>()
  for (const indicator of indicators) if (indicator.client_id) byClient.set(indicator.client_id, indicator)

  const views: IndicatorView[] = indicators.map(indicator => ({
    indicator_id: indicator.id,
    client_id: indicator.client_id ?? null,
    name: indicator.name,
    document: indicator.cpf ?? null,
    email: indicator.email ?? null,
    phone: indicator.phone ?? null,
    pixKey: indicator.pixKey ?? null,
    linked: Boolean(indicator.client_id),
  }))

  for (const person of peopleWithRole) {
    if (byClient.has(person.id)) continue
    views.push({
      indicator_id: null,
      client_id: person.id,
      name: person.name,
      document: person.document ?? null,
      email: person.email ?? null,
      phone: person.phone ?? null,
      pixKey: null,
      linked: false,
    })
  }
  return views
}
