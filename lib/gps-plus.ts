// GPS Plus — carteira de GPS do Contratos Synapse (mockup aprovado).
// O escritório adianta a guia (caso normal: salário-maternidade) e nasce
// uma parcela separada de reembolso GPS no contrato, sem comissão.
// Sem conta/saldo de cliente e SEM integração de saída com o Fluxo de
// Caixa: a saída do pagamento da GPS é lançamento manual de Al. O
// reembolso recebido entra pela parcela, em categoria própria.

import { day, money, norm, type GpsGuideRow } from './contratos-synapse'

export type GpsGuideStatus =
  | 'a_pagar' | 'paga_escritorio' | 'aguardando_beneficio'
  | 'reembolsada' | 'paga_cliente' | 'cancelada'

export const GPS_STATUS_LABEL: Record<string, string> = {
  a_pagar: 'A pagar',
  vencida: 'Vencida',
  paga_escritorio: 'Adiantada pelo escritório',
  aguardando_beneficio: 'Aguardando benefício',
  reembolsada: 'Reembolsada',
  paga_cliente: 'Paga pelo cliente',
  cancelada: 'Cancelada',
}

export function guideDisplayStatus(g: GpsGuideRow, today: string): string {
  const s = norm(g.status) || 'a_pagar'
  if (s === 'a_pagar' && day(g.due_date) && day(g.due_date) < today) return 'vencida'
  return s
}

/** Saldo da guia ainda aguardando reembolso. */
export function guideOpenBalance(g: GpsGuideRow): number {
  const s = norm(g.status)
  if (s !== 'paga_escritorio' && s !== 'aguardando_beneficio') return 0
  return Math.max(0, money(g.paid_amount ?? g.amount) - money(g.reimbursed_amount))
}

export const isGuideOpen = (g: GpsGuideRow) => guideOpenBalance(g) > 0.005
export const isGuideToPay = (g: GpsGuideRow) => norm(g.status) === 'a_pagar'

export type CarteiraFilter = 'todas' | 'a_pagar' | 'vencidas' | 'aguardando' | 'reembolsadas'
export const CARTEIRA_FILTERS: { key: CarteiraFilter; label: string }[] = [
  { key: 'todas', label: 'Todas' },
  { key: 'a_pagar', label: 'A pagar' },
  { key: 'vencidas', label: 'Vencidas' },
  { key: 'aguardando', label: 'Aguardando reembolso' },
  { key: 'reembolsadas', label: 'Reembolsadas' },
]

export function matchesCarteira(g: GpsGuideRow, filter: CarteiraFilter, today: string): boolean {
  switch (filter) {
    case 'a_pagar': return isGuideToPay(g)
    case 'vencidas': return guideDisplayStatus(g, today) === 'vencida'
    case 'aguardando': return isGuideOpen(g)
    case 'reembolsadas': return ['reembolsada', 'paga_cliente'].includes(norm(g.status))
    default: return norm(g.status) !== 'cancelada'
  }
}

/** Competência MM/AAAA válida (ex.: 01/2027). */
export function validCompetence(v: string): boolean {
  const m = /^(\d{2})\/(\d{4})$/.exec(v.trim())
  if (!m) return false
  const month = Number(m[1])
  return month >= 1 && month <= 12
}

export interface GpsGuideInput {
  contractId: number
  competence: string
  dueDate: string
  amount: number
  paidBy: 'escritorio' | 'cliente'
  paidDate?: string
  paidAmount?: number
  guideFile?: string
  receiptFile?: string
  notes?: string
  awaitingBenefit?: boolean
}

export function validateGpsGuide(input: GpsGuideInput): string | null {
  if (!input.contractId) return 'Selecione o contrato da guia.'
  if (!validCompetence(input.competence)) return 'Informe a competência no formato MM/AAAA.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return 'Informe o vencimento da guia.'
  if (!(input.amount > 0)) return 'Informe o valor da guia, maior que zero.'
  if (input.paidDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.paidDate)) {
    return 'Informe a data do pagamento da guia.'
  }
  return null
}

/** Categoria própria do reembolso GPS, quando existir no cadastro. */
export function pickGpsCategory<T extends { id: number | string; name?: string | null }>(
  categories: T[],
): T | null {
  const byName = categories.find((c) => /reembolso\s*gps/i.test(String(c.name || '')))
  if (byName) return byName
  return categories.find((c) => /\bgps\b/i.test(String(c.name || ''))) || null
}

