'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { Download, X } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { supabase } from '@/lib/supabase'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { ContractNumberBadge } from '@/components/ui/ContractNumberBadge'
import { toast } from 'react-hot-toast'
import { BTN_OUTLINE, BTN_SECONDARY } from '@/lib/button-styles'
import { getAppEnv } from '@/lib/env'
import { awaitSessionReady, getSessionOrganizationId } from '@/lib/session-token'
import {
  buildContractStatement, installmentPathLabel, type ContractStatement,
} from '@/lib/contas-receber-synapse'

interface ContractStatementModalProps {
  isOpen: boolean
  onClose: () => void
  contractId: number
  contractTitle: string
  contractNumber?: string | number | null
  processNumber?: string | null
}

const StatementCardField = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
    <div className="text-sm text-slate-600 break-words min-w-0 mt-0.5">{children}</div>
  </div>
)

export function ContractStatementModal({ isOpen, onClose, contractId, contractTitle, contractNumber, processNumber }: ContractStatementModalProps) {
  usePrivacyVersion()
  const [statement, setStatement] = useState<ContractStatement>({
    entries: [], totalReceived: 0, paidInstallmentsCount: 0,
  })
  const [loading, setLoading] = useState(false)
  const payments = statement.entries

  const fetchPayments = useCallback(async () => {
    setLoading(true)
    try {
      // Extrato escopado pela sessão: environment + organization sempre,
      // nas parcelas e nos pagamentos (nunca mistura produção/homologação).
      await awaitSessionReady()
      const environment = getAppEnv()
      const organizationId = getSessionOrganizationId()
      if (!organizationId) {
        toast.error('Organização ativa não identificada na sessão.')
        setStatement({ entries: [], totalReceived: 0, paidInstallmentsCount: 0 })
        return
      }

      const { data: installments, error: instError } = await supabase
        .from('installments')
        .select('*')
        .eq('contract_id', contractId)
        .eq('environment', environment)
        .eq('organization_id', organizationId)

      if (instError) {
        toast.error('Erro ao buscar parcelas')
        console.error('Erro installments:', instError)
        return
      }

      const installmentIds = (installments || []).map((i: any) => i.id)
      let paymentRows: any[] = []
      if (installmentIds.length > 0) {
        const { data, error: payError } = await supabase
          .from('payments')
          .select('*, financial_categories(name)')
          .in('installment_id', installmentIds)
          .eq('environment', environment)
          .eq('organization_id', organizationId)
          .order('payment_date', { ascending: false })
        if (payError) {
          toast.error('Erro ao buscar pagamentos')
          console.error('Erro payments:', payError)
          return
        }
        paymentRows = data || []
      }

      // Árvore residual: pagamento de mãe/nó/folha entra; Parcelas
      // Pagas conta quitadas reais (1 + 1.1 + GPS = 3 no 144 saneado).
      // Ver buildContractStatement.
      setStatement(buildContractStatement(installments || [], paymentRows, {
        environment, organizationId,
      }))
    } finally {
      setLoading(false)
    }
  }, [contractId])

  useEffect(() => {
    if (isOpen && contractId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      fetchPayments()
    }
  }, [isOpen, contractId, fetchPayments])

  const totalReceived = statement.totalReceived
  const uniqueInstallments = statement.paidInstallmentsCount

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Extrato de Recebimentos">
      <div className="space-y-4 sm:space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Detalhes do Extrato</p>
            <ContractNumberBadge
              contractNumber={contractNumber}
              processNumber={processNumber}
              contractId={contractId}
            />
          </div>
          <button 
            onClick={() => toast.success('Funcionalidade de exportação em desenvolvimento')}
            className={`${BTN_OUTLINE} min-h-[44px] sm:min-h-0`}
          >
            <Download className="w-3.5 h-3.5" />
            Exportar
          </button>
        </div>
        <div className="bg-white border-b border-slate-100 pb-4">
          <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Contrato / Cliente</p>
          <p className="break-words font-bold text-slate-900">{contractTitle}</p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
          <div className="relative overflow-hidden rounded-2xl border border-emerald-100 bg-emerald-50 p-4">
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-emerald-500 to-cyan-500" />
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-600">Total Recebido</p>
            <p className="mt-1 break-words text-[20px] font-extrabold leading-tight sm:text-xl tracking-tight text-emerald-900">{formatCurrency(totalReceived)}</p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-slate-50/60 p-4">
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Parcelas Pagas</p>
            <p className="mt-1 text-[20px] font-extrabold leading-tight sm:text-xl tracking-tight text-slate-900">{uniqueInstallments}</p>
          </div>
        </div>

        {loading ? (
          <p className="text-center p-4 text-slate-500">Carregando histórico...</p>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-500 text-xs uppercase font-semibold">
                  <tr>
                    <th className="p-3 text-left">Data</th>
                    <th className="p-3 text-left">Parcela</th>
                    <th className="p-3 text-left">Categoria</th>
                    <th className="p-3 text-left">Forma</th>
                    <th className="p-3 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/50">
                      <td className="p-3 text-slate-600">{formatDate(p.payment_date || '')}</td>
                      <td className="p-3 font-medium text-slate-900">
                        {p.installments ? installmentPathLabel(p.installments) : '-'}
                        <span className="block text-[11px] font-normal text-slate-400">{p.kindLabel}</span>
                      </td>
                      <td className="p-3 text-slate-600">
                        {p.isReversal ? 'Estorno' : (p.financial_categories?.name || '-')}
                      </td>
                      <td className="p-3 text-slate-600">
                        {p.isReversal ? '-' : (p.payment_method || '-')}
                      </td>
                      <td className={cn('p-3 text-right font-bold', p.isReversal ? 'text-red-600' : 'text-emerald-600')}>
                        {p.isReversal ? '− ' : ''}{formatCurrency(p.amount)}
                      </td>
                    </tr>
                  ))}
                  {payments.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-4 sm:p-8 text-center text-slate-500">Nenhum pagamento registrado.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {payments.length === 0 ? (
                <div className="p-4 text-center text-sm text-slate-500">Nenhum pagamento registrado.</div>
              ) : (
                payments.map((p) => (
                  <div key={p.id} className="grid grid-cols-2 gap-x-3 gap-y-2.5 p-3.5 sm:gap-x-4 sm:gap-y-3 sm:p-4">
                    <StatementCardField label="Data">{formatDate(p.payment_date || '')}</StatementCardField>
                    <StatementCardField label="Parcela">{p.installments ? installmentPathLabel(p.installments) : '-'}</StatementCardField>
                    <StatementCardField label="Tipo">{p.kindLabel}</StatementCardField>
                    <StatementCardField label="Categoria">
                      {p.isReversal ? 'Estorno' : (p.financial_categories?.name || '-')}
                    </StatementCardField>
                    <StatementCardField label="Forma">
                      {p.isReversal ? '-' : (p.payment_method || '-')}
                    </StatementCardField>
                    <StatementCardField label="Valor">
                      <span className={cn('font-bold', p.isReversal ? 'text-red-600' : 'text-emerald-600')}>
                        {p.isReversal ? '− ' : ''}{formatCurrency(p.amount)}
                      </span>
                    </StatementCardField>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex justify-end border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={onClose}
            className={`${BTN_SECONDARY} min-h-[44px] w-full sm:min-h-0 sm:w-auto`}
          >
            <X size={16} />
            Fechar
          </button>
        </div>
      </div>
    </Modal>
  )
}
