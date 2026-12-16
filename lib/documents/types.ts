// Tipos compartilhados do motor de documentos do InoveJuris.
// Este modulo e puro e roda no servidor (Node) e em testes.

export type DocumentVariableType =
  | 'text'
  | 'number'
  | 'currency'
  | 'date'
  | 'boolean'
  | 'auto'
  | 'cpf-cnpj'
  | 'cep'

export interface DocumentVariable {
  /** Nome da tag usada no template, sem colchetes. Ex.: clients.name */
  sourceKey: string
  label: string
  category: string
  type: DocumentVariableType
  required?: boolean
  /**
   * Campo da linha em memoria quando difere do nome da tag
   * (ex.: process.value le case_value; lawyer.oab le oab_number).
   */
  sourceField?: string
  /**
   * Coluna real de origem no banco. Usada pelo teste de contrato para impedir
   * que o catalogo prometa campo que nao existe.
   */
  schema?: { table: string; column: string }
  /** Exemplo de valor ja formatado, exibido na paleta/checklist. */
  example?: string
  /**
   * Variavel calculada na geracao (representacao/responsavel/menor): nao vem
   * de coluna do banco e nao pode ser sobrescrita por valor manual.
   */
  computed?: boolean
}

export interface DocumentIssue {
  level: 'error' | 'warning'
  code: string
  message: string
  tag?: string
}

export interface TemplateStats {
  bytes: number
  entries: number
  uncompressedBytes: number
}

export interface TemplateAnalysis {
  tags: string[]
  issues: DocumentIssue[]
  /** DOCX canonico (tags quebradas reunidas), pronto para armazenar. */
  normalized: Buffer
  stats: TemplateStats
}

export class DocumentTemplateError extends Error {
  readonly issues: DocumentIssue[]

  constructor(message: string, issues: DocumentIssue[] = []) {
    super(message)
    this.name = 'DocumentTemplateError'
    this.issues = issues
  }
}

/** Converte MultiError do Docxtemplater (ou erro comum) em issues legiveis. */
export function issuesFromError(error: unknown): DocumentIssue[] {
  const candidate = error as {
    properties?: { errors?: unknown[] }
    errors?: unknown[]
    message?: string
  }
  const errors = candidate?.properties?.errors ?? candidate?.errors

  if (Array.isArray(errors) && errors.length > 0) {
    return errors.map((item) => {
      const entry = item as {
        properties?: { id?: string; explanation?: string; xtag?: string }
        message?: string
      }
      return {
        level: 'error' as const,
        code: String(entry?.properties?.id || 'TEMPLATE_ERROR').toUpperCase(),
        message: entry?.properties?.explanation || entry?.message || 'Erro no modelo.',
        tag: entry?.properties?.xtag || undefined,
      }
    })
  }

  return [
    {
      level: 'error',
      code: 'TEMPLATE_ERROR',
      message: candidate?.message || 'Falha ao processar o modelo.',
    },
  ]
}
