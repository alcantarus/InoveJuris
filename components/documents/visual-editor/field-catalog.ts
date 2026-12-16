// Catálogo de campos do Editor Visual de modelos (mockup B).
//
// Fonte única: DOCUMENT_CATALOG do motor, que já inclui as variáveis
// calculadas de representação legal (responsavel.*, responsavel2.*,
// representacao.*, menor.*). O dicionário antigo de 56 variáveis
// (lib/document-variables.ts) NÃO é usado aqui.
//
// Módulo puro (sem React): busca por nome comum/sinônimo, valores de exemplo
// fictícios e sugestão de vínculo para etiqueta não vinculada. Testável.

import { DOCUMENT_CATALOG } from '@/lib/documents/catalog'
import type { DocumentVariable } from '@/lib/documents/types'

export interface EditorField extends DocumentVariable {
  /** Palavras que o usuário digita na busca (nome comum, sinônimos). */
  synonyms: string[]
  /** Valor fictício que aparecerá na prévia "Como fica". */
  example: string
}

/** Sinônimos por coluna (parte depois do ponto) e por sourceKey completo. */
const SYNONYMS_BY_COLUMN: Record<string, string[]> = {
  name: ['nome', 'cliente'],
  document: ['cpf', 'cnpj', 'documento', 'identidade fiscal'],
  birthDate: ['nascimento', 'aniversario', 'idade', 'data de nascimento'],
  civilStatus: ['estado civil', 'casado', 'solteiro'],
  nationality: ['nacionalidade', 'brasileiro'],
  profession: ['profissao', 'ocupacao', 'trabalho'],
  email: ['email', 'e-mail', 'correio eletronico'],
  phone: ['telefone', 'celular', 'whatsapp', 'contato'],
  address: ['endereco', 'logradouro', 'rua', 'avenida', 'domicilio', 'residencia'],
  addressNumber: ['numero da casa', 'numero do endereco', 'endereco'],
  addressComplement: ['complemento', 'apartamento', 'bloco', 'endereco'],
  neighborhood: ['bairro', 'endereco'],
  city: ['cidade', 'municipio', 'endereco'],
  uf: ['estado', 'uf', 'endereco'],
  cep: ['cep', 'codigo postal', 'endereco'],
  pisNisNit: ['pis', 'nis', 'nit'],
  legalRepresentative: ['representante legal', 'responsavel'],
  isMinor: ['menor', 'menor de idade'],
  status: ['situacao', 'status'],
  type: ['tipo', 'pessoa fisica', 'pessoa juridica'],
  number: ['numero do processo', 'processo', 'autos'],
  court: ['vara', 'juizo', 'juiz'],
  phase: ['fase', 'andamento'],
  comarca: ['comarca', 'foro'],
  tribunal: ['tribunal', 'tj', 'trt'],
  priority: ['prioridade', 'urgente'],
  riskAssessment: ['risco'],
  value: ['valor da causa', 'causa'],
  distributionDate: ['distribuicao', 'ajuizamento'],
  contractValue: ['valor do contrato', 'honorarios', 'preco'],
  paymentMethod: ['pagamento', 'forma de pagamento'],
  installmentsCount: ['parcelas', 'prestacoes'],
  contractDate: ['data do contrato', 'assinatura'],
  commissionPercent: ['honorarios', 'percentual', 'porcentagem'],
  commissionValue: ['honorarios', 'comissao'],
  amountReceivable: ['a receber', 'saldo'],
  amountReceived: ['recebido', 'pago'],
  processNumber: ['numero do processo', 'processo'],
  launchDate: ['lancamento'],
  observations: ['observacoes', 'obs', 'notas'],
  lawArea: ['area', 'area do direito', 'ramo'],
  oab: ['oab', 'advogado', 'inscricao', 'carteira'],
  ufOab: ['oab', 'seccional', 'uf da oab'],
  specialty: ['especialidade', 'area'],
}

