/**
 * Família única de botões SYNAPSE.
 *
 * Referência: módulos Prazos e Indicadores (aprovado em 06/12/2026).
 * Todo botão do sistema deve usar uma destas variantes - nunca uma string
 * Tailwind solta. Ações que exigem permissão continuam envolvidas por
 * `<BtnAcao slug="modulo.acao">` (o wrapper não aplica estilo próprio).
 *
 * Responsividade embutida:
 * - rodapés de modal: `flex-1` no mobile (largura total) e `sm:flex-none`
 *   + `sm:min-w-[...]` no desktop;
 * - barras de ação: usar contêiner com `flex flex-wrap`.
 */

/** Ação principal (Novo, Salvar, Enviar, Aceitar) em cabeçalhos. */
export const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40'

/** Ação principal em rodapé de modal (largura total no mobile). */
export const BTN_PRIMARY_FOOTER =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

/** Ação neutra (Cancelar, Fechar, Voltar) em rodapé de modal. */
export const BTN_SECONDARY =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

/** Ação neutra compacta (Cancelar/Fechar dentro de formulários). */
export const BTN_SECONDARY_SM =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40'

/** Ação alternativa com contorno (Imprimir, Exportar, Filtrar, Atualizar). */
export const BTN_OUTLINE =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:bg-[#f6faff] hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40'

/** Botão-ícone neutro (editar, sincronizar, ver, copiar). */
export const BTN_ICON =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-[#edf5ff] hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-40'

/** Botão-ícone de exclusão/revogação. */
export const BTN_ICON_DANGER =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-rose-500 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40'

/** Confirmação destrutiva explícita (Excluir, Estornar, Zerar). */
export const BTN_DANGER =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(225,29,72,.55)] transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

/** Filtro/aba em formato de chip - inativo. */
export const BTN_CHIP =
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#e3e8f2] bg-white px-3 py-1.5 text-xs font-bold text-slate-500 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700'

/** Filtro/aba em formato de chip - ativo. */
export const BTN_CHIP_ACTIVE =
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 shadow-sm'

/** Contador dentro do chip. */
export const BTN_CHIP_COUNT =
  'rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500'

/** Contador dentro do chip ativo. */
export const BTN_CHIP_COUNT_ACTIVE =
  'rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700'

export const BTN_VARIANTS = {
  primary: BTN_PRIMARY,
  primary_footer: BTN_PRIMARY_FOOTER,
  secondary: BTN_SECONDARY,
  secondary_sm: BTN_SECONDARY_SM,
  outline: BTN_OUTLINE,
  icon: BTN_ICON,
  icon_danger: BTN_ICON_DANGER,
  danger: BTN_DANGER,
  chip: BTN_CHIP,
  chip_active: BTN_CHIP_ACTIVE,
} as const

export type BtnVariant = keyof typeof BTN_VARIANTS
