// M1 (auditoria 16/12/2026): log de erro sanitizado. Objeto de erro inteiro
// pode carregar token, payload e dado pessoal para o log da plataforma —
// e até a mensagem pode conter valor de chave duplicada (documento/CPF).
// Para log, só código do erro (Postgres/PostgREST) ou nome da exceção.
export function safeErrorLabel(error: unknown): string {
  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(code)) return code
    if (error instanceof Error && error.name) return error.name
  }
  return 'erro'
}
