// Monta o contexto de dados do template (chave plana -> texto formatado).
//
// Chave plana segue a convencao dos modelos atuais: [[clients.name]] vira a
// chave literal "clients.name". Assim nao dependemos de parser de expressao
// (sem eval) e mantemos compatibilidade com o que ja existe no banco.
//
// As linhas recebidas devem vir do banco (ou de joins ja resolvidos):
//  - product precisa de lawArea (join com law_areas.name);
//  - lawyer precisa de email (join com users.email).

import { DOCUMENT_CATALOG } from './catalog'
import { formatDateBR, formatDateLong, formatValue } from './format'

export type DocumentRow = Record<string, unknown>

export interface DocumentContextInput {
  client?: DocumentRow | null
  client2?: DocumentRow | null
  process?: DocumentRow | null
  contract?: DocumentRow | null
  product?: DocumentRow | null
  lawyer?: DocumentRow | null
  referenceDate?: Date
}

export function buildDocumentContext(input: DocumentContextInput): Record<string, string> {
  const referenceDate = input.referenceDate ?? new Date()

  const rows: Record<string, DocumentRow | null | undefined> = {
    clients: input.client,
    client2: input.client2,
    process: input.process,
    contract: input.contract,
    product: input.product,
    lawyer: input.lawyer,
  }

  const context: Record<string, string> = {}

  for (const variable of DOCUMENT_CATALOG) {
    if (variable.category === 'Datas') {
      context[variable.sourceKey] =
        variable.sourceKey === 'currentDateExt'
          ? formatDateLong(referenceDate)
          : formatDateBR(referenceDate)
      continue
    }

    const field = variable.sourceKey.split('.')[1]
    const row = rows[variable.sourceKey.split('.')[0]]
    const column = variable.sourceField ?? field

    context[variable.sourceKey] = row ? formatValue(row[column], variable.type) : ''
  }

  return context
}
