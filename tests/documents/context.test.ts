import { describe, expect, it } from 'vitest'
import { buildDocumentContext } from '@/lib/documents/context'

const referenceDate = new Date(2026, 11, 15)

describe('buildDocumentContext', () => {
  it('formata campos do cliente e zera ausentes', () => {
    const context = buildDocumentContext({
      client: {
        name: 'Maria Silva',
        document: '12345678909',
        birthDate: '1990-05-20',
        city: 'Sao Paulo',
        uf: 'SP',
      },
      referenceDate,
    })

    expect(context['clients.name']).toBe('Maria Silva')
    expect(context['clients.document']).toBe('123.456.789-09')
    expect(context['clients.birthDate']).toBe('20/05/1990')
    expect(context['clients.city']).toBe('Sao Paulo')
    expect(context['clients.email']).toBe('')
  })

  it('separa cliente principal e segundo cliente', () => {
    const context = buildDocumentContext({
      client: { name: 'Maria' },
      client2: { name: 'Joao' },
      referenceDate,
    })

    expect(context['clients.name']).toBe('Maria')
    expect(context['client2.name']).toBe('Joao')
  })

  it('usa case_value como valor do processo e formata moeda', () => {
    const context = buildDocumentContext({
      process: { number: '0001', case_value: 12500, comarca: 'Sao Paulo' },
      referenceDate,
    })

    expect(context['process.number']).toBe('0001')
    expect(context['process.value']).toBe('R$ 12.500,00')
    expect(context['process.comarca']).toBe('Sao Paulo')
  })

  it('resolve contrato, produto e advogado enriquecidos', () => {
    const context = buildDocumentContext({
      contract: {
        contractValue: '12500.00',
        installmentsCount: 5,
        contractDate: '2026-12-01',
      },
      product: { name: 'Consultoria', lawArea: 'Civel' },
      lawyer: { name: 'Ana Costa', oab_number: '12345', uf_oab: 'SP', email: 'ana@example.com' },
      referenceDate,
    })

    expect(context['contract.contractValue']).toBe('R$ 12.500,00')
    expect(context['contract.installmentsCount']).toBe('5')
    expect(context['contract.contractDate']).toBe('01/12/2026')
    expect(context['product.lawArea']).toBe('Civel')
    expect(context['lawyer.oab']).toBe('12345')
    expect(context['lawyer.ufOab']).toBe('SP')
    expect(context['lawyer.email']).toBe('ana@example.com')
  })

  it('gera datas de referencia', () => {
    const context = buildDocumentContext({ referenceDate })

    expect(context['currentDate']).toBe('15/12/2026')
    expect(context['currentDateExt']).toBe('15 de dezembro de 2026')
  })

  it('nao deixa chave do catalogo sem valor definido', () => {
    const context = buildDocumentContext({ referenceDate })

    for (const value of Object.values(context)) {
      expect(typeof value).toBe('string')
    }
  })
})
