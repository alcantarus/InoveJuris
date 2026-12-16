// Status de contrato para Documentos — puro, usado pela tela (seletor
// desabilitado) e pelo servidor (pendência bloqueante), sem duplicar regra.

/** Status de contrato cancelado, sem depender de caixa/acento da base. */
export function isCancelledContractStatus(status: unknown): boolean {
  return (
    String(status ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase() === 'cancelado'
  )
}
