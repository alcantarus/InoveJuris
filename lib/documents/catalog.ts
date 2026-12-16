// Catalogo oficial de variaveis do motor de documentos.
//
// Regras:
//  - sourceKey e o nome da tag no template, sem colchetes.
//  - schema aponta para a coluna REAL do banco (validado em teste de contrato).
//  - `product.lawArea` e `lawyer.email` vem de join: o resolvedor que monta o
//    contexto deve entregar a linha ja enriquecida (lawArea / email).
//  - `dates.*` sao calculadas na geracao (nao existem no banco).

import type { DocumentVariable, DocumentVariableType } from './types'

const CLIENT_FIELDS: Array<[column: string, label: string, type: DocumentVariableType]> = [
  ['name', 'Nome completo', 'text'],
  ['document', 'CPF/CNPJ', 'cpf-cnpj'],
  ['birthDate', 'Data de nascimento', 'date'],
  ['civilStatus', 'Estado civil', 'text'],
  ['nationality', 'Nacionalidade', 'text'],
  ['profession', 'Profissao', 'text'],
  ['email', 'E-mail', 'text'],
  ['phone', 'Telefone', 'text'],
  ['address', 'Logradouro', 'text'],
  ['addressNumber', 'Numero', 'text'],
  ['addressComplement', 'Complemento', 'text'],
  ['neighborhood', 'Bairro', 'text'],
  ['city', 'Cidade', 'text'],
  ['uf', 'UF', 'text'],
  ['cep', 'CEP', 'cep'],
  ['pisNisNit', 'PIS/NIS/NIT', 'text'],
  ['legalRepresentative', 'Representante legal (legado)', 'text'],
  ['isMinor', 'Menor de idade', 'boolean'],
  ['status', 'Status do cliente', 'text'],
  ['type', 'Tipo de pessoa', 'text'],
]

const CLIENT_EXAMPLES: Record<string, string> = {
  document: '123.456.789-09',
  cep: '01310-100',
  birthDate: '20/05/1990',
}

function clientVariables(prefix: 'clients' | 'client2', category: string): DocumentVariable[] {
  return CLIENT_FIELDS.map(([column, label, type]) => ({
    sourceKey: `${prefix}.${column}`,
    label,
    category,
    type,
    schema: { table: 'clients', column },
    example: CLIENT_EXAMPLES[column],
  }))
}

/**
 * Variaveis calculadas da representacao legal (menor/curatelado).
 * Nao apontam para coluna: sao resolvidas por representation.ts a partir dos
 * vinculos de responsavel. Ficam no catalogo para aparecerem na paleta, no
 * mapeamento (bindings) e no checklist com label/categoria/exemplo.
 */
function computedVariables(
  prefix: string,
  category: string,
  fields: Array<[field: string, label: string, type: DocumentVariableType, example: string]>
): DocumentVariable[] {
  return fields.map(([field, label, type, example]) => ({
    sourceKey: `${prefix}.${field}`,
    label,
    category,
    type,
    example,
    computed: true,
  }))
}

const GUARDIAN_FIELDS: Array<[string, string, DocumentVariableType, string]> = [
  ['nome', 'Nome do responsavel legal', 'text', 'Helena Silva'],
  ['cpf', 'CPF do responsavel legal', 'cpf-cnpj', '987.654.321-00'],
  ['rg', 'RG do responsavel legal', 'text', '12.345.678-9'],
  ['relacao', 'Relacao com o cliente (mae, pai, tutor...)', 'text', 'mae'],
  ['qualificacao', 'Qualificacao completa do responsavel', 'text', 'Helena Silva, casada, professora, portador(a) do CPF no 987.654.321-00'],
  ['endereco', 'Endereco do responsavel legal', 'text', 'Rua A, 100 - Centro - Sao Paulo/SP - CEP 01310-100'],
]

