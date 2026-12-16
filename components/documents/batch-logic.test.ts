import { describe, expect, it } from 'vitest'
import {
  DOCUMENT_KITS,
  buildMatrix,
  completionFieldsFor,
  confirmAllCompletionValues,
  confirmButtonLabel,
  confirmCompletionValue,
  confirmedManualValues,
  emptyCompletionState,
  fillablePendencies,
  filterByClient,
  hasUnconfirmedValues,
  isValueConfirmed,
  matchKitTemplates,
  minorLabel,
  setCompletionDraft,
  singleGenerateBlockReason,
  suggestFileName,
  suggestNationalityDemonyms,
  summarizeReadiness,
  unconfirmedFields,
  uniqueZipName,
  type Pendency,
} from './batch-logic'

const templates = [
  { id: 't1', name: 'Procuração Ad Judicia', category: 'Inicial', published: true },
  { id: 't2', name: 'Contrato de Honorários', category: 'Inicial', published: true },
  { id: 't3', name: 'Declaração de Hipossuficiência', category: 'Inicial', published: false },
]

describe('matriz do lote', () => {
  it('cruza modelos × clientes com nome "Tipo - Cliente"', () => {
    const matrix = buildMatrix(
      templates.slice(0, 2),
      [
        { id: 1, name: 'Maria Silva' },
        { id: 2, name: 'João Souza' },
      ],
      { 1: { processId: 9 } }
    )
    expect(matrix).toHaveLength(4)
    expect(matrix[0].fileName).toBe('Procuração Ad Judicia - Maria Silva')
    expect(matrix[0].extras.processId).toBe(9)
    expect(matrix[3].clientName).toBe('João Souza')
  })

  it('preserva nome editado e valores manuais ao reconstruir', () => {
    const matrix = buildMatrix(templates.slice(0, 1), [{ id: 1, name: 'Maria' }], {}, {
      't1:1': { fileName: 'Nome meu', manualValues: { cpf: '123' } },
    })
    expect(matrix[0].fileName).toBe('Nome meu')
    expect(matrix[0].manualValues.cpf).toBe('123')
  })

  it('kit só seleciona modelo publicado que casa com a palavra-chave', () => {
    const matched = matchKitTemplates(DOCUMENT_KITS[0], templates)
    expect(matched.map((template) => template.id)).toEqual(['t1', 't2'])
  })

  it('filtra processo/contrato pelo cliente quando há vínculo', () => {
    const rows = [
      { id: 1, client_id: 10 },
      { id: 2, client_id: 20 },
    ]
    expect(filterByClient(rows, 10)).toEqual({ rows: [rows[0]], filtered: true })
    expect(filterByClient<{ id: number; client_id?: number | null }>([{ id: 3 }], 10).filtered).toBe(false)
  })

  it('rotula menor representado/assistido', () => {
    expect(minorLabel({ isMinor: true, kind: 'representacao', guardianRelation: 'mãe' })).toBe(
      'menor representado por mãe'
    )
    expect(minorLabel({ isMinor: true, kind: 'assistencia', guardianRelation: 'pai' })).toBe(
      'menor assistido por pai'
    )
    expect(minorLabel({ isMinor: false })).toBeNull()
  })

  it('digitar sem confirmar não entra na geração; confirmar entra', () => {
    const [item] = buildMatrix(templates.slice(0, 1), [{ id: 1, name: 'Maria' }], {}, {
      't1:1': { manualValues: { nacionalidade: 'Angola' } },
    })
    expect(isValueConfirmed(item, 'nacionalidade')).toBe(false)
    expect(hasUnconfirmedValues(item)).toBe(true)
    expect(confirmedManualValues(item)).toEqual({})

    const [confirmed] = buildMatrix(templates.slice(0, 1), [{ id: 1, name: 'Maria' }], {}, {
      't1:1': {
        manualValues: { nacionalidade: 'Angolano' },
        confirmedValues: { nacionalidade: 'Angolano' },
      },
    })
    expect(isValueConfirmed(confirmed, 'nacionalidade')).toBe(true)
    expect(confirmedManualValues(confirmed)).toEqual({ nacionalidade: 'Angolano' })
  })

  it('corrigir depois de confirmar reabre a confirmação e não envia o valor velho', () => {
    const [item] = buildMatrix(templates.slice(0, 1), [{ id: 1, name: 'Maria' }], {}, {
      't1:1': {
        manualValues: { nacionalidade: 'Angolana' },
        confirmedValues: { nacionalidade: 'Angolano' },
      },
    })
    expect(unconfirmedFields(item)).toEqual(['nacionalidade'])
    expect(confirmedManualValues(item)).toEqual({})
  })

  it('sugere gentílico a partir do país, sem trocar sozinho', () => {
    expect(suggestNationalityDemonyms('Angola')).toEqual(['Angolano', 'Angolana'])
    expect(suggestNationalityDemonyms('angola')).toEqual(['Angolano', 'Angolana'])
    expect(suggestNationalityDemonyms('Angolano')).toEqual([])
    expect(suggestNationalityDemonyms('Brasil')).toEqual(['Brasileiro', 'Brasileira'])
  })

  it('pendência estrutural com field não vira caixinha de completar', () => {
    const pendencies: Pendency[] = [
      { code: 'MISSING_TAG', message: 'Falta nacionalidade', field: 'cliente.nacionalidade', fieldLabel: 'Nacionalidade', savesToRegistry: true },
      { code: 'MANUAL_VALUE_REQUIRED', message: 'Preencha: Valor', field: 'valor_manual', fieldLabel: 'Valor' },
      { code: 'PROCESS_CLIENT_MISMATCH', message: 'Processo de outro cliente', field: 'processId' },
      { code: 'GUARDIAN_REQUIRED', message: 'Menor sem responsável', field: 'clientId' },
      { code: 'TEMPLATE_NOT_PUBLISHED', message: 'Sem versão publicada', field: 'templateId' },
    ]
    expect(fillablePendencies(pendencies).map((p) => p.field)).toEqual([
      'cliente.nacionalidade',
      'valor_manual',
    ])
    // Confirmado continua editável mesmo sem pendência; sem duplicar campo.
    const fields = completionFieldsFor(pendencies, {
      'cliente.nacionalidade': { label: 'Nacionalidade', savesToRegistry: true },
      profissao: { label: 'Profissão', savesToRegistry: true },
    })
    expect(fields.map((f) => f.field)).toEqual([
      'cliente.nacionalidade',
      'valor_manual',
      'profissao',
    ])
    expect(fields[0].savesToRegistry).toBe(true)
    expect(fields[1].savesToRegistry).toBe(false)
  })

  it('avulso: digitar não confirma; Confirmar congela; corrigir reabre', () => {
    const entry = { field: 'nacionalidade', label: 'Nacionalidade', savesToRegistry: true }
    let state = setCompletionDraft(emptyCompletionState(), 'nacionalidade', ' Angolano ')
    expect(isValueConfirmed(state, 'nacionalidade')).toBe(false)
    expect(confirmedManualValues(state)).toEqual({})

    state = confirmCompletionValue(state, entry)
    expect(state.manualValues.nacionalidade).toBe('Angolano')
    expect(confirmedManualValues(state)).toEqual({ nacionalidade: 'Angolano' })
    expect(state.confirmedMeta.nacionalidade).toEqual({
      label: 'Nacionalidade',
      savesToRegistry: true,
    })

    state = setCompletionDraft(state, 'nacionalidade', 'Angolana')
    expect(hasUnconfirmedValues(state)).toBe(true)
    expect(confirmedManualValues(state)).toEqual({})

    // Confirmar vazio não confirma nada; Confirmar todos ignora vazio.
    const empty = confirmCompletionValue(emptyCompletionState(), entry)
    expect(confirmedManualValues(empty)).toEqual({})
    const all = confirmAllCompletionValues(
      setCompletionDraft(emptyCompletionState(), 'nacionalidade', 'Brasileiro'),
      [entry, { field: 'profissao', label: 'Profissão', savesToRegistry: true }]
    )
    expect(confirmedManualValues(all)).toEqual({ nacionalidade: 'Brasileiro' })
    expect(confirmButtonLabel(true)).toBe('Confirmar e gravar no cadastro')
    expect(confirmButtonLabel(false)).toBe('Confirmar valor')
  })

  it('avulso: gerar bloqueado sem conferir, sem completar ou sem confirmar', () => {
    const pendencies: Pendency[] = [
      { code: 'MISSING_TAG', message: 'Falta nacionalidade', field: 'nacionalidade', fieldLabel: 'Nacionalidade', savesToRegistry: true },
    ]
    const base = { selected: true, checking: false, pendencies, state: emptyCompletionState() }
    expect(singleGenerateBlockReason({ ...base, selected: false })).toMatch(/Selecione/)
    expect(singleGenerateBlockReason({ ...base, checking: true })).toMatch(/Conferindo/)
    expect(singleGenerateBlockReason({ ...base, pendencies: null })).toMatch(/conferir/)
    expect(singleGenerateBlockReason(base)).toMatch(/Complete e confirme/)

    const drafted = setCompletionDraft(emptyCompletionState(), 'nacionalidade', 'Angolano')
    expect(singleGenerateBlockReason({ ...base, state: drafted })).toMatch(/Confirmar/)

    const confirmed = confirmCompletionValue(drafted, {
      field: 'nacionalidade',
      label: 'Nacionalidade',
      savesToRegistry: true,
    })
    // Mesmo se a conferência antiga ainda lista a pendência, confirmado libera.
    expect(singleGenerateBlockReason({ ...base, state: confirmed })).toBeNull()
    expect(singleGenerateBlockReason({ ...base, pendencies: [], state: confirmed })).toBeNull()

    // Estrutural bloqueia com a mensagem do servidor; nascimento faltante, não.
    expect(
      singleGenerateBlockReason({
        ...base,
        pendencies: [{ code: 'PROCESS_CLIENT_MISMATCH', message: 'Processo de outro cliente', field: 'processId' }],
      })
    ).toBe('Processo de outro cliente')
    expect(
      singleGenerateBlockReason({
        ...base,
        pendencies: [{ code: 'BIRTH_DATE_MISSING', message: 'Sem nascimento', field: 'clientId' }],
      })
    ).toBeNull()
  })

  it('resume prontidão e evita nome repetido no zip', () => {
    expect(summarizeReadiness([{ ready: true }, { ready: false }])).toEqual({
      total: 2,
      ready: 1,
      blocked: 1,
    })
    const used = new Set<string>()
    expect(uniqueZipName('a.docx', used)).toBe('a.docx')
    expect(uniqueZipName('a.docx', used)).toBe('a (2).docx')
    expect(suggestFileName('Petição: inicial', 'Ana/Maria')).toBe('Petição inicial - Ana Maria')
  })
})
