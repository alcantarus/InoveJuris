// A8 (auditoria 16/12/2026): teto de concessão de slugs sensíveis.
//
// Antes, `save_profile`/`set_access` aceitavam slugs arbitrários (só
// `clients.minor.read` era removido): quem tinha `members.manage` podia
// conceder `vault.*`, `backup.create` ou o próprio `members.manage` sem
// tê-los — a contenção morava só numa RPC sem definição no repositório.
// Regra na rota (defesa em profundidade, a RPC continua valendo):
// ninguém concede slug sensível que não tem; superadmin é a exceção.
// `clients.minor.read` nunca é concedido por aqui (decisão D4 pendente).

import { ehSlugCofre, MINOR_SLUG } from './acessos-logic'

/** Slugs cuja concessão exige que o ator já os tenha (ou seja superadmin). */
export function isSensitiveSlug(slug: string): boolean {
  if (slug === MINOR_SLUG) return true
  if (ehSlugCofre(slug) || slug.startsWith('vault.')) return true
  if (slug === 'members.manage') return true
  if (slug.startsWith('backup.')) return true
  // Conta Google do escritório: conectar/trocar/desconectar muda onde
  // Acervo, Documentos e Backup gravam; ver expõe conta e pastas.
  if (slug.startsWith('integrations.google.')) return true
  if (slug.startsWith('users.')) return true
  if (slug === 'settings.update' || slug === 'audit.delete') return true
  return false
}

export function sensitiveSlugsIn(slugs: Iterable<string>): string[] {
  return Array.from(new Set(slugs)).filter(isSensitiveSlug).sort()
}

/**
 * Slugs sensíveis pedidos que o ator NÃO pode conceder: os que ele não tem.
 * Lista vazia = concessão dentro do teto. Superadmin concede qualquer um,
 * exceto o cadastro de menor, que continua fora deste módulo (D4).
 */
export function sensitiveSlugsAboveCeiling(input: {
  requested: Iterable<string>
  actorSlugs: Iterable<string>
  isSuperadmin: boolean
}): string[] {
  const actor = new Set(input.actorSlugs)
  return sensitiveSlugsIn(input.requested).filter((slug) => {
    if (slug === MINOR_SLUG) return true
    if (input.isSuperadmin) return false
    return !actor.has(slug)
  })
}

export function sensitiveCeilingMessage(blocked: string[]): string {
  return (
    'Você não pode conceder acesso que você não tem: ' +
    blocked.join(', ') +
    '. Peça a quem já tem esse acesso (ou ao administrador) para conceder.'
  )
}