export const DOCUMENT_CATALOG: DocumentVariable[] = [
  ...clientVariables('clients', 'Cliente principal'),
  ...clientVariables('client2', '2o cliente'),

  { sourceKey: 'process.number', label: 'Numero do processo', category: 'Processo', type: 'text', schema: { table: 'processes', column: 'number' } },
  { sourceKey: 'process.court', label: 'Vara/Juizo', category: 'Processo', type: 'text', schema: { table: 'processes', column: 'court' } },
  { sourceKey: 'process.type', label: 'Tipo de acao', category: 'Processo', type: 'text', schema: { table: 'processes', column: 'type' } },
  { sourceKey: 'process.status', label: 'Status', category: 'Processo', type: 'text', schema: { table: 'processes', column: 'status' } },
  { sourceKey: 'process.phase', label: 'Fase processual', category: 'Processo', type: 'text', schema: { table: 'processes', column: 'phase' } },
  { sourceKey: 'process.comarca', label: 'Comarca', category: 'Processo', type: 'text', schema: { table: 'processes', column: 'comarca' } },
  { sourceKey: 'process.tribunal', label: 'Tribunal', category: 'Processo', type: 'text', schema: { table: 'processes', column: 'tribunal' } },
  { sourceKey: 'process.priority', label: 'Prioridade', category: 'Processo', type: 'text', schema: { table: 'processes', column: 'priority' } },
  { sourceKey: 'process.riskAssessment', label: 'Risco processual', category: 'Processo', type: 'text', schema: { table: 'processes', column: 'risk_assessment' } },
  { sourceKey: 'process.value', label: 'Valor da causa', category: 'Processo', type: 'currency', sourceField: 'case_value', schema: { table: 'processes', column: 'case_value' } },
  { sourceKey: 'process.distributionDate', label: 'Data de distribuicao', category: 'Processo', type: 'date', schema: { table: 'processes', column: 'distribution_date' } },

  { sourceKey: 'contract.contractValue', label: 'Valor do contrato', category: 'Contrato', type: 'currency', schema: { table: 'contracts', column: 'contractValue' } },
  { sourceKey: 'contract.paymentMethod', label: 'Forma de pagamento', category: 'Contrato', type: 'text', schema: { table: 'contracts', column: 'paymentMethod' } },
  { sourceKey: 'contract.installmentsCount', label: 'Qtd. de parcelas', category: 'Contrato', type: 'number', schema: { table: 'contracts', column: 'installmentsCount' } },
  { sourceKey: 'contract.contractDate', label: 'Data do contrato', category: 'Contrato', type: 'date', schema: { table: 'contracts', column: 'contractDate' } },
  { sourceKey: 'contract.commissionPercent', label: 'Honorarios (%)', category: 'Contrato', type: 'number', schema: { table: 'contracts', column: 'commissionPercent' } },
  { sourceKey: 'contract.commissionValue', label: 'Honorarios (R$)', category: 'Contrato', type: 'currency', schema: { table: 'contracts', column: 'commissionValue' } },
  { sourceKey: 'contract.amountReceivable', label: 'Valor a receber', category: 'Contrato', type: 'currency', schema: { table: 'contracts', column: 'amountReceivable' } },
  { sourceKey: 'contract.amountReceived', label: 'Valor recebido', category: 'Contrato', type: 'currency', schema: { table: 'contracts', column: 'amountReceived' } },
  { sourceKey: 'contract.status', label: 'Status do contrato', category: 'Contrato', type: 'text', schema: { table: 'contracts', column: 'status' } },
  { sourceKey: 'contract.processNumber', label: 'Numero do processo no contrato', category: 'Contrato', type: 'text', schema: { table: 'contracts', column: 'processNumber' } },
  { sourceKey: 'contract.launchDate', label: 'Data de lancamento', category: 'Contrato', type: 'date', schema: { table: 'contracts', column: 'launchDate' } },
  { sourceKey: 'contract.observations', label: 'Observacoes', category: 'Contrato', type: 'text', schema: { table: 'contracts', column: 'observations' } },

  { sourceKey: 'product.name', label: 'Nome do produto/servico', category: 'Produto', type: 'text', schema: { table: 'products', column: 'name' } },
  { sourceKey: 'product.lawArea', label: 'Area do direito', category: 'Produto', type: 'text', schema: { table: 'law_areas', column: 'name' } },

  { sourceKey: 'lawyer.name', label: 'Nome do advogado', category: 'Advogado', type: 'text', schema: { table: 'lawyers', column: 'name' } },
  { sourceKey: 'lawyer.oab', label: 'OAB', category: 'Advogado', type: 'text', sourceField: 'oab_number', schema: { table: 'lawyers', column: 'oab_number' } },
  { sourceKey: 'lawyer.ufOab', label: 'UF da OAB', category: 'Advogado', type: 'text', sourceField: 'uf_oab', schema: { table: 'lawyers', column: 'uf_oab' } },
  { sourceKey: 'lawyer.specialty', label: 'Especialidade', category: 'Advogado', type: 'text', schema: { table: 'lawyers', column: 'specialty' } },
  { sourceKey: 'lawyer.email', label: 'E-mail do advogado', category: 'Advogado', type: 'text', schema: { table: 'users', column: 'email' } },

  { sourceKey: 'currentDate', label: 'Data atual (curta)', category: 'Datas', type: 'auto', example: '16/12/2026' },
  { sourceKey: 'currentDateExt', label: 'Data atual (extenso)', category: 'Datas', type: 'auto', example: '16 de dezembro de 2026' },

  ...computedVariables('responsavel', 'Responsavel legal', GUARDIAN_FIELDS),
  ...computedVariables(
    'responsavel2',
    'Responsavel legal',
    GUARDIAN_FIELDS.map(([field, label, type, example]) => [
      field,
      label.replace('responsavel legal', '2o responsavel legal (guarda compartilhada)'),
      type,
      example,
    ])
  ),
  ...computedVariables('representacao', 'Representacao', [
    ['frase', 'Frase de representacao/assistencia', 'text', ', neste ato representado(a) por sua mae, Helena Silva'],
    ['tipo', 'Tipo de representacao', 'text', 'representacao'],
  ]),
  ...computedVariables('menor', 'Menor/curatelado', [
    ['nome', 'Nome do menor/curatelado', 'text', 'Maria Silva'],
    ['cpf', 'CPF do menor/curatelado', 'cpf-cnpj', '123.456.789-09'],
    ['idade', 'Idade na data do documento', 'number', '14'],
    ['nascimento', 'Data de nascimento do menor', 'date', '10/05/2012'],
    ['qualificacao', 'Qualificacao completa do menor/curatelado', 'text', 'Maria Silva, portador(a) do CPF no 123.456.789-09'],
  ]),
]

export const CATALOG_BY_SOURCE: ReadonlyMap<string, DocumentVariable> = new Map(
  DOCUMENT_CATALOG.map((variable) => [variable.sourceKey, variable])
)

export const CATALOG_CATEGORIES: readonly string[] = Array.from(
  new Set(DOCUMENT_CATALOG.map((variable) => variable.category))
)

export function catalogLabel(sourceKey: string): string {
  return CATALOG_BY_SOURCE.get(sourceKey)?.label ?? sourceKey
}
