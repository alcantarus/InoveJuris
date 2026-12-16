// Fornecedor: papel novo + dados próprios ligados à pessoa.
// Contas a pagar: partner_payables guarda o título do fornecedor e o vínculo
// opcional com o financeiro existente (financial_transaction_id). Nenhuma
// regra de fluxo de caixa é alterada aqui; o lançamento em
// financial_transactions continua sendo feito pelo módulo financeiro, que
// pode gravar o id de volta em partner_payables.financial_transaction_id.

export interface SupplierProfileInput {
  services?: string[]
  pixKey?: string | null
  pixKeyType?: string | null
  bankName?: string | null
  bankAgency?: string | null
  bankAccount?: string | null
  bankAccountType?: string | null
  notes?: string | null
}

export function validateSupplierProfile(input: SupplierProfileInput): { ok: boolean; reasons: string[] } {
  const reasons: string[] = []
  const hasPix = Boolean(String(input.pixKey || '').trim())
  const hasBank = Boolean(String(input.bankAccount || '').trim())
  if (!hasPix && !hasBank) reasons.push('Informe PIX ou dados bancários do fornecedor.')
  if (hasPix && !input.pixKeyType) reasons.push('Informe o tipo da chave PIX.')
  if (hasBank && !String(input.bankAgency || '').trim()) reasons.push('Informe a agência da conta bancária.')
  if (input.services && input.services.some(s => !String(s).trim())) reasons.push('Serviço vazio na lista de serviços.')
  return { ok: reasons.length === 0, reasons }
}

export interface PartnerPayableInput {
  client_id: number
  description: string
  amount: number
  due_date: string
  category?: string | null
}

export function validatePartnerPayable(input: PartnerPayableInput): { ok: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (!input.client_id) reasons.push('Fornecedor é obrigatório.')
  if (!String(input.description || '').trim()) reasons.push('Descrição é obrigatória.')
  if (!(Number(input.amount) > 0)) reasons.push('Valor deve ser maior que zero.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.due_date || '')) reasons.push('Vencimento deve ser yyyy-mm-dd.')
  return { ok: reasons.length === 0, reasons }
}

export type PartnerPayableStatus = 'aberto' | 'pago' | 'cancelado'

export function payableBalance(payable: { amount: number; amount_paid?: number | null; status: PartnerPayableStatus }): number {
  if (payable.status === 'cancelado') return 0
  return Math.max(Number(payable.amount || 0) - Number(payable.amount_paid || 0), 0)
}
