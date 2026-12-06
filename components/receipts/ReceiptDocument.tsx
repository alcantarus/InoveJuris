'use client'

import React from 'react'
import { formatCurrencyEditable, formatDate } from '@/lib/utils'
import {
  amountToWordsPtBR,
  getOfficeInitials,
  type ReceiptData,
  type ReceiptSignatureConfig,
} from '@/lib/receipt'

interface Props {
  data: ReceiptData
  signature: ReceiptSignatureConfig
  /** Logomarca do escritório (data URL PNG/JPG) exibida no cabeçalho. */
  officeLogo?: string
  /** `print` remove sombra/borda/padding (cópia usada na impressão/PDF). */
  variant?: 'preview' | 'print'
}

const FIELD_LABEL =
  'text-[8.5px] font-bold uppercase tracking-[0.1em] text-slate-400'

/**
 * Documento do recibo (parcela ou quitação). O bloco de assinatura segue
 * o padrão aprovado: imagem da rubrica, linha, NOME COMPLETO do advogado
 * e, logo abaixo, o nome do ESCRITÓRIO.
 */
export function ReceiptDocument({
  data,
  signature,
  officeLogo = '',
  variant = 'preview',
}: Props) {
  const isTitulo = data.kind === 'titulo'
  const officeName = signature.officeName.trim() || signature.signerName.trim()
  const amountLabel = formatCurrencyEditable(data.amount)
  const paymentDateLabel = data.paymentDate ? formatDate(data.paymentDate) : ''

  const fields: Array<{ label: string; value: string }> = [
    { label: 'Cliente', value: data.clientName || '-' },
    { label: 'CPF/CNPJ', value: data.clientDocument || '-' },
    { label: 'Contrato', value: data.contractLabel || '-' },
    { label: 'Processo', value: data.processNumber || '-' },
    {
      label: isTitulo ? 'Parcelas' : 'Parcela',
      value: data.installmentLabel || (isTitulo ? 'Quitação total' : '-'),
    },
    { label: 'Forma de pagamento', value: data.paymentMethod || '-' },
  ]

  return (
    <div
      className={
        variant === 'print'
          ? 'bg-white p-0 text-slate-700'
          : 'rounded-2xl border border-[#e3e8f2] bg-white p-6 text-slate-700 shadow-[0_10px_30px_rgba(20,35,70,.07)]'
      }
    >
      {/* Cabeçalho do escritório emissor: logomarca pequena, nome abaixo,
          depois a numeração do recibo */}
      <div className="border-b-2 border-slate-100 pb-3.5">
        <div className="flex min-w-0 flex-col items-start gap-1.5">
          {officeLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={officeLogo}
              alt={`Logomarca ${officeName}`}
              className="h-9 w-auto max-w-[120px] object-contain"
            />
          ) : (
            <>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-[11px] font-extrabold text-white">
                {getOfficeInitials(officeName)}
              </span>
              <span className="block text-[14px] font-extrabold tracking-tight text-slate-900">
                {officeName}
              </span>
            </>
          )}
        </div>
        <div className="mt-16 font-mono text-[10px] leading-relaxed text-slate-500">
          <span className="block text-xs font-bold text-slate-900">
            RECIBO Nº {data.number}
          </span>
          <span>{isTitulo ? 'RECIBO DE QUITAÇÃO' : 'RECIBO DE PARCELA'}</span>
        </div>
      </div>

      <h4 className="mt-4 text-[13px] font-extrabold uppercase tracking-[0.12em] text-slate-900">
        {isTitulo ? 'Recibo de quitação' : 'Recibo de pagamento'}
      </h4>
      <p className="mt-0.5 text-[10px] text-slate-400">
        Emitido via InoveJuris · SYNAPSE
      </p>

      <p className="mt-3.5 text-justify text-[12px] leading-[1.85] text-slate-700">
        Recebi de <strong className="text-slate-900">{data.clientName}</strong>
        {data.clientDocument ? (
          <>
            , inscrito(a) no CPF/CNPJ sob o nº{' '}
            <strong className="text-slate-900">{data.clientDocument}</strong>
          </>
        ) : null}
        , a importância de{' '}
        <strong className="text-slate-900">{amountLabel}</strong> (
        <strong className="text-slate-900">{amountToWordsPtBR(data.amount)}</strong>
        ),{' '}
        {isTitulo ? (
          <>
            referente à <strong className="text-slate-900">quitação total</strong> do título
            abaixo identificado.
          </>
        ) : (
          <>
            referente ao pagamento da parcela{' '}
            <strong className="text-slate-900">{data.installmentLabel}</strong> do contrato
            abaixo identificado.
          </>
        )}
        {data.paymentMethod && paymentDateLabel ? (
          <>
            {' '}
            Pagamento realizado via{' '}
            <strong className="text-slate-900">{data.paymentMethod}</strong> em{' '}
            <strong className="text-slate-900">{paymentDateLabel}</strong>.
          </>
        ) : null}{' '}
        Para clareza, firmo o presente recibo, dando plena quitação do valor nele descrito.
      </p>

      <div className="mt-3.5 grid grid-cols-2 gap-x-5 gap-y-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
        {fields.map((field) => (
          <div key={field.label} className="min-w-0">
            <div className={FIELD_LABEL}>{field.label}</div>
            <div className="mt-0.5 break-words text-[11.5px] font-semibold text-slate-800">
              {field.value}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3.5 flex items-center justify-between gap-3 rounded-xl border border-blue-100 bg-gradient-to-r from-blue-50 to-cyan-50 px-4 py-2.5">
        <span className="text-[9.5px] font-extrabold uppercase tracking-[0.1em] text-blue-700">
          {isTitulo ? 'Valor total quitado' : 'Valor recebido'}
        </span>
        <span className="text-base font-extrabold tracking-tight text-slate-900">
          {amountLabel}
        </span>
      </div>

      {/* BLOCO DE ASSINATURA: rubrica + nome completo + escritório abaixo */}
      <div className="mt-6 text-center">
        {signature.applySignature && signature.image.trim() !== '' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={signature.image}
            alt="Assinatura do advogado"
            className="mx-auto mb-1 max-h-[62px] max-w-[250px] object-contain"
          />
        ) : (
          <div aria-hidden="true" className="h-12" />
        )}
        <div className="mx-auto w-[260px] max-w-[82%] border-t border-slate-400 pt-1.5">
          <span className="block text-[12.5px] font-extrabold text-slate-900">
            {signature.signerName}
          </span>
          <span className="mt-0.5 block text-[11px] font-semibold text-slate-500">
            {signature.officeName}
          </span>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 font-mono text-[9px] text-slate-400">
        <span>{paymentDateLabel}</span>
        <span>Emitido via InoveJuris</span>
      </div>
    </div>
  )
}