const SYNONYMS_BY_KEY: Record<string, string[]> = {
  'clients.name': ['outorgante', 'contratante', 'requerente', 'autor'],
  'client2.name': ['segundo cliente', 'outorgado', 'contratado', 'reu', 'conjuge'],
  'lawyer.name': ['advogado', 'outorgado', 'procurador', 'patrono'],
  'lawyer.oab': ['oab', 'inscricao oab', 'numero oab'],
  'responsavel.nome': ['mae', 'pai', 'responsavel', 'tutor', 'curador', 'guardiao'],
  'responsavel.cpf': ['cpf da mae', 'cpf do pai', 'cpf responsavel'],
  'responsavel.qualificacao': ['qualificacao mae', 'qualificacao pai', 'responsavel'],
  'responsavel2.nome': ['pai', 'segundo responsavel', 'guarda compartilhada'],
  'responsavel2.qualificacao': ['qualificacao pai', 'segundo responsavel', 'guarda compartilhada'],
  'representacao.frase': ['representado', 'assistido', 'menor', 'representacao'],
  'menor.qualificacao': ['menor', 'crianca', 'adolescente', 'qualificacao menor'],
  currentDate: ['hoje', 'data de hoje', 'data atual'],
  currentDateExt: ['hoje', 'data por extenso', 'data atual'],
  'product.name': ['servico', 'produto', 'objeto'],
}

/** Valores de exemplo fictícios (cliente de exemplo da prévia). */
const EXAMPLE_BY_COLUMN: Record<string, string> = {
  document: '123.456.789-09',
  birthDate: '10/03/1990',
  civilStatus: 'casada',
  nationality: 'brasileira',
  profession: 'professora',
  email: 'maria.exemplo@email.com',
  phone: '(11) 98765-4321',
  address: 'Rua das Flores',
  addressNumber: '123',
  addressComplement: 'apto. 45',
  neighborhood: 'Centro',
  city: 'São Paulo',
  uf: 'SP',
  cep: '01001-000',
  pisNisNit: '123.45678.90-1',
  legalRepresentative: 'Ana Exemplo da Silva',
  isMinor: 'Não',
  status: 'Ativo',
  type: 'Pessoa física',
}

const EXAMPLE_BY_KEY: Record<string, string> = {
  'clients.name': 'Maria Exemplo da Silva',
  'client2.name': 'João Exemplo de Souza',
  'process.number': '1001234-56.2026.8.26.0100',
  'process.court': '2ª Vara Cível',
  'process.type': 'Ação de cobrança',
  'process.status': 'Em andamento',
  'process.phase': 'Instrução',
  'process.comarca': 'São Paulo',
  'process.tribunal': 'TJSP',
  'process.priority': 'Normal',
  'process.riskAssessment': 'Baixo',
  'process.value': 'R$ 50.000,00',
  'process.distributionDate': '15/01/2026',
  'contract.contractValue': 'R$ 12.000,00',
  'contract.paymentMethod': 'Pix em 3 parcelas',
  'contract.installmentsCount': '3',
  'contract.contractDate': '02/02/2026',
  'contract.commissionPercent': '20',
  'contract.commissionValue': 'R$ 2.400,00',
  'contract.amountReceivable': 'R$ 9.600,00',
  'contract.amountReceived': 'R$ 2.400,00',
  'contract.status': 'Vigente',
  'contract.processNumber': '1001234-56.2026.8.26.0100',
  'contract.launchDate': '02/02/2026',
  'contract.observations': 'Sem observações',
  'product.name': 'Assessoria jurídica mensal',
  'product.lawArea': 'Direito Civil',
  'lawyer.name': 'Dra. Laura Exemplo Prado',
  'lawyer.oab': '123.456',
  'lawyer.ufOab': 'SP',
  'lawyer.specialty': 'Direito Civil',
  'lawyer.email': 'laura.exemplo@escritorio.com.br',
  currentDate: '16/12/2026',
  currentDateExt: '16 de dezembro de 2026',
  'responsavel.nome': 'Ana Exemplo da Silva',
  'responsavel.cpf': '987.654.321-00',
  'responsavel.qualificacao':
    'Ana Exemplo da Silva, casada, enfermeira, portadora do CPF nº 987.654.321-00, residente e domiciliada em Rua das Flores, 123, Centro, São Paulo/SP, CEP 01001-000',
  'representacao.frase':
    ', neste ato representado(a) por sua mãe, Ana Exemplo da Silva, portadora do CPF nº 987.654.321-00',
  'representacao.tipo': 'representacao',
  'menor.idade': '9',
  'menor.qualificacao': 'Pedro Exemplo da Silva, menor, CPF nº 111.222.333-44',
  'responsavel.rg': '12.345.678-9',
  'responsavel.relacao': 'mãe',
  'responsavel.endereco': 'Rua das Flores, 123, Centro, São Paulo/SP, CEP 01001-000',
  'responsavel2.nome': 'Carlos Exemplo da Silva',
  'responsavel2.cpf': '555.666.777-88',
  'responsavel2.rg': '98.765.432-1',
  'responsavel2.relacao': 'pai',
  'responsavel2.qualificacao':
    'Carlos Exemplo da Silva, casado, comerciante, portador do CPF nº 555.666.777-88',
  'responsavel2.endereco': 'Rua das Flores, 123, Centro, São Paulo/SP, CEP 01001-000',
  'menor.nome': 'Pedro Exemplo da Silva',
  'menor.cpf': '111.222.333-44',
  'menor.nascimento': '05/06/2017',
}

