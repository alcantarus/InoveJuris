// Despesas financiadas do Contratos Synapse (mockup aprovado por Al em
// 16/12/2026). Generaliza o modelo da GPS Plus: cada despesa adiantada
// (GPS, autenticação, xerox, deslocamento, combustível, extrajudicial ou outra) vira uma
// parcela própria de reembolso ao lado das de honorários, sem comissão.
// A parcela usa kind = 'gps_reembolso' + expense_id (decisão registrada no
// SQL): assim salvar contrato, receber, prorrogar, estornar e cancelar
// tratam a despesa exatamente como o reembolso GPS, sem afrouxar nenhuma
// trava — e a tela distingue despesa de GPS pelo expense_id.
// Sem conta/saldo de cliente e SEM saída automática no Fluxo de Caixa:
// a saída do adiantamento é lançamento manual de Al, como na GPS.

import { day, money, norm, type ExpenseRow } from './contratos-synapse'

export type ExpenseType =
  | 'gps' | 'autenticacao' | 'xerox' | 'deslocamento' | 'combustivel' | 'extrajudicial' | 'outra'

export const EXPENSE_TYPES: { key: ExpenseType; label: string }[] = [
  { key: 'gps', label: 'GPS' },
  { key: 'autenticacao', label: 'Autenticação' },
  { key: 'xerox', label: 'Xerox / cópias' },
  { key: 'deslocamento', label: 'Deslocamento' },
  { key: 'combustivel', label: 'Combustível' },
  { key: 'extrajudicial', label: 'Extrajudicial' },
  { key: 'outra', label: 'Outra despesa' },
]

export const expenseTypeLabel = (t?: string | null): string =>
  EXPENSE_TYPES.find((x) => x.key === norm(t))?.label || 'Despesa'

export type AdvancedBy = 'escritorio' | 'cliente' | 'outro'

export const ADVANCED_BY_LABEL: Record<AdvancedBy, string> = {
  escritorio: 'Escritório adiantou',
  cliente: 'Cliente adiantou',
  outro: 'Outra pessoa adiantou',
}

export const EXPENSE_STATUS_LABEL: Record<string, string> = {
  aguardando_reembolso: 'Aguardando reembolso',
  reembolsada: 'Reembolsada',
  cancelada: 'Cancelada',
}

export function expenseDisplayStatus(e: ExpenseRow, today: string): string {
  const s = norm(e.status) || 'aguardando_reembolso'
  if (s === 'aguardando_reembolso' && day(e.due_date) && day(e.due_date) < today) {
    return 'vencida'
  }
  return s
}

/** Saldo da despesa ainda aguardando reembolso. */
export function expenseOpenBalance(e: ExpenseRow): number {
  if (norm(e.status) === 'cancelada') return 0
  return Math.max(0, money(e.amount) - money(e.reimbursed_amount))
}

export const isExpenseOpen = (e: ExpenseRow) => expenseOpenBalance(e) > 0.005

export interface ExpenseInput {
  contractId: number
  type: ExpenseType
  description: string
  amount: number
  advancedDate: string
  dueDate: string
  advancedBy: AdvancedBy
  advancedByName?: string
  receiptFile?: string
  receiptFileId?: string
  notes?: string
}

export function validateExpense(input: ExpenseInput): string | null {
  if (!input.contractId) return 'Selecione o contrato da despesa.'
  if (!EXPENSE_TYPES.some((t) => t.key === input.type)) return 'Escolha o tipo da despesa.'
  if (!input.description.trim()) return 'Descreva a despesa (ex.: autenticação de documentos no cartório).'
  if (!(input.amount > 0)) return 'Informe o valor adiantado, maior que zero.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.advancedDate)) return 'Informe a data do adiantamento.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return 'Informe o vencimento do reembolso.'
  if (input.dueDate < input.advancedDate) {
    return 'O vencimento do reembolso não pode ser antes da data do adiantamento.'
  }
  if (!['escritorio', 'cliente', 'outro'].includes(input.advancedBy)) {
    return 'Informe quem adiantou a despesa.'
  }
  if (input.advancedBy === 'outro' && !String(input.advancedByName || '').trim()) {
    return 'Informe o nome de quem adiantou a despesa.'
  }
  return null
}

/** Categoria própria do reembolso de despesa, quando existir no cadastro. */
export function pickExpenseCategory<T extends { id: number | string; name?: string | null }>(
  categories: T[],
): T | null {
  const byName = categories.find((c) => /reembolso.*despesa|despesa.*reembolso/i.test(String(c.name || '')))
  if (byName) return byName
  return categories.find((c) => /reembolso/i.test(String(c.name || ''))) || null
}

