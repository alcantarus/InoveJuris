/**
 * Cofre por área — lógica pura (sem banco, sem React).
 *
 * Desenho aprovado por Al: a ficha do parceiro ganha "Dados por Área".
 * Cada área jurídica (Previdenciário, Criminal, ...) é uma seção que só
 * existe para quem tem acesso àquela área (grants multiarea existentes).
 * Dentro da seção, campos têm nível de cuidado:
 *  - normal:   aparece para quem vê a área; pode virar variável de documento.
 *  - sensivel: mascarado na tela; revelar exige confirmação e fica auditado.
 *  - cofre:    cifrado em repouso, revelar exige o cadeado do cofre da área
 *              (slug vault.<area>.read) + confirmação + auditoria; NUNCA vai
 *              para listagem, busca, exportação ou documento gerado.
 *
 * Ninguém ganha o cofre silenciosamente: os slugs vault.* não entram em
 * perfil pronto nem decorrem de clients.*; a concessão é pessoa a pessoa
 * no módulo Usuários & Organizações (cadeados). Superadmin continua
 * passando por serverCan, como nos demais cadeados do sistema.
 */

export type NivelCuidado = 'normal' | 'sensivel' | 'cofre'

export const NIVEIS_CUIDADO: Array<{ id: NivelCuidado; rotulo: string; descricao: string }> = [
  { id: 'normal', rotulo: 'Normal', descricao: 'Aparece para quem vê a área e pode virar variável de documento.' },
  { id: 'sensivel', rotulo: 'Sensível', descricao: 'Fica mascarado; revelar pede confirmação e fica registrado.' },
  { id: 'cofre', rotulo: 'Cofre', descricao: 'Guardado cifrado; só revela quem tem o cadeado do cofre da área. Nunca vai para documento, lista ou exportação.' },
]

export function isNivelCuidado(v: unknown): v is NivelCuidado {
  return v === 'normal' || v === 'sensivel' || v === 'cofre'
}

/** Ordem de proteção: maior = mais protegido. */
export const PROTECAO: Record<NivelCuidado, number> = { normal: 0, sensivel: 1, cofre: 2 }

