/**
 * Família única de botões SYNAPSE.
 *
 * Referência oficial: módulo Indicadores (app/indicadores/page.tsx), revisada
 * em 06/12/2026 depois do primeiro passe. A gramática é:
 *
 * - CTA principal: gradiente azul→ciano, `rounded-xl`;
 * - ação de linha/card: base neutra `slate-50` + `rounded-lg`, com tint de
 *   hover semântico (azul/rosa/verde/âmbar) - nunca preenchimento sólido;
 * - acesso/atalho: pílula azul-50 com borda azul;
 * - rodapé de modal: `slate-100` (Cancelar) + gradiente (Salvar);
 * - perigo sólido: SÓ em confirmação destrutiva explícita.
 *
 * Regras de responsividade:
 * - Variantes de rodapé (`*_FOOTER`, `BTN_SECONDARY`, `BTN_DANGER`) são
 *   full-width só no mobile (`flex-1` + `sm:flex-none`);
 * - Ações de linha/card usam `BTN_ICON*`/`BTN_TILE*`, compactas nas duas telas;
 * - Barras de ação: contêiner `flex flex-wrap`.
 */

/** CTA principal (Novo, Salvar em cabeçalho, Enviar, Aceitar). */
export const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40'

/** CTA principal no rodapé de modal (largura total no mobile). */
export const BTN_PRIMARY_FOOTER =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

/** Ação neutra no rodapé de modal (Cancelar, Fechar, Voltar). */
export const BTN_SECONDARY =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

/** Ação neutra compacta (fora de rodapé). */
export const BTN_SECONDARY_SM =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40'

/** Ação alternativa neutra (Imprimir, Exportar, Filtrar, Atualizar). */
export const BTN_OUTLINE =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:bg-[#f6faff] hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40'

/** Ação secundária com contorno azul (padrão do Indicadores para links/gerar). */
export const BTN_OUTLINE_BLUE =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-4 py-2 font-medium text-blue-700 transition-colors hover:bg-[#f6faff] disabled:cursor-not-allowed disabled:opacity-40'

/** Acesso/atalho em pílula azul (ex.: "Acessos" no Indicadores). */
export const BTN_PILL =
  'inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-100 min-h-[40px] md:min-h-0 md:px-2.5 md:py-1.5'

/** Ícone de linha - ação neutra (editar, ver, abrir). */
export const BTN_ICON =
  'rounded-lg bg-slate-50 p-2 text-slate-400 transition-colors hover:bg-[#f6faff] hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 md:bg-transparent'

/** Ícone de linha - exclusão/revogação. */
export const BTN_ICON_DANGER =
  'rounded-lg bg-slate-50 p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 md:bg-transparent'

/** Ícone de linha - ação positiva (receber, comissões). */
export const BTN_ICON_SUCCESS =
  'rounded-lg bg-slate-50 p-2 text-slate-400 transition-colors hover:bg-emerald-50 hover:text-emerald-600 disabled:cursor-not-allowed disabled:opacity-40 md:bg-transparent'

/** Ícone de linha - ação de atenção (aniversário, presente). */
export const BTN_ICON_WARN =
  'rounded-lg bg-slate-50 p-2 text-slate-400 transition-colors hover:bg-amber-50 hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-40 md:bg-transparent'

/** Confirmação destrutiva explícita (somente rodapé de modal de confirmação). */
export const BTN_DANGER =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(225,29,72,.55)] transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

/** Ação destrutiva secundária em linha/painel (compacta, sem barra cheia). */
export const BTN_DANGER_SOFT =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40'

/** Base de ação em card mobile (min 40px de alvo de toque). */
export const BTN_TILE =
  'flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-slate-50 px-2 py-2 text-xs font-medium text-slate-600 transition-colors disabled:cursor-not-allowed disabled:opacity-40'

/** Ação de card mobile - neutra/editar. */
export const BTN_TILE_INFO = BTN_TILE + ' hover:bg-[#f6faff] hover:text-blue-700'

/** Ação de card mobile - excluir/revogar. */
export const BTN_TILE_DANGER = BTN_TILE + ' hover:bg-rose-50 hover:text-rose-600'

/** Ação de card mobile - positiva. */
export const BTN_TILE_SUCCESS = BTN_TILE + ' hover:bg-emerald-50 hover:text-emerald-600'

/** Ação de card mobile - atenção. */
export const BTN_TILE_WARN = BTN_TILE + ' hover:bg-amber-50 hover:text-amber-600'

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
  outline_blue: BTN_OUTLINE_BLUE,
  pill: BTN_PILL,
  icon: BTN_ICON,
  icon_danger: BTN_ICON_DANGER,
  icon_success: BTN_ICON_SUCCESS,
  icon_warn: BTN_ICON_WARN,
  danger: BTN_DANGER,
  danger_soft: BTN_DANGER_SOFT,
  tile: BTN_TILE,
  tile_info: BTN_TILE_INFO,
  tile_danger: BTN_TILE_DANGER,
  tile_success: BTN_TILE_SUCCESS,
  tile_warn: BTN_TILE_WARN,
  chip: BTN_CHIP,
  chip_active: BTN_CHIP_ACTIVE,
} as const

export type BtnVariant = keyof typeof BTN_VARIANTS
