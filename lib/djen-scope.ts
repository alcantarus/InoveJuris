// M7 (auditoria 16/12/2026): publicação DJEN existente em outra
// organização (mesmo environment) NUNCA é reatribuída pela sincronização.
// A chave única atual é (source, external_id, environment) — sem
// organization_id — então o upsert antigo movia a publicação de escritório.
// Classificação pura usada pela rota: inserir (não existe), atualizar
// (existe NESTA organização, update escopado por id+org+environment) ou
// pular (existe em outra organização ou sem organização).
export interface ExistingPublication {
  id: number
  external_id: string
  organization_id: string | null
}

export type DjenPublicationAction =
  | { kind: 'insert'; externalId: string }
  | { kind: 'update'; externalId: string; id: number }
  | { kind: 'skip_other_organization'; externalId: string }

export function classifyDjenPublications(
  externalIds: string[],
  existing: ExistingPublication[],
  organizationId: string,
): DjenPublicationAction[] {
  const byExternalId = new Map<string, ExistingPublication>()
  for (const row of existing) {
    if (!byExternalId.has(String(row.external_id))) {
      byExternalId.set(String(row.external_id), row)
    }
  }
  return externalIds.map((externalId) => {
    const found = byExternalId.get(String(externalId))
    if (!found) return { kind: 'insert', externalId }
    if (found.organization_id === organizationId) {
      return { kind: 'update', externalId, id: Number(found.id) }
    }
    return { kind: 'skip_other_organization', externalId }
  })
}
