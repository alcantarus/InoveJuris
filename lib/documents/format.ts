// Formatadores pt-BR usados nos documentos. Funcoes puras, sem dependencia
// de banco ou de ambiente.

import type { DocumentVariableType } from './types'

const MONTHS = [
  'janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const NUMBER = new Intl.NumberFormat('pt-BR')

export interface DateParts {
  year: number
  month: number
  day: number
}

/**
 * Le data do banco (Date, 'YYYY-MM-DD' ou 'DD/MM/YYYY') sem sofrer deslocamento
 * de fuso: data pura e tratada como data, nao como instante.
 */
export function toDateParts(value: unknown): DateParts | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null
    return { year: value.getFullYear(), month: value.getMonth() + 1, day: value.getDate() }
  }
  if (typeof value === 'string') {
    const text = value.trim()
    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (iso) return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) }
    const br = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
    if (br) return { year: Number(br[3]), month: Number(br[2]), day: Number(br[1]) }
  }
  return null
}

export function formatDateBR(value: unknown): string {
  const date = toDateParts(value)
  if (!date) return ''
  const day = String(date.day).padStart(2, '0')
  const month = String(date.month).padStart(2, '0')
  return `${day}/${month}/${date.year}`
}

export function formatDateLong(value: unknown): string {
  const date = toDateParts(value)
  if (!date) return ''
  return `${date.day} de ${MONTHS[date.month - 1]} de ${date.year}`
}

/** Aceita number ou string numerica, inclusive 'R$ 12.500,00'. */
export function parseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null

  const text = value.trim()
  if (!text) return null

  const normalized = text
    .replace(/[^\d,.-]/g, '')
    .replace(/\.(?=\d{3}(\D|$))/g, '')
    .replace(',', '.')

  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

export function formatCurrencyBRL(value: unknown): string {
  const number = parseNumber(value)
  if (number === null) return ''
  return BRL.format(number).replace(/\u00A0/g, ' ')
}

export function formatNumberBR(value: unknown): string {
  const number = parseNumber(value)
  if (number === null) return ''
  return NUMBER.format(number)
}

export function formatCpfCnpj(value: unknown): string {
  const original = String(value ?? '').trim()
  const digits = original.replace(/\D/g, '')
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (digits.length === 14) return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return original
}

/** CEP: 8 digitos viram 00000-000; outro formato sai como cadastrado. */
export function formatCep(value: unknown): string {
  const original = String(value ?? '').trim()
  const digits = original.replace(/\D/g, '')
  if (digits.length === 8) return `${digits.slice(0, 5)}-${digits.slice(5)}`
  return original
}

export function formatBoolean(value: unknown): string {
  if (value === true || value === 'true' || value === 1 || value === '1') return 'Sim'
  if (value === false || value === 'false' || value === 0 || value === '0') return 'Nao'
  return ''
}

export function formatValue(value: unknown, type: DocumentVariableType): string {
  if (value === null || value === undefined) return ''

  switch (type) {
    case 'date':
      return formatDateBR(value)
    case 'currency':
      return formatCurrencyBRL(value)
    case 'number':
      return formatNumberBR(value)
    case 'boolean':
      return formatBoolean(value)
    case 'cpf-cnpj':
      return formatCpfCnpj(value)
    case 'cep':
      return formatCep(value)
    case 'auto':
    case 'text':
    default:
      return String(value).trim()
  }
}
