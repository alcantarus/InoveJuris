/**
 * Modo de decisao de permissoes do Lote 3 (Fase 3D).
 *
 * - flags  : producao decide pelas flags `canAccess*` (default seguro);
 * - shadow : producao ainda decide por flags, mas calcula o CRUD e registra
 *            divergencias para a janela de observacao;
 * - crud   : producao decide pelo CRUD efetivo (`user_can_for`), fail-closed.
 *
 * Homologacao (`environment='test'`) continua sempre em CRUD, independente
 * deste modo. A variavel e lida apenas no servidor; o cliente recebe o modo
 * efetivo por `/api/organization/permissions`.
 */

export type PermissionsMode = 'flags' | 'shadow' | 'crud'

const MODES: PermissionsMode[] = ['flags', 'shadow', 'crud']

export function getPermissionsMode(): PermissionsMode {
  const raw = (process.env.PERMISSIONS_MODE || '').trim().toLowerCase()
  return (MODES as string[]).includes(raw) ? (raw as PermissionsMode) : 'flags'
}
