/**
 * Traduz as chaves CRUD de um usuário em um resumo em português e em níveis por
 * módulo. Não decide acesso: é só leitura explicativa do que o perfil + exceções
 * já produziram (a autoridade continua sendo o banco).
 */
export type ModuloResumo = { prefixo: string; rotulo: string }
export type NivelAcesso = 'none' | 'read' | 'operate' | 'manage'
export type NivelModulo = ModuloResumo & { nivel: NivelAcesso }

export const ROTULO_NIVEL: Record<NivelAcesso, string> = {
  none: 'Sem acesso',
  read: 'Só consulta',
  operate: 'Ver e editar',
  manage: 'Gerenciar',
}

/** Nível derivado das chaves de um prefixo: manage > operate > read > none. */
export function nivelDoModulo(keys: Iterable<string>, prefixo: string): NivelAcesso {
  const doModulo = new Set<string>()
  for (const k of keys) {
    if (typeof k === 'string' && k.startsWith(prefixo + '.')) doModulo.add(k.slice(prefixo.length + 1))
  }
  if (doModulo.has('create') && doModulo.has('update') && doModulo.has('delete')) return 'manage'
  if (doModulo.has('create') || doModulo.has('update') || doModulo.has('delete')) return 'operate'
  if (doModulo.has('read')) return 'read'
  return 'none'
}

function juntar(itens: string[]): string {
  if (itens.length === 0) return ''
  if (itens.length === 1) return itens[0]
  return itens.slice(0, -1).join(', ') + ' e ' + itens[itens.length - 1]
}

/** Resumo legível + níveis dos módulos com algum acesso (ordem recebida). */
export function resumirAcesso(keys: string[], modulos: ModuloResumo[]): { frase: string; niveis: NivelModulo[] } {
  const niveis: NivelModulo[] = modulos.map((m) => ({ ...m, nivel: nivelDoModulo(keys, m.prefixo) }))
  const comAcesso = niveis.filter((m) => m.nivel !== 'none')
  if (comAcesso.length === 0) return { frase: 'Não tem acesso a nenhum módulo.', niveis }

  const porNivel: Record<Exclude<NivelAcesso, 'none'>, string[]> = { manage: [], operate: [], read: [] }
  for (const m of comAcesso) porNivel[m.nivel as Exclude<NivelAcesso, 'none'>].push(m.rotulo)
  const partes: string[] = []
  if (porNivel.manage.length) partes.push('gerencia ' + juntar(porNivel.manage))
  if (porNivel.operate.length) partes.push('vê e edita ' + juntar(porNivel.operate))
  if (porNivel.read.length) partes.push('só consulta ' + juntar(porNivel.read))
  return { frase: 'Pode ' + juntar(partes) + '.', niveis }
}