function columnOf(sourceKey: string): string {
  const parts = sourceKey.split('.')
  return parts[parts.length - 1]
}

function synonymsFor(variable: DocumentVariable): string[] {
  const set = new Set<string>()
  for (const s of SYNONYMS_BY_COLUMN[columnOf(variable.sourceKey)] ?? []) set.add(s)
  for (const s of SYNONYMS_BY_KEY[variable.sourceKey] ?? []) set.add(s)
  return [...set]
}

function exampleFor(variable: DocumentVariable): string {
  return (
    EXAMPLE_BY_KEY[variable.sourceKey] ??
    EXAMPLE_BY_COLUMN[columnOf(variable.sourceKey)] ??
    variable.label
  )
}

/** Todos os campos inseríveis no editor: o catálogo oficial do motor. */
export const EDITOR_FIELDS: EditorField[] = DOCUMENT_CATALOG.map((variable) => ({
  ...variable,
  synonyms: synonymsFor(variable),
  example: exampleFor(variable),
}))

export const EDITOR_FIELD_BY_KEY: ReadonlyMap<string, EditorField> = new Map(
  EDITOR_FIELDS.map((field) => [field.sourceKey, field])
)

export const EDITOR_FIELD_CATEGORIES: readonly string[] = Array.from(
  new Set(EDITOR_FIELDS.map((field) => field.category))
)

export function fieldLabel(sourceKey: string): string {
  return EDITOR_FIELD_BY_KEY.get(sourceKey)?.label ?? sourceKey
}

/** Remove acentos, baixa caixa e normaliza separadores para comparar textos. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function tokensOf(text: string): string[] {
  return normalizeText(text).split(' ').filter(Boolean)
}

/**
 * Busca da paleta "Inserir campo": aceita nome comum e sinônimo
 * ("endereço", "oab", "cpf", "nome da mãe"...). Sem termo, devolve tudo.
 */
export function searchFields(query: string): EditorField[] {
  const term = normalizeText(query)
  if (!term) return EDITOR_FIELDS
  const termTokens = term.split(' ')

  const scored = EDITOR_FIELDS.map((field) => {
    const haystacks = [
      normalizeText(field.label),
      normalizeText(field.sourceKey),
      normalizeText(field.category),
      ...field.synonyms.map(normalizeText),
    ]
    let score = 0
    for (const hay of haystacks) {
      if (hay === term) score = Math.max(score, 100)
      else if (hay.startsWith(term)) score = Math.max(score, 80)
      else if (hay.includes(term)) score = Math.max(score, 60)
      else if (termTokens.every((t) => hay.includes(t))) score = Math.max(score, 40)
    }
    return { field, score }
  }).filter((entry) => entry.score > 0)

  scored.sort((a, b) => b.score - a.score || a.field.label.localeCompare(b.field.label, 'pt-BR'))
  return scored.map((entry) => entry.field)
}

/** Distância de edição simples (para etiquetas com erro de digitação). */
export function editDistance(a: string, b: string): number {
  const rows = a.length + 1
  const cols = b.length + 1
  const dist: number[][] = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  )
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dist[i][j] = Math.min(dist[i - 1][j] + 1, dist[i][j - 1] + 1, dist[i - 1][j - 1] + cost)
    }
  }
  return dist[a.length][b.length]
}

