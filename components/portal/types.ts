export interface PortalPayment {
  id: string | number
  created_at: string
  amount_paid: number
  description: string | null
}

export interface PortalProcess {
  contract_id: number
  client_name: string
  base_comissao: number
  commissionPercent: number
  total_commission: number
  total_paid: number
  remaining_balance: number
  contract_status: string
  payment_status: string
  payments: PortalPayment[]
}

export interface PortalTotals {
  processes: number
  totalCommission: number
  totalPaid: number
  totalRemaining: number
  paymentCount: number
  receivableProcesses: number
}

export type PortalTab = 'overview' | 'processes' | 'payments' | 'receivables'
