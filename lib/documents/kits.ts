// Kits de documentos: presets no codigo, sem tabela nova.
//
// Nao existe tabela de kits no banco; criar uma exigiria SQL e tela de
// gestao. Por enquanto o kit e uma receita de casamento por categoria/nome
// do modelo publicado: a tela oferece o kit, o backend resolve quais modelos
// da organizacao entram e quais pecas faltam. Quando houver demanda de kit
// editavel pelo usuario, ai sim vale tabela (documentado em
// docs/DOCUMENTOS-LOTE-ACERVO-20261216.md).

export interface DocumentKitPiece {
  /** Rotulo da peca no kit, ex.: "Procuracao". */
  label: string
  /** Trechos (sem acento, minusculos) procurados no nome do modelo. */
  nameIncludes: string[]
  /** Trechos procurados na categoria do modelo (opcional). */
  categoryIncludes?: string[]
}

export interface DocumentKit {
  key: string
  label: string
  description: string
  pieces: DocumentKitPiece[]
}

export const DOCUMENT_KITS: DocumentKit[] = [
  {
    key: 'kit-inicial',
    label: 'Kit inicial do cliente',
    description: 'Contrato de honorarios e procuracao para abrir o atendimento.',
    pieces: [
      { label: 'Contrato de honorarios', nameIncludes: ['contrato de honorarios', 'contrato'] },
      { label: 'Procuracao', nameIncludes: ['procuracao'] },
    ],
  },
  {
    key: 'kit-previdenciario',
    label: 'Kit previdenciario',
    description: 'Pecas usuais de acao previdenciaria.',
    pieces: [
      { label: 'Procuracao', nameIncludes: ['procuracao'] },
      { label: 'Contrato de honorarios', nameIncludes: ['contrato de honorarios', 'contrato'] },
      {
        label: 'Peticao inicial',
        nameIncludes: ['peticao inicial', 'inicial'],
        categoryIncludes: ['previdenciario', 'inss'],
      },
      { label: 'Declaracao de hipossuficiencia', nameIncludes: ['hipossuficiencia', 'justica gratuita'] },
    ],
  },
  {
    key: 'kit-menor',
    label: 'Kit menor representado',
    description: 'Documentos com representacao/assistencia do responsavel legal.',
    pieces: [
      { label: 'Procuracao', nameIncludes: ['procuracao'] },
      { label: 'Contrato de honorarios', nameIncludes: ['contrato de honorarios', 'contrato'] },
      { label: 'Declaracao do responsavel', nameIncludes: ['declaracao'] },
    ],
  },
]

export interface KitTemplateCandidate {
  id: string
  name: string
  category?: string | null
}

export interface ResolvedKitPiece {
  label: string
  templateId: string | null
  templateName: string | null
}

export interface ResolvedKit {
  key: string
  label: string
  description: string
  pieces: ResolvedKitPiece[]
  /** Rotulos das pecas sem modelo correspondente publicado. */
  missingPieces: string[]
}

function normalize(text: string): string {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function pieceMatches(piece: DocumentKitPiece, template: KitTemplateCandidate): boolean {
  const name = normalize(template.name)
  const category = normalize(template.category ?? '')
  const byName = piece.nameIncludes.some((needle) => name.includes(normalize(needle)))
  if (!byName) return false
  if (!piece.categoryIncludes?.length) return true
  // Categoria, quando a peca pede, restringe: nome certo na area errada nao entra.
  return piece.categoryIncludes.some((needle) => category.includes(normalize(needle)))
}

/**
 * Resolve os kits contra os modelos disponiveis (ja filtrados por
 * organizacao/ambiente/publicado por quem chama). Um modelo nao ocupa duas
 * pecas do mesmo kit.
 */
export function resolveDocumentKits(templates: KitTemplateCandidate[]): ResolvedKit[] {
  return DOCUMENT_KITS.map((kit) => {
    const used = new Set<string>()
    const pieces = kit.pieces.map((piece) => {
      const match = templates.find(
        (template) => !used.has(template.id) && pieceMatches(piece, template)
      )
      if (match) used.add(match.id)
      return {
        label: piece.label,
        templateId: match?.id ?? null,
        templateName: match?.name ?? null,
      }
    })
    return {
      key: kit.key,
      label: kit.label,
      description: kit.description,
      pieces,
      missingPieces: pieces.filter((piece) => !piece.templateId).map((piece) => piece.label),
    }
  })
}
