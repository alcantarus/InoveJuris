'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Download,
  PenLine,
  Printer,
  Receipt,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { useSettings } from '@/components/providers/SettingsProvider'
import { useCan } from '@/lib/use-permission'
import { cn, formatCurrencyEditable, formatDate } from '@/lib/utils'
import {
  buildReceiptBodyText,
  getOfficeInitials,
  normalizeReceiptSignatureConfig,
  processSignatureImage,
  RECEIPT_SIGNATURE_KEY,
  type ReceiptData,
  type ReceiptKind,
  type ReceiptSignatureConfig,
} from '@/lib/receipt'
import { ReceiptDocument } from './ReceiptDocument'

interface Props {
  isOpen: boolean
  onClose: () => void
  parcelaData?: ReceiptData | null
  tituloData?: ReceiptData | null
  initialKind?: ReceiptKind
}

const LABEL = 'mb-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const INPUT =
  'w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'
const SECTION_ICON =
  'grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'

/** Converte data URL em Blob sem await, preservando o gesto do clique no iOS. */
function blobFromDataUrl(dataUrl: string): Blob {
  const [header, payload] = dataUrl.split(',')
  const mime = header.match(/:(.*?);/)?.[1] || 'image/png'
  const binary = atob(payload)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

/**
 * Emissão de recibo (Opção A): pré-visualização do documento com o painel
 * da assinatura do advogado ao lado — enviar a imagem da rubrica, nome
 * completo e escritório. A configuração fica salva no escritório
 * (`receipt_signature_config`) e vale para todos os recibos.
 */
export function ReceiptModal({ isOpen, onClose, parcelaData, tituloData, initialKind }: Props) {
  const { settings, updateSetting } = useSettings()
  const canUpdate = useCan('settings.update')
  const [kind, setKind] = useState<ReceiptKind>(initialKind || 'parcela')
  const [draft, setDraft] = useState<ReceiptSignatureConfig>(() =>
    normalizeReceiptSignatureConfig(undefined)
  )
  const [fileName, setFileName] = useState('')
  const [saving, setSaving] = useState(false)
  const [canShareFile, setCanShareFile] = useState(false)
  const logoImageRef = useRef<HTMLImageElement | null>(null)
  const signatureImageRef = useRef<HTMLImageElement | null>(null)

  const officeLogo = typeof settings.office_logo === 'string' ? settings.office_logo : ''

  // Detecta compartilhamento de arquivo (Web Share API nível 2) - mesma
  // rotina usada no cartão de marketing (BirthdayCardGenerator).
  useEffect(() => {
    setCanShareFile(
      typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function'
    )
  }, [])

  // Pré-carrega logomarca e assinatura: o compartilhamento precisa acontecer
  // de forma síncrona no clique (no iOS, esperar uma imagem consome o gesto).
  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    const load = (src: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        if (!src) {
          resolve(null)
          return
        }
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => resolve(null)
        img.src = src
      })
    Promise.all([load(officeLogo), load(draft.applySignature ? draft.image : '')]).then(
      ([logo, signature]) => {
        if (cancelled) return
        logoImageRef.current = logo
        signatureImageRef.current = signature
      }
    )
    return () => {
      cancelled = true
    }
  }, [isOpen, officeLogo, draft.image, draft.applySignature])

  const savedConfig = useMemo(
    () => normalizeReceiptSignatureConfig(settings.receipt_signature_config),
    [settings.receipt_signature_config]
  )
  const isDirty = JSON.stringify(draft) !== JSON.stringify(savedConfig)

  useEffect(() => {
    if (!isOpen) return
    setDraft(normalizeReceiptSignatureConfig(settings.receipt_signature_config))
    setFileName('')
    const preferred = initialKind || 'parcela'
    if (preferred === 'titulo' && tituloData) setKind('titulo')
    else if (parcelaData) setKind('parcela')
    else if (tituloData) setKind('titulo')
    // Apenas na abertura: não sobrescrever edições em andamento.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  const activeData =
    (kind === 'titulo' ? tituloData : parcelaData) ||
    tituloData ||
    parcelaData ||
    null
  const activeKind: ReceiptKind = activeData?.kind || kind

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      toast.error('Selecione um arquivo de imagem (PNG ou JPG).')
      return
    }
    try {
      const image = await processSignatureImage(file)
      setDraft((prev) => ({ ...prev, image, applySignature: true }))
      setFileName(file.name)
      toast.success('Assinatura enviada. Confira no recibo e toque em Salvar.')
    } catch (error) {
      console.error(error)
      toast.error('Não foi possível enviar a imagem da assinatura.')
    }
  }

  const removeImage = () => {
    setDraft((prev) => ({ ...prev, image: '' }))
    setFileName('')
  }

  const handleSave = async () => {
    if (saving) return
    if (!canUpdate) {
      toast.error('Somente administradores podem salvar a assinatura do escritório.')
      return
    }
    setSaving(true)
    try {
      await updateSetting(RECEIPT_SIGNATURE_KEY, draft)
      toast.success('Assinatura salva — já vale para todos os recibos do escritório.')
    } catch (error) {
      console.error(error)
      toast.error(
        error instanceof Error ? error.message : 'Erro ao salvar a assinatura.'
      )
    } finally {
      setSaving(false)
    }
  }

  /** Desenha o recibo em canvas (820×1080) no mesmo padrão aprovado do PDF. */
  const renderReceiptFile = (data: ReceiptData): File => {
    const W = 820
    const H = 1080
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Não foi possível preparar o recibo.')

    const officeName = draft.officeName.trim() || draft.signerName.trim()
    const amountLabel = formatCurrencyEditable(data.amount)
    const dateLabel = data.paymentDate ? formatDate(data.paymentDate) : ''
    const isTitulo = data.kind === 'titulo'

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, W, H)

    // Cabeçalho aprovado: logomarca pequena, nome do escritório abaixo e,
    // depois de 4 linhas, a numeração do recibo.
    let y = 36
    const logo = logoImageRef.current
    if (logo) {
      const h = 42
      const w = Math.min(140, (logo.width / logo.height) * h)
      ctx.drawImage(logo, 40, y, w, h)
      y += h
    } else {
      const grad = ctx.createLinearGradient(40, y, 76, y + 36)
      grad.addColorStop(0, '#2563eb')
      grad.addColorStop(1, '#06b6d4')
      ctx.fillStyle = grad
      ctx.beginPath()
      if (typeof ctx.roundRect === 'function') ctx.roundRect(40, y, 36, 36, 10)
      else ctx.rect(40, y, 36, 36)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.font = '800 11px "Plus Jakarta Sans", sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(getOfficeInitials(officeName), 58, y + 22)
      ctx.textAlign = 'left'
      y += 36
      y += 22
      ctx.fillStyle = '#0f172a'
      ctx.font = '800 15px "Plus Jakarta Sans", sans-serif'
      ctx.fillText(officeName || 'Escritório', 40, y)
    }

    y += 76 // 4 linhas de respiro antes da numeração
    ctx.fillStyle = '#0f172a'
    ctx.font = '700 12px "JetBrains Mono", monospace'
    ctx.fillText(`RECIBO Nº ${data.number}`, 40, y)
    ctx.fillStyle = '#64748b'
    ctx.font = '600 11px "JetBrains Mono", monospace'
    ctx.fillText(isTitulo ? 'RECIBO DE QUITAÇÃO' : 'RECIBO DE PARCELA', 40, y + 16)

    y += 34
    ctx.strokeStyle = '#e2e8f0'
    ctx.beginPath()
    ctx.moveTo(40, y)
    ctx.lineTo(W - 40, y)
    ctx.stroke()

    y += 30
    ctx.fillStyle = '#0f172a'
    ctx.font = '800 13px "Plus Jakarta Sans", sans-serif'
    ctx.fillText((isTitulo ? 'Recibo de quitação' : 'Recibo de pagamento').toUpperCase(), 40, y)
    ctx.fillStyle = '#94a3b8'
    ctx.font = '400 10px "Plus Jakarta Sans", sans-serif'
    ctx.fillText('Emitido via InoveJuris · SYNAPSE', 40, y + 14)

    const wrap = (text: string, x: number, startY: number, maxW: number, lh: number) => {
      const words = text.split(' ')
      let line = ''
      let lineY = startY
      for (const word of words) {
        const test = line ? `${line} ${word}` : word
        if (ctx.measureText(test).width > maxW && line) {
          ctx.fillText(line, x, lineY)
          lineY += lh
          line = word
        } else {
          line = test
        }
      }
      if (line) {
        ctx.fillText(line, x, lineY)
        lineY += lh
      }
      return lineY
    }

    const bodyText = buildReceiptBodyText({ ...data, paymentDate: dateLabel }, amountLabel)
    ctx.fillStyle = '#334155'
    ctx.font = '400 11.5px "Plus Jakarta Sans", sans-serif'
    y = wrap(bodyText, 40, y + 38, W - 80, 19) + 16

    const fields: Array<[string, string]> = [
      ['CLIENTE', data.clientName || '-'],
      ['CPF/CNPJ', data.clientDocument || '-'],
      ['CONTRATO', data.contractLabel || '-'],
      ['PROCESSO', data.processNumber || '-'],
      [isTitulo ? 'PARCELAS' : 'PARCELA', data.installmentLabel || '-'],
      ['FORMA DE PAGAMENTO', data.paymentMethod || '-'],
    ]
    for (const [label, value] of fields) {
      ctx.fillStyle = '#94a3b8'
      ctx.font = '800 8.5px "Plus Jakarta Sans", sans-serif'
      ctx.fillText(label, 40, y)
      ctx.fillStyle = '#1e293b'
      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif'
      ctx.fillText(value, 40, y + 14)
      y += 34
    }

    y += 8
    ctx.fillStyle = '#edf5ff'
    ctx.fillRect(40, y, W - 80, 46)
    ctx.fillStyle = '#2563eb'
    ctx.font = '800 9px "Plus Jakarta Sans", sans-serif'
    ctx.fillText(isTitulo ? 'VALOR TOTAL QUITADO' : 'VALOR RECEBIDO', 56, y + 18)
    ctx.fillStyle = '#0f172a'
    ctx.font = '800 16px "Plus Jakarta Sans", sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(amountLabel, W - 56, y + 33)
    ctx.textAlign = 'left'
    y += 86

    const signature = signatureImageRef.current
    if (signature) {
      const ratio =
        signature.width && signature.height ? signature.width / signature.height : 3
      const h = Math.min(60, 240 / ratio)
      ctx.drawImage(signature, (W - h * ratio) / 2, y - h, h * ratio, h)
    }
    y += 20
    ctx.strokeStyle = '#94a3b8'
    ctx.beginPath()
    ctx.moveTo(W / 2 - 130, y)
    ctx.lineTo(W / 2 + 130, y)
    ctx.stroke()
    ctx.fillStyle = '#0f172a'
    ctx.font = '800 12px "Plus Jakarta Sans", sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(draft.signerName.trim(), W / 2, y + 16)
    ctx.fillStyle = '#64748b'
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif'
    ctx.fillText(draft.officeName.trim(), W / 2, y + 32)
    ctx.textAlign = 'left'
    ctx.fillStyle = '#94a3b8'
    ctx.font = '400 9px "JetBrains Mono", monospace'
    ctx.fillText(dateLabel, 40, H - 34)
    ctx.textAlign = 'right'
    ctx.fillText('Emitido via InoveJuris', W - 40, H - 34)
    ctx.textAlign = 'left'

    const dataUrl = canvas.toDataURL('image/png')
    const outputName = `recibo-${data.number.replace(/[^\d]/g, '') || 'recibo'}.png`
    return new File([blobFromDataUrl(dataUrl)], outputName, { type: 'image/png' })
  }

  const downloadPNG = () => {
    if (!activeData) return
    try {
      const file = renderReceiptFile(activeData)
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success('Recibo exportado em PNG (com a assinatura).')
    } catch (error) {
      console.error(error)
      toast.error('Não foi possível gerar o recibo em PNG.')
    }
  }

  // Mesma rotina do cartão de marketing (BirthdayCardGenerator): compartilha
  // apenas o arquivo pela folha nativa (WhatsApp etc.). No iOS, enviar texto
  // junto pode fazer o WhatsApp descartar a imagem.
  const shareReceipt = async () => {
    if (!activeData) return
    try {
      const file = renderReceiptFile(activeData)
      if (!navigator.canShare?.({ files: [file] })) {
        toast.error('Compartilhamento indisponível neste navegador. Use Baixar PNG.')
        return
      }
      try {
        await navigator.share({ files: [file] })
      } catch (shareError) {
        // Usuário fechou a folha de compartilhamento: não é falha.
        if ((shareError as DOMException)?.name === 'AbortError') return
        throw shareError
      }
      toast.success('Recibo compartilhado!')
    } catch (error) {
      console.error('Erro ao compartilhar recibo:', error)
      const detail =
        error instanceof Error ? error.message : 'Não foi possível compartilhar a imagem.'
      toast.error(`Erro ao compartilhar recibo: ${detail}`)
    }
  }

  if (!isOpen) return null

  const segButton = (target: ReceiptKind, label: string, hasData: boolean) => (
    <button
      type="button"
      disabled={!hasData}
      onClick={() => setKind(target)}
      title={hasData ? label : 'Não disponível para este título'}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        activeKind === target
          ? 'bg-white text-blue-700 shadow-sm'
          : 'text-slate-500 hover:text-slate-800'
      )}
    >
      {target === 'titulo' ? <Check size={13} /> : <Receipt size={13} />}
      {label}
    </button>
  )

  return (
    <>
      <div className="fixed inset-0 z-[70] flex items-start justify-center p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Emitir recibo">
        <button
          type="button"
          aria-label="Fechar"
          onClick={onClose}
          className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
        />
        <section className="relative flex max-h-[calc(100dvh-1.5rem)] w-[min(1120px,100%)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_30px_80px_-20px_rgba(20,35,50,.35)]">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
            <h3 className="flex items-center gap-2.5 text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
              <span className="h-5 w-1 shrink-0 rounded-full bg-gradient-to-b from-blue-600 to-cyan-500" />
              Emitir recibo
            </h3>
            <div className="flex items-center gap-2">
              <div className="inline-flex gap-1 rounded-[11px] border border-[#e3e8f2] bg-slate-100 p-1">
                {segButton('parcela', 'Recibo de parcela', Boolean(parcelaData))}
                {segButton('titulo', 'Recibo de quitação', Boolean(tituloData))}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
              <div className="min-w-0">
                {activeData ? (
                  <ReceiptDocument data={activeData} signature={draft} officeLogo={officeLogo} />
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                    Nenhum recibo disponível para este título.
                  </div>
                )}
              </div>

              {/* Painel da assinatura (Opção A) */}
              <aside className="rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.07)]">
                <div className="flex items-center gap-2.5">
                  <span className={SECTION_ICON}>
                    <PenLine size={14} />
                  </span>
                  <h4 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">
                    Assinatura do advogado
                  </h4>
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">
                  Envie <strong className="text-slate-700">uma vez</strong>: a imagem passa a
                  compor o rodapé de <strong className="text-slate-700">todos</strong> os recibos
                  (parcela e quitação), em Contas a Receber e Contratos.
                </p>

                <label
                  htmlFor="ij-receipt-signature-file"
                  className="mt-3 block cursor-pointer rounded-[13px] border-[1.5px] border-dashed border-slate-300 bg-slate-50/70 p-4 text-center transition-colors hover:border-blue-400 hover:bg-blue-50"
                >
                  <span className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_10px_20px_-8px_rgba(37,99,235,.55)]">
                    <Upload size={18} />
                  </span>
                  <span className="block text-[12.5px] font-extrabold text-slate-800">
                    Enviar imagem da assinatura
                  </span>
                  <span className="mt-1 block text-[10.5px] leading-relaxed text-slate-400">
                    PNG ou JPG · fundo transparente recomendado
                    <br />
                    Clique e escolha o arquivo
                  </span>
                </label>
                <input
                  id="ij-receipt-signature-file"
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleFile}
                />

                {fileName && (
                  <div className="mt-2 flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-500">
                    <span className="min-w-0 flex-1 truncate font-semibold text-slate-700">
                      {fileName}
                    </span>
                    <button
                      type="button"
                      onClick={removeImage}
                      className="inline-flex shrink-0 items-center gap-1 font-bold text-rose-600 hover:text-rose-700"
                    >
                      <Trash2 size={12} /> Remover
                    </button>
                  </div>
                )}

                <div className="mt-3 rounded-xl border border-slate-200 bg-white px-3 pb-2 pt-2.5 text-center">
                  <div className="mb-1 text-left text-[8.5px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
                    Como aparece no recibo
                  </div>
                  {draft.applySignature && draft.image.trim() !== '' ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={draft.image}
                      alt="Assinatura enviada"
                      className="mx-auto max-h-[52px] max-w-[210px] object-contain"
                    />
                  ) : (
                    <div className="py-2 text-[11px] font-medium text-slate-400">
                      Nenhuma imagem enviada
                    </div>
                  )}
                  <div className="mx-auto mt-1 w-[210px] max-w-[88%] border-t border-slate-300 pt-1">
                    <span className="block text-[11px] font-extrabold text-slate-900">
                      {draft.signerName || '—'}
                    </span>
                    <span className="block text-[10px] font-semibold text-slate-500">
                      {draft.officeName || '—'}
                    </span>
                  </div>
                </div>

                <div className="mt-3">
                  <label className={LABEL} htmlFor="ij-receipt-signer-name">
                    Nome completo (abaixo da assinatura)
                  </label>
                  <input
                    id="ij-receipt-signer-name"
                    className={INPUT}
                    value={draft.signerName}
                    onChange={(e) => setDraft((prev) => ({ ...prev, signerName: e.target.value }))}
                    placeholder="Nome completo do advogado"
                  />
                </div>
                <div className="mt-3">
                  <label className={LABEL} htmlFor="ij-receipt-office-name">
                    Nome do escritório (logo abaixo do nome)
                  </label>
                  <input
                    id="ij-receipt-office-name"
                    className={INPUT}
                    value={draft.officeName}
                    onChange={(e) => setDraft((prev) => ({ ...prev, officeName: e.target.value }))}
                    placeholder="Nome do escritório"
                  />
                  <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
                    Exatamente assim: <strong>nome completo</strong> em cima,{' '}
                    <strong>escritório</strong> embaixo.
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                  <div>
                    <div className="text-[11.5px] font-bold text-slate-800">
                      Aplicar a assinatura neste recibo
                    </div>
                    <div className="text-[10px] leading-snug text-slate-400">
                      Desligado, sai só a linha com nome e escritório.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft.applySignature}
                    aria-label="Aplicar a assinatura neste recibo"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, applySignature: !prev.applySignature }))
                    }
                    className={cn(
                      'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
                      draft.applySignature ? 'bg-blue-600' : 'bg-slate-300'
                    )}
                  >
                    <span
                      className={cn(
                        'absolute h-5 w-5 rounded-full bg-white shadow-sm transition-all',
                        draft.applySignature ? 'left-[22px]' : 'left-0.5'
                      )}
                    />
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {!draft.image.trim() ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10.5px] font-extrabold text-amber-700">
                      ● Aguardando imagem
                    </span>
                  ) : isDirty ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10.5px] font-extrabold text-amber-700">
                      ● Alterações não salvas
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10.5px] font-extrabold text-emerald-700">
                      <Check size={12} /> Assinatura salva no escritório
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving || !canUpdate}
                  title={!canUpdate ? 'Somente administradores podem salvar a assinatura' : undefined}
                  className="mt-2.5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Check size={16} />
                  {saving ? 'Salvando...' : 'Salvar assinatura'}
                </button>
                {!canUpdate && (
                  <p className="mt-1.5 text-[10px] leading-relaxed text-slate-400">
                    Apenas administradores salvam a assinatura do escritório; você pode
                    pré-visualizar com a imagem enviada neste aparelho.
                  </p>
                )}
                <p className="mt-2 text-[10.5px] leading-relaxed text-slate-400">
                  Fica salva na configuração do escritório e vale para o recibo de parcela e o
                  de quitação — em Contas a Receber e nos Contratos.
                </p>
              </aside>
            </div>
          </div>

          <div className="flex shrink-0 flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white px-4 py-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 sm:min-w-[140px] sm:flex-none"
            >
              <X size={16} /> Cancelar
            </button>
            <button
              type="button"
              onClick={downloadPNG}
              disabled={!activeData}
              className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[150px] sm:flex-none"
            >
              <Download size={16} /> Baixar PNG
            </button>
            {canShareFile && (
              <button
                type="button"
                onClick={shareReceipt}
                disabled={!activeData}
                title="Compartilhar o recibo em PNG (WhatsApp e outros aplicativos)"
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-4 text-sm font-bold text-slate-700 transition-colors hover:bg-[#f6faff] hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[150px] sm:flex-none"
              >
                <Share2 size={16} /> Compartilhar
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!activeData}
              className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[170px] sm:flex-none"
            >
              <Printer size={16} /> Imprimir / PDF
            </button>
          </div>
        </section>
      </div>

      {/* Cópia limpa para impressão (PDF): só ela aparece no papel. */}
      {activeData &&
        createPortal(
          <div id="ij-receipt-print-portal">
            <ReceiptDocument data={activeData} signature={draft} officeLogo={officeLogo} variant="print" />
          </div>,
          document.body
        )}
    </>
  )
}
