// B1 (auditoria 16/12/2026): retorno pós-login só para caminho interno.
// `next=/\dominio` era normalizado pelo navegador para URL externa
// (barra invertida vira barra), então qualquer `\` reprova — inclusive
// codificada (%5c) — assim como `//dominio`, esquema e controles.
export function safeNextPath(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string') return fallback
  const next = value.trim()
  if (!next.startsWith('/')) return fallback
  if (next.startsWith('//') || next.startsWith('/\\')) return fallback
  if (next.includes('\\')) return fallback
  if (/%5c/i.test(next)) return fallback
  // Segundo caractere codificado como barra também pode virar `//` depois
  // de uma decodificação no caminho (ex.: /%2fdominio).
  if (/^%2f/i.test(next.slice(1))) return fallback
  if (/[\u0000-\u001f\u007f]/.test(next)) return fallback
  return next
}
