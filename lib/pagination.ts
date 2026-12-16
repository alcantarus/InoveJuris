// Fase 2 Lote 5 — contrato único de lista paginada: página + total real
// com os mesmos filtros no servidor. Total nunca soma só a página.
export const PAGE_SIZE = 50
export function pageRange(page: number, pageSize = PAGE_SIZE) {
  const safePage = Math.max(1, Math.floor(page) || 1)
  const from = (safePage - 1) * pageSize
  return { from, to: from + pageSize - 1, page: safePage }
}
export function totalPages(total: number, pageSize = PAGE_SIZE) {
  return Math.max(1, Math.ceil(Math.max(0, total) / pageSize))
}
export function clampPage(page: number, total: number, pageSize = PAGE_SIZE) {
  return Math.min(Math.max(1, Math.floor(page) || 1), totalPages(total, pageSize))
}