const bigintOrNull = (v: string | number | null | undefined) => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}

export interface ScopeArgs { environment: string; organizationId: string; userId?: string | number | null }

export function buildLancarGpsArgs(input: GpsGuideInput & ScopeArgs & { idempotencyKey: string }) {
  return {
    p_contract_id: input.contractId,
    p_competence: input.competence.trim(),
    p_due_date: input.dueDate,
    p_amount: input.amount,
    p_paid_by: input.paidBy,
    p_paid_date: input.paidDate || null,
    p_paid_amount: input.paidAmount ?? null,
    p_guide_file: input.guideFile?.trim() || null,
    p_receipt_file: input.receiptFile?.trim() || null,
    p_notes: input.notes?.trim() || null,
    p_awaiting_benefit: Boolean(input.awaitingBenefit),
    p_user_id: bigintOrNull(input.userId),
    p_idempotency_key: input.idempotencyKey,
    p_environment: input.environment,
    p_organization_id: input.organizationId,
  }
}

export function buildPagarGuiaArgs(input: {
  guideId: number; paidBy: 'escritorio' | 'cliente'; paidDate: string
  paidAmount: number; receiptFile?: string
} & ScopeArgs & { idempotencyKey: string }) {
  return {
    p_guide_id: input.guideId,
    p_paid_by: input.paidBy,
    p_paid_date: input.paidDate,
    p_paid_amount: input.paidAmount,
    p_receipt_file: input.receiptFile?.trim() || null,
    p_user_id: bigintOrNull(input.userId),
    p_idempotency_key: input.idempotencyKey,
    p_environment: input.environment,
    p_organization_id: input.organizationId,
  }
}

export function buildDeferirArgs(input: {
  contractId: number; status: string; date?: string; nb?: string; protocol?: string
} & ScopeArgs) {
  return {
    p_contract_id: input.contractId,
    p_status: input.status,
    p_date: input.date || null,
    p_nb: input.nb?.trim() || null,
    p_protocol: input.protocol?.trim() || null,
    p_user_id: bigintOrNull(input.userId),
    p_environment: input.environment,
    p_organization_id: input.organizationId,
  }
}

export function buildAssinaturaArgs(input: {
  contractId: number; kind: 'contrato' | 'procuracao'; signed: boolean
  date?: string; file?: string
} & ScopeArgs) {
  return {
    p_contract_id: input.contractId,
    p_kind: input.kind,
    p_signed: input.signed,
    p_date: input.date || null,
    p_file: input.file?.trim() || null,
    p_user_id: bigintOrNull(input.userId),
    p_environment: input.environment,
    p_organization_id: input.organizationId,
  }
}

export function buildProrrogarArgs(input: {
  installmentId: number; newDueDate: string; reason: string
} & ScopeArgs) {
  return {
    p_installment_id: input.installmentId,
    p_new_due_date: input.newDueDate,
    p_reason: input.reason.trim(),
    p_user_id: bigintOrNull(input.userId),
    p_environment: input.environment,
    p_organization_id: input.organizationId,
  }
}

export type RpcParse<T> = { ok: true; result: T } | { ok: false; error: string }

export function parseGpsRpc<T extends Record<string, unknown>>(
  data: any, fallbackError: string,
): RpcParse<T & { replayed: boolean }> {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Resposta inesperada do banco. Nada foi confirmado.' }
  }
  if (data.success === false) {
    return { ok: false, error: String(data.error || fallbackError) }
  }
  return { ok: true, result: { ...data, replayed: Boolean(data.replayed) } }
}

/** Degradação honesta: sem o SQL aplicado, nada é gravado e a tela avisa. */
export const GPS_SQL_MISSING_MESSAGE =
  'Contratos Synapse / GPS Plus ainda não aplicado no banco. Rode o SQL docs/SQL-CONTRATOS-SYNAPSE-GPS-FORWARD-20261216.sql e tente de novo — nada foi gravado.'

export function isMissingRelation(error: any): boolean {
  const text = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`.toLowerCase()
  return error?.code === 'PGRST202' || error?.code === '42883' || error?.code === '42P01'
    || error?.code === 'PGRST205' || text.includes('could not find the function')
    || text.includes('does not exist') || text.includes('schema cache')
}
