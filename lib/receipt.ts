/**
 * Recibos (parcela e quitação) — tipos, valor por extenso e configuração
 * da assinatura do advogado.
 *
 * A configuração (imagem da assinatura + nome completo + escritório)
 * é gravada em `system_settings` pela chave `receipt_signature_config`,
 * no mesmo mecanismo da logomarca do escritório (`office_logo`): leitura
 * via GET /api/settings (service_role, por ambiente/organização) e
 * gravação via POST /api/settings/update (permissão `settings.update`).
 * Assim a assinatura fica salva no escritório — não é por navegador.
 */

export type ReceiptKind = 'parcela' | 'titulo'

export interface ReceiptData {
  kind: ReceiptKind
  /** Nº impresso no topo do recibo (ex.: 2026-1001). */
  number: string
  clientName: string
  clientDocument?: string
  contractLabel: string
  processNumber?: string
  /** Rótulo da parcela (ex.: 1/1) ou, na quitação, o resumo das parcelas. */
  installmentLabel?: string
  amount: number
  paymentMethod?: string
  /** Data do recebimento/quitação (ISO yyyy-mm-dd). */
  paymentDate: string
}

export interface ReceiptSignatureConfig {
  /** Imagem da assinatura em data URL (redimensionada no upload). */
  image: string
  /** Nome completo impresso abaixo da linha da assinatura. */
  signerName: string
  /** Nome do escritório impresso logo abaixo do nome. */
  officeName: string
  /** Se a imagem da assinatura compõe o recibo. */
  applySignature: boolean
}

export const RECEIPT_SIGNATURE_KEY = 'receipt_signature_config'

export const DEFAULT_RECEIPT_SIGNATURE_CONFIG: ReceiptSignatureConfig = {
  image: '',
  signerName: 'Anderson Alcântara Silva',
  officeName: 'Alcântara Advocacia',
  applySignature: true,
}

export function normalizeReceiptSignatureConfig(value: unknown): ReceiptSignatureConfig {
  let raw: unknown = value
  if (typeof raw === 'string' && raw.trim() !== '') {
    try {
      raw = JSON.parse(raw)
    } catch {
      raw = null
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_RECEIPT_SIGNATURE_CONFIG }
  }
  const obj = raw as Record<string, unknown>
  const text = (v: unknown, fallback: string) =>
    typeof v === 'string' && v.trim() !== '' ? v : fallback
  return {
    image: typeof obj.image === 'string' ? obj.image : '',
    signerName: text(obj.signerName, DEFAULT_RECEIPT_SIGNATURE_CONFIG.signerName),
    officeName: text(obj.officeName, DEFAULT_RECEIPT_SIGNATURE_CONFIG.officeName),
    applySignature: obj.applySignature !== false,
  }
}

/** Iniciais do escritório para o monograma do cabeçalho do recibo. */
export function getOfficeInitials(officeName: string): string {
  const words = String(officeName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return 'AA'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[words.length - 1][0]).toUpperCase()
}

// ---------------------------------------------------------------------------
// Valor por extenso (pt-BR)
// ---------------------------------------------------------------------------

const UNITS = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove']
const TEENS = [
  '', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze',
  'dezesseis', 'dezessete', 'dezoito', 'dezenove',
]
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa']
const HUNDREDS = [
  '', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos',
  'seiscentos', 'setecentos', 'oitocentos', 'novecentos',
]
const SCALES: Array<[string, string]> = [
  ['', ''],
  ['mil', 'mil'],
  ['milhão', 'milhões'],
  ['bilhão', 'bilhões'],
  ['trilhão', 'trilhões'],
]

function threeDigitsToWords(n: number): string {
  if (n === 100) return 'cem'
  const parts: string[] = []
  const hundreds = Math.floor(n / 100)
  const tens = Math.floor((n % 100) / 10)
  const units = n % 10
  if (hundreds) parts.push(HUNDREDS[hundreds])
  if (tens === 1) {
    parts.push(TEENS[units + 10])
  } else {
    if (tens) parts.push(TENS[tens])
    if (units) parts.push(UNITS[units])
  }
  return parts.join(' e ')
}