/**
 * Apelidos frequentes de etiquetas livres em modelos antigos -> campo do
 * catálogo. É a primeira fonte da sugestão de 1 clique.
 */
const TAG_ALIASES: Record<string, string> = {
  nome: 'clients.name',
  nomecliente: 'clients.name',
  nomecompleto: 'clients.name',
  cliente: 'clients.name',
  outorgante: 'clients.name',
  contratante: 'clients.name',
  requerente: 'clients.name',
  cpf: 'clients.document',
  cnpj: 'clients.document',
  documento: 'clients.document',
  cpfcliente: 'clients.document',
  rg: 'clients.document',
  endereco: 'clients.address',
  logradouro: 'clients.address',
  rua: 'clients.address',
  bairro: 'clients.neighborhood',
  cidade: 'clients.city',
  estado: 'clients.uf',
  cep: 'clients.cep',
  telefone: 'clients.phone',
  celular: 'clients.phone',
  email: 'clients.email',
  profissao: 'clients.profession',
  estadocivil: 'clients.civilStatus',
  nacionalidade: 'clients.nationality',
  nascimento: 'clients.birthDate',
  datanascimento: 'clients.birthDate',
  nome2: 'client2.name',
  segundocliente: 'client2.name',
  processo: 'process.number',
  numeroprocesso: 'process.number',
  vara: 'process.court',
  juizo: 'process.court',
  comarca: 'process.comarca',
  tribunal: 'process.tribunal',
  valorcausa: 'process.value',
  valorcontrato: 'contract.contractValue',
  honorarios: 'contract.commissionValue',
  advogado: 'lawyer.name',
  nomeadvogado: 'lawyer.name',
  oab: 'lawyer.oab',
  data: 'currentDate',
  dataatual: 'currentDate',
  hoje: 'currentDate',
  dataextenso: 'currentDateExt',
  responsavel: 'responsavel.nome',
  nomeresponsavel: 'responsavel.nome',
  mae: 'responsavel.nome',
  pai: 'responsavel.nome',
  cpfresponsavel: 'responsavel.cpf',
}

export interface BindingSuggestion {
  field: EditorField
  /** 0..1 — confiança da sugestão. */
  confidence: number
  reason: string
}

/**
 * Sugere o campo do catálogo para uma etiqueta livre do Word
 * (ex.: [[nome_cliente]] -> Nome completo). Retorna null se nada for
 * minimamente parecido — nesse caso a UI oferece busca manual.
 */
export function suggestBinding(tag: string): BindingSuggestion | null {
  const exact = EDITOR_FIELD_BY_KEY.get(tag)
  if (exact) return { field: exact, confidence: 1, reason: 'Etiqueta já usa o nome oficial do campo.' }

  const compact = normalizeText(tag).replace(/ /g, '')
  const alias = TAG_ALIASES[compact]
  if (alias) {
    const field = EDITOR_FIELD_BY_KEY.get(alias)
    if (field) return { field, confidence: 0.95, reason: 'Nome conhecido de modelos antigos.' }
  }

  const tagTokens = new Set(tokensOf(tag))
  let best: BindingSuggestion | null = null

  for (const field of EDITOR_FIELDS) {
    const candidates = [
      normalizeText(field.label),
      normalizeText(field.sourceKey),
      ...field.synonyms.map(normalizeText),
    ]
    let score = 0
    for (const candidate of candidates) {
      const candidateTokens = candidate.split(' ').filter(Boolean)
      const overlap = candidateTokens.filter((t) => tagTokens.has(t)).length
      if (overlap > 0) {
        score = Math.max(score, overlap / Math.max(candidateTokens.length, tagTokens.size))
      }
      const compactCandidate = candidate.replace(/ /g, '')
      if (compactCandidate.length >= 4 && compact.length >= 4) {
        const distance = editDistance(compact, compactCandidate)
        const similarity = 1 - distance / Math.max(compact.length, compactCandidate.length)
        if (similarity >= 0.75) score = Math.max(score, similarity * 0.9)
      }
    }
    if (score >= 0.45 && (!best || score > best.confidence)) {
      best = { field, confidence: score, reason: 'Nome parecido com o campo.' }
    }
  }

  return best
}
