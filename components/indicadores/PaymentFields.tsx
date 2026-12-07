'use client'

import React, { useState } from 'react'
import { BtnAcao } from '@/components/BtnAcao'
import { BTN_PRIMARY } from '@/lib/button-styles'

const paymentValueFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 3,
})

function formatCurrencyMask(value: string): string {
  const numericValue = value.replace(/\D/g, '')
  const floatValue = parseFloat(numericValue) / 100
  return isNaN(floatValue) ? '0,00' : paymentValueFormatter.format(floatValue)
}

interface PaymentFieldsProps {
  contractId: number
  mobile?: boolean
  onPay: (contractId: number, value: string, description: string) => void
}

function PaymentFieldsInner({ contractId, mobile, onPay }: PaymentFieldsProps) {
  const [value, setValue] = useState('')
  const [description, setDescription] = useState('')

  return (
    <div className={mobile ? 'flex flex-col gap-2' : 'flex flex-col gap-2'}>
      <input
        type="text"
        placeholder="R$ 0,00"
        className={mobile ? 'w-full min-h-[40px] px-2 py-2 border rounded text-sm' : 'w-32 px-2 py-1 border rounded'}
        value={value}
        onChange={(e) => setValue(formatCurrencyMask(e.target.value))}
      />
      <input
        type="text"
        placeholder="Descrição"
        className={mobile ? 'w-full min-h-[40px] px-2 py-2 border rounded text-xs' : 'w-32 px-2 py-1 border rounded text-xs'}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <BtnAcao slug="indicators.update"
        className={BTN_PRIMARY + (mobile ? ' w-full' : ' py-1 text-sm')}
        onClick={() => onPay(contractId, value, description)}
      >
        Pagar
      </BtnAcao>
    </div>
  )
}

export const PaymentFields = React.memo(PaymentFieldsInner)
