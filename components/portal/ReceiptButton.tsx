'use client'

import jsPDF from 'jspdf'
import 'jspdf-autotable'
import { Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { PortalProcess } from './types'

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

interface ReceiptButtonProps {
  process: PortalProcess
  iconOnly?: boolean
  className?: string
}

/**
 * Gera o comprovante em PDF do processo.
 * Usa valores reais mesmo quando o modo privacidade está ligado na tela: o
 * documento é baixado pelo próprio indicador, que tem direito aos números.
 */
export function ReceiptButton({ process, iconOnly = false, className }: ReceiptButtonProps) {
  const hasPayments = process.payments.length > 0

  function generateReceipt() {
    const doc = new jsPDF()
    const paid = process.payments.reduce((acc, payment) => acc + payment.amount_paid, 0)

    doc.setFontSize(14)
    doc.setTextColor(15, 23, 42)
    doc.text('Comprovante de Comissões', 14, 18)

    doc.setFontSize(10)
    doc.setTextColor(100, 116, 139)
    doc.text(`Processo #${process.contract_id} · ${process.client_name}`, 14, 26)
    doc.text(`Emitido em ${new Date().toLocaleDateString('pt-BR')}`, 14, 32)

    ;(doc as any).autoTable({
      startY: 38,
      head: [['Data', 'Descrição', 'Valor pago']],
      body: process.payments.map((payment) => [
        new Date(payment.created_at).toLocaleDateString('pt-BR'),
        payment.description || 'Pagamento de comissão',
        money.format(payment.amount_paid),
      ]),
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], fontSize: 9 },
      styles: { fontSize: 9 },
    })

    const finalY = (doc as any).lastAutoTable?.finalY ?? 60
    doc.setFontSize(10)
    doc.setTextColor(30, 41, 59)
    doc.text(`Comissão total: ${money.format(process.total_commission)}`, 14, finalY + 10)
    doc.text(`Total pago: ${money.format(paid)}`, 14, finalY + 16)
    doc.text(`Saldo a receber: ${money.format(process.total_commission - paid)}`, 14, finalY + 22)

    doc.save(`comprovante_processo_${process.contract_id}.pdf`)
  }

  return (
    <button
      type="button"
      onClick={generateReceipt}
      disabled={!hasPayments}
      title={hasPayments ? 'Baixar comprovante em PDF' : 'Sem pagamentos registrados'}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white font-extrabold text-slate-500 transition hover:border-blue-200 hover:text-blue-600 hover:shadow-[0_4px_10px_rgba(37,99,235,0.12)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-200 disabled:hover:text-slate-500 disabled:hover:shadow-none',
        iconOnly ? 'h-7 w-7' : 'px-2.5 py-1.5 text-[10px]',
        className,
      )}
    >
      <Download size={12} />
      {!iconOnly && 'Comprovante'}
    </button>
  )
}