const bigintOrNull = (v: string | number | null | undefined) => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}

export interface ExpenseScopeArgs {
  environment: string; organizationId: string; userId?: string | number | null
}

export function buildLancarDespesaArgs(
  input: ExpenseInput & ExpenseScopeArgs & { idempotencyKey: string },
) {
  return {
    p_contract_id: input.contractId,
    p_type: input.type,
    p_description: input.description.trim(),
    p_amount: input.amount,
    p_advanced_date: input.advancedDate,
    p_due_date: input.dueDate,
    p_advanced_by: input.advancedBy,
    p_advanced_by_name: input.advancedBy === 'outro'
      ? String(input.advancedByName || '').trim() || null : null,
    p_receipt_file: input.receiptFile?.trim() || null,
    p_receipt_file_id: input.receiptFileId?.trim() || null,
    p_notes: input.notes?.trim() || null,
    p_user_id: bigintOrNull(input.userId),
    p_idempotency_key: input.idempotencyKey,
    p_environment: input.environment,
    p_organization_id: input.organizationId,
  }
}

export type DespesaRpcParse<T> = { ok: true; result: T } | { ok: false; error: string }

export function parseDespesaRpc<T extends Record<string, unknown>>(
  data: any, fallbackError: string,
): DespesaRpcParse<T & { replayed: boolean }> {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Resposta inesperada do banco. Nada foi confirmado.' }
  }
  if (data.success === false) {
    return { ok: false, error: String(data.error || fallbackError) }
  }
  return { ok: true, result: { ...data, replayed: Boolean(data.replayed) } }
}

/** Degradação honesta: sem o SQL aplicado, nada é gravado e a tela avisa. */
export const DESPESAS_SQL_MISSING_MESSAGE =
  'Despesas financiadas ainda não aplicadas no banco. Rode o SQL docs/SQL-DESPESAS-FINANCIADAS-FORWARD-20261216.sql e tente de novo — nada foi gravado.'

/**
 * Comprovante no Acervo: reusa a rota existente /api/files (módulo
 * contratos, pasta do cliente) — sessão de envio no servidor, bytes direto
 * para o Drive, conferência e índice `files` no complete. Devolve o id do
 * índice e o nome final; qualquer falha lança erro legível e NADA da
 * despesa é gravado (quem chama só lança a despesa depois do upload).
 */
export async function uploadReceiptToAcervo(input: {
  file: File; clientId?: number | null; documentType?: string
}): Promise<{ fileId: string; fileName: string }> {
  const { file } = input
  const sessionRes = await fetch('/api/files', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'upload_session',
      module: 'contratos',
      purpose: 'comprovante_despesa',
      name: file.name,
      mime: file.type || 'application/octet-stream',
      size: file.size,
      client_id: input.clientId ?? null,
    }),
  })
  const session = await sessionRes.json().catch(() => null)
  if (!sessionRes.ok || !session?.success) {
    throw new Error(session?.error
      || 'Não foi possível preparar o envio do comprovante para o Acervo. Nada foi gravado.')
  }

  const putRes = await fetch(session.upload_url, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'Content-Range': `bytes 0-${file.size - 1}/${file.size}`,
    },
    body: file,
  })
  const driveFile = await putRes.json().catch(() => null)
  if (!putRes.ok || !driveFile?.id) {
    throw new Error('O envio do comprovante para o Acervo falhou. Nada foi gravado — tente de novo ou remova o arquivo.')
  }

  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  const sha256 = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0')).join('')

  const completeRes = await fetch('/api/files', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'complete',
      module: 'contratos',
      purpose: 'comprovante_despesa',
      storage_route: session.storage_route,
      file_id: session.file_id,
      drive_file_id: driveFile.id,
      folder_id: session.folder_id,
      name: file.name,
      mime: file.type || 'application/octet-stream',
      size: file.size,
      sha256,
      client_id: input.clientId ?? null,
      document_type: input.documentType || 'comprovante_despesa',
    }),
  })
  const complete = await completeRes.json().catch(() => null)
  if (!completeRes.ok || !complete?.success) {
    throw new Error(complete?.error
      || 'O comprovante subiu, mas não foi indexado no Acervo. Nada da despesa foi gravado.')
  }
  return { fileId: String(complete.id), fileName: String(session.final_name || file.name) }
}