/** Código estável da área: código do catálogo, ou nome sem acento/espaço. */
export function codigoDaArea(nome: string, codigoCatalogo?: string | null): string {
  const doCatalogo = String(codigoCatalogo || '').trim().toLowerCase()
  if (/^[a-z][a-z0-9_]{1,62}$/.test(doCatalogo)) return doCatalogo
  const slug = String(nome || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return slug || 'geral'
}

export function ehPrevidenciario(codigo: string, nome?: string | null): boolean {
  return /previdenci/.test(codigo) || /previdenci/i.test(String(nome || ''))
}

/** Slugs do cadeado do cofre de uma área. */
export const slugCofreVer = (codigo: string) => `vault.${codigo}.read`
export const slugCofreMexer = (codigo: string) => `vault.${codigo}.update`
export const ehSlugCofre = (slug: string) => /^vault\.[a-z][a-z0-9_]*\.(read|update)$/.test(slug)

/** Chave interna do campo a partir do rótulo ("Número do BO" -> numero_do_bo). */
export function chaveDoCampo(rotulo: string): string {
  const slug = String(rotulo || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    .slice(0, 60)
  return /^[a-z]/.test(slug) ? slug : `campo_${slug || 'novo'}`
}

/** Variável de documento de um campo normal: area.criminal.numero_do_bo */
export const variavelDoCampo = (codigoArea: string, chave: string) => `area.${codigoArea}.${chave}`
export const ehVariavelDeArea = (key: string) => /^area\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(key)

/** Chaves que nunca podem entrar num documento gerado. */
export function chaveProibidaEmDocumento(key: string): boolean {
  return /insspassword|cofre|vault|senha/i.test(key)
}

/** Só campo normal pode virar variável de documento. Cofre/sensível: nunca. */
export function podeVirarVariavel(nivel: NivelCuidado): boolean {
  return nivel === 'normal'
}

export type CampoDef = {
  nivel: NivelCuidado
  isDocumentVariable: boolean
  /** já existe valor guardado para alguém neste campo */
  temValorGuardado?: boolean
}

/**
 * Avisos ao mudar o nível de cuidado de um campo existente.
 * Rebaixar proteção ou mexer em campo que já é variável exige a palavra
 * de quem está editando — a tela mostra e pede confirmação explícita.
 */
export function avisosMudancaNivel(atual: CampoDef, novoNivel: NivelCuidado): string[] {
  const avisos: string[] = []
  if (novoNivel === atual.nivel) return avisos
  if (PROTECAO[novoNivel] < PROTECAO[atual.nivel]) {
    avisos.push(
      `Você está diminuindo a proteção deste campo (${atual.nivel} → ${novoNivel}). ` +
      'Quem vê a área passará a enxergar mais do que hoje.'
    )
  }
  if (atual.isDocumentVariable && novoNivel !== 'normal') {
    avisos.push(
      'Este campo hoje é variável de documento. Ao sair do nível Normal, ele deixa de ' +
      'preencher documentos — modelos que usam a variável passarão a sair com pendência.'
    )
  }
  if (atual.nivel === 'cofre' && novoNivel !== 'cofre' && atual.temValorGuardado) {
    avisos.push(
      'Este campo guarda segredo no cofre. Rebaixar NÃO decifra nem apaga o que já está ' +
      'guardado: os valores atuais continuam cifrados e só saem pelo revelar auditado. ' +
      'Valores novos passarão a ser guardados no nível escolhido.'
    )
  }
  if (novoNivel === 'cofre' && atual.temValorGuardado) {
    avisos.push(
      'Valores já guardados em texto serão cifrados na próxima vez que forem editados; ' +
      'até lá, trate o campo como sensível.'
    )
  }
  return avisos
}

/** Máscara fixa: não revela tamanho real do segredo. */
export const MASCARA = '••••••••'
export function mascarar(valor: string | null | undefined): string {
  return valor ? MASCARA : '—'
}

export type AreaVisivel = { id: number; nome: string; codigo: string }

/**
 * Seções de "Dados por Área" que existem para a pessoa: só áreas
 * habilitadas na organização/ambiente E concedidas a ela (modo
 * all_enabled = todas as habilitadas; selected = só os grants).
 * Sem permissão na área, a seção não existe — nem o nome aparece.
 */
/** Administrador/superadmin enxerga todas as áreas habilitadas, sem depender
 * de backfill de grants. Revelar segredo continua exigindo o cadeado
 * vault.<area>.read — ver a seção não abre o cofre. */
export function modoAcessoEfetivo(entrada: {
  isSuperadmin?: boolean; isAdmin?: boolean; accessMode?: string | null
}): 'all_enabled' | 'selected' {
  if (entrada.isSuperadmin || entrada.isAdmin) return 'all_enabled'
  return entrada.accessMode === 'all_enabled' ? 'all_enabled' : 'selected'
}

export function secoesVisiveis(
  areasHabilitadas: AreaVisivel[],
  modo: 'all_enabled' | 'selected',
  idsConcedidos: Iterable<number>
): AreaVisivel[] {
  if (modo === 'all_enabled') return [...areasHabilitadas]
  const concedidos = new Set(idsConcedidos)
  return areasHabilitadas.filter((a) => concedidos.has(a.id))
}

/** Segredo nunca aparece em listagem/busca/exportação: só metadados. */
export function metadadosSegredo(row: {
  temValor: boolean
  consentAt?: string | null
  consentByName?: string | null
  updatedAt?: string | null
  updatedByName?: string | null
}) {
  return {
    temValor: row.temValor,
    mascara: row.temValor ? MASCARA : null,
    consentAt: row.consentAt ?? null,
    consentByName: row.consentByName ?? null,
    updatedAt: row.updatedAt ?? null,
    updatedByName: row.updatedByName ?? null,
  }
}

export const INSS_SYSTEM_KEY = 'inss_password'
export const INSS_ROTULO = 'Senha do Meu INSS'
