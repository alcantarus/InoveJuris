// A1 (auditoria 16/12/2026): validade do login (`set_expiration`) é campo
// global em `users`, então a trava tem de ser sobre o vínculo do ATOR com a
// organização alvo — não basta o alvo ser membro dela. Regra pura, testável:
//
// - alvo superadmin: só ator superadmin mexe;
// - ator não-superadmin: precisa de vínculo ativo na organização alvo E de
//   `members.manage` NAQUELA organização (não na organização ativa da sessão);
// - alvo precisa de vínculo ativo na organização alvo (escopo explícito,
//   inclusive para ator superadmin: validade se altera no contexto de um
//   escritório onde a pessoa realmente está).
export interface SetExpirationFacts {
  actorIsSuperadmin: boolean
  actorIsActiveMember: boolean
  actorCanManageMembersInTargetOrg: boolean
  targetIsActiveMember: boolean
  targetIsSuperadmin: boolean
}

export type SetExpirationDecision =
  | { ok: true }
  | { ok: false; status: 403; error: string }

export function decideSetExpiration(facts: SetExpirationFacts): SetExpirationDecision {
  if (facts.targetIsSuperadmin && !facts.actorIsSuperadmin) {
    return { ok: false, status: 403, error: 'Não é possível alterar a validade desta pessoa por aqui.' }
  }
  if (!facts.targetIsActiveMember) {
    return { ok: false, status: 403, error: 'Essa pessoa não é membro desta organização.' }
  }
  if (!facts.actorIsSuperadmin) {
    if (!facts.actorIsActiveMember) {
      return { ok: false, status: 403, error: 'Você não é membro desta organização.' }
    }
    if (!facts.actorCanManageMembersInTargetOrg) {
      return { ok: false, status: 403, error: 'Acesso negado.' }
    }
  }
  return { ok: true }
}
