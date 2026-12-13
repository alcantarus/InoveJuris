/**
 * Contas autorizadas a criar/editar organizações via `app_unified_save_company`.
 *
 * Regra definida pelo responsável em 13/12/2026: somente as contas superadmin
 * "Administrador" e "Anderson Alcântara Silva". A decisão é por ID estável
 * (`users.id`); os nomes abaixo são apenas documentação e não são comparados
 * em tempo de execução.
 *
 * A mesma lista está fixada no corpo da função PostgreSQL
 * `public.app_unified_save_company` (array[1,2]). Ao mudar aqui, mude lá.
 */
export const ORGANIZATION_ADMIN_USER_IDS = [1, 2] as const

const ORGANIZATION_ADMIN_IDS = new Set<number>(ORGANIZATION_ADMIN_USER_IDS)

/** Superadmin E presente na lista explícita de contas. */
export function isOrganizationAdmin(
  user: { id?: unknown; is_superadmin?: unknown } | null | undefined
): boolean {
  if (!user || user.is_superadmin !== true) return false
  const id = Number(user.id)
  return Number.isFinite(id) && ORGANIZATION_ADMIN_IDS.has(id)
}
