import { isOrganizationAdmin } from './org-admins'

/**
 * Regras de autorizacao da gestao multiarea.
 *
 * Superadmin autorizado = `is_superadmin === true` E id estavel na lista
 * aprovada (Administrador e Anderson). A lista vem de `org-admins.ts` para
 * nao duplicar a constante. Nomes/e-mails NUNCA sao comparados.
 *
 * A autorizacao final e do banco (RPCs da migration 004); estas funcoes
 * servem para a API e para a UX (mostrar/ocultar controles).
 */
export type UsuarioMultiarea = { id?: unknown; is_superadmin?: unknown } | null | undefined

export function isAuthorizedSuperadmin(user: UsuarioMultiarea): boolean {
  return isOrganizationAdmin(user)
}

export const CATALOGO_CODIGO_RE = /^[a-z][a-z0-9_]{2,62}$/
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const MODOS_ACESSO = ['all_enabled', 'selected'] as const
export type ModoAcesso = (typeof MODOS_ACESSO)[number]

export function normalizarCodigo(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim().toLowerCase() : ''
}

export function normalizarTexto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : ''
}

export type ErroRpc = { code?: string | null; message?: string | null } | null | undefined

/**
 * Traduz o erro do banco para a resposta HTTP. Mensagens de validacao proprias
 * (22023/P0002) sao seguras; erros de constraint usam texto generico para nao
 * expor nomes de indices/constraints.
 */
export function mapearErroRpc(erro: ErroRpc): { status: number; message: string } {
  const code = String(erro?.code || '')
  switch (code) {
    case '28000':
      return { status: 401, message: 'Sessão inválida.' }
    case '42501':
      return { status: 403, message: 'Acesso negado.' }
    case '22023':
      return { status: 400, message: typeof erro?.message === 'string' && erro.message ? erro.message : 'Dados inválidos.' }
    case 'P0002':
      return { status: 404, message: 'Registro não encontrado.' }
    case '23505':
      return { status: 409, message: 'Já existe um item com este código ou nome.' }
    case '23503':
    case '23514':
      return { status: 400, message: 'Dados inválidos para a operação.' }
    default:
      return { status: 500, message: 'Falha ao processar a solicitação.' }
  }
}

export function validarIdsAreas(valor: unknown): number[] | null {
  if (!Array.isArray(valor)) return null
  if (valor.length > 100) return null
  const ids = new Set<number>()
  for (const item of valor) {
    const n = Number(item)
    if (!Number.isInteger(n) || n <= 0) return null
    ids.add(n)
  }
  return Array.from(ids)
}
