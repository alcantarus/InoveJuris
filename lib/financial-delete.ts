// Item 0.2 da Fase 2: excluir registro financeiro só vale com o banco
// confirmando 1 linha excluída. Erro ou 0 linhas = nada foi excluído e a
// tela mantém a linha, com mensagem legível (nunca sucesso fingido).

export interface DeleteResult {
  data: Array<{ id: number | string }> | null
  error: { message?: string } | null
}

export type DeleteCheck = { ok: true } | { ok: false; error: string }

export function checkFinancialDelete(result: DeleteResult, label: string): DeleteCheck {
  if (result.error) {
    return {
      ok: false,
      error: `Não foi possível excluir ${label}: ${result.error.message || 'o banco recusou a exclusão'}. Nada foi alterado.`,
    }
  }
  if (!result.data || result.data.length !== 1) {
    return {
      ok: false,
      error: `Não foi possível excluir ${label}: o registro não foi encontrado neste ambiente e organização. Nada foi alterado.`,
    }
  }
  return { ok: true }
}
