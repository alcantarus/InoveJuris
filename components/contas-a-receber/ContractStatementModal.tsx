'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { Download, X } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { supabase } from '@/lib/supabase'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { ContractNumberBadge } from '@/components/ui/ContractNumberBadge'
import { toast } from 'react-hot-toast'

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
  const [payments, setPayments] = useState<any[]>([])
  const [loading, setLoading] = useState(false)

  const fetchPayments = useCallback(async () => {
    setLoading(true)

    // 1. Busca todas as parcelas do contrato incluindo todos os campos
    const { data: installments, error: instError } = await supabase
      .from('installments')
      .select('*')
      .eq('contract_id', contractId)

    if (instError) {
      toast.error('Erro ao buscar parcelas')
      console.error('Erro installments:', instError)
      setLoading(false)
      return
    }
    console.log('Installments found:', installments)

    const installmentIds = installments?.map((i: any) => i.id) || []
    console.log('Installment IDs found:', installmentIds)

    // 2. Busca pagamentos para essas parcelas
    const { data: payments, error: payError } = await supabase
      .from('payments')
      .select(`
        *, 
        financial_categories(name)
      `)
      .in('installment_id', installmentIds)
      .order('payment_date', { ascending: false })

    if (payError) {
      toast.error('Erro ao buscar pagamentos')
      console.error('Erro payments:', payError)
      setLoading(false)
      return
    }

    console.log('Payments found:', payments)

    // 3. Mapeia e junta
    const mappedPayments = (payments || []).map((p: any) => ({
      ...p,
      installments: installments?.find((i: any) => i.id === p.installment_id),
      isGenerated: false,
      isReversal: String(p.type || '').toLowerCase() === 'reversal'
    }))

    // 4. Adiciona parcelas quitadas que não possuem pagamentos registrados no histórico
    installments?.forEach((i: any) => {
      // Se a parcela está quitada e não tem pagamentos mapeados
      if (i.status === 'Quitado' && !mappedPayments.find((p: any) => p.installment_id === i.id)) {
        // O schema usa camelCase (amountPaid / amount / dueDate). O fallback
        // antigo lia paid_amount/value/due_date, que não existem e exibiam
        // "R$ NaN" e "Data inválida" para pagamentos parciais antigos.
        const valorPago = Number(i.amountPaid || 0) > 0
          ? Number(i.amountPaid)
          : Number(i.amount || 0)

        mappedPayments.push({
          id: `gen-${i.id}`,
          type: 'payment',
          amount: valorPago,
          payment_date: i.dueDate,
          payment_method: null,
          financial_categories: { name: 'Recebimento (Parcela Quitada)' },
          installments: i,
          isGenerated: true,
          isReversal: false
        })
      }
    })

    // Ordena por data de pagamento
    mappedPayments.sort((a: any, b: any) => new Date(b.payment_date || 0).getTime() - new Date(a.payment_date || 0).getTime())
    
    setPayments(mappedPayments)
    setLoading(false)
  }, [contractId])

  useEffect(() => {
    if (isOpen && contractId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      fetchPayments()
    }
  }, [isOpen, contractId, fetchPayments])

  const totalReceived = payments.reduce(
    (acc, p) => acc + (p.isReversal ? -1 : 1) * Number(p.amount || 0),
    0
  )
  const uniqueInstallments = new Set(
    payments.filter(p => !p.isReversal).map(p => p.installments?.installmentNumber)
  ).size

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Extrato de Recebimentos">
      <div className="space-y-6">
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
            className="flex items-center gap-2 text-xs text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-md transition"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar
          </button>
        </div>
        <div className="bg-white border-b border-slate-100 pb-4">
          <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Contrato / Cliente</p>
          <p className="font-bold text-slate-900">{contractTitle}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="relative overflow-hidden rounded-2xl border border-emerald-100 bg-emerald-50 p-4">
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-emerald-500 to-cyan-500" />
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-600">Total Recebido</p>
            <p className="mt-1 text-xl font-extrabold tracking-tight text-emerald-900">{formatCurrency(totalReceived)}</p>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-slate-50/60 p-4">
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Parcelas Pagas</p>
            <p className="mt-1 text-xl font-extrabold tracking-tight text-slate-900">{uniqueInstallments}</p>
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
                      <td className="p-3 text-slate-600">{formatDate(p.payment_date)}</td>
                      <td className="p-3 font-medium text-slate-900">{p.installments?.installmentNumber || '-'}</td>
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
                      <td colSpan={5} className="p-8 text-center text-slate-500">Nenhum pagamento registrado.</td>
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
                  <div key={p.id} className="p-4 space-y-3">
                    <StatementCardField label="Data">{formatDate(p.payment_date)}</StatementCardField>
                    <StatementCardField label="Parcela">{p.installments?.installmentNumber || '-'}</StatementCardField>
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

        <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex justify-end border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50"
          >
            <X size={16} />
            Fechar
          </button>
        </div>
      </div>
    </Modal>
  )
}
