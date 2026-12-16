// Item 0.3 da Fase 2: status do relatório de comissões. commissionPaid
// precisa vir no select de contracts; sem a coluna, "Quitado" nunca aparece.

export interface CommissionStatusInput {
  commissionPaid?: boolean | null
  status?: string | null
}

export function commissionReportStatus(item: CommissionStatusInput): string {
  return item.commissionPaid ? 'Quitado' : (item.status || 'Aberto')
}