export function numberToWordsPtBR(value: number): string {
  const n = Math.trunc(Math.abs(Number(value) || 0))
  if (n === 0) return 'zero'

  const groups: Array<{ text: string; scale: number; value: number }> = []
  let rest = n
  let scale = 0
  while (rest > 0 && scale < SCALES.length) {
    const chunk = rest % 1000
    if (chunk > 0) {
      const [singular, plural] = SCALES[scale]
      const scaleText =
        scale === 1 && chunk === 1 ? 'mil' : chunk === 1 ? singular : plural
      const chunkText =
        scale === 1 && chunk === 1 ? 'mil' : `${threeDigitsToWords(chunk)} ${scaleText}`.trim()
      groups.unshift({ text: chunkText, scale, value: chunk })
    }
    rest = Math.floor(rest / 1000)
    scale += 1
  }

  if (groups.length === 1) return groups[0].text
  const last = groups[groups.length - 1]
  const head = groups.slice(0, -1).map((g) => g.text).join(' ')
  const needsE = last.value < 100 || last.value % 100 === 0
  return `${head}${needsE ? ' e ' : ' '}${last.text}`
}

export function amountToWordsPtBR(value: number): string {
  const totalCents = Math.round(Math.abs(Number(value) || 0) * 100)
  const reais = Math.floor(totalCents / 100)
  const cents = totalCents % 100

  const reaisText = numberToWordsPtBR(reais)
  const realWord = reais === 1 ? 'real' : 'reais'
  const deText = reais >= 1_000_000 && reais % 1_000_000 === 0 ? ' de' : ''

  let text = `${reaisText}${deText} ${realWord}`
  if (cents > 0) {
    text += ` e ${numberToWordsPtBR(cents)} ${cents === 1 ? 'centavo' : 'centavos'}`
  }
  return text
}

/** Texto corrido do recibo (usado no PNG; o documento o compõe com negritos). */
export function buildReceiptBodyText(data: ReceiptData, amountLabel: string): string {
  const docPart = data.clientDocument
    ? `, inscrito(a) no CPF/CNPJ sob o nº ${data.clientDocument}`
    : ''
  const reference =
    data.kind === 'titulo'
      ? 'referente à quitação total do título abaixo identificado.'
      : `referente ao pagamento da parcela ${data.installmentLabel || ''} do contrato abaixo identificado.`
  const paymentPart = data.paymentMethod
    ? ` Pagamento realizado via ${data.paymentMethod} em ${data.paymentDate}.`
    : ''
  return `Recebi de ${data.clientName}${docPart}, a importância de ${amountLabel} (${amountToWordsPtBR(data.amount)}), ${reference}${paymentPart} Para clareza, firmo o presente recibo, dando plena quitação do valor nele descrito.`
}

/**
 * Redimensiona a imagem da assinatura antes de salvar: largura máxima de
 * 640px (PNG mantém a transparência; demais formatos viram JPEG leve).
 * Evita gravar um arquivo enorme como data URL na configuração.
 */
export async function processSignatureImage(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        const naturalWidth = img.naturalWidth || img.width || 640
        const naturalHeight = img.naturalHeight || img.height || 200
        const scale = Math.min(1, 640 / naturalWidth)
        const width = Math.max(1, Math.round(naturalWidth * scale))
        const height = Math.max(1, Math.round(naturalHeight * scale))
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Canvas indisponível.')
        const keepAlpha = file.type === 'image/png' || file.type === 'image/webp'
        if (!keepAlpha) {
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, width, height)
        }
        ctx.drawImage(img, 0, 0, width, height)
        resolve(canvas.toDataURL(keepAlpha ? 'image/png' : 'image/jpeg', 0.88))
      } catch (error) {
        reject(error instanceof Error ? error : new Error('Não foi possível processar a imagem.'))
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Não foi possível ler a imagem enviada.'))
    }
    img.src = url
  })
}
