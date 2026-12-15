/**
 * Navegacao de secoes de Configuracoes.
 *
 * A lista exibida (mobile e desktop) e a lista filtrada pela busca, mas a secao
 * ativa nunca pode "desaparecer" quando o filtro muda: se ela nao estiver no
 * resultado, entra no topo. Nao cria criterio de autorizacao - recebe apenas as
 * secoes ja permitidas para o usuario.
 */
export type SecaoNav = { id: string; name: string }

export function montarNavTabs<T extends SecaoNav>(
  disponiveis: readonly T[],
  filtradas: readonly T[],
  ativa: string
): T[] {
  const meta = disponiveis.find((tab) => tab.id === ativa)
  if (meta && !filtradas.some((tab) => tab.id === ativa)) {
    return [meta, ...filtradas]
  }
  return [...filtradas]
}
