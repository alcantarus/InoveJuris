const SENSITIVE_KEY_RE = /(password|senha|secret|token|refresh|access_token|api_key|service_role|authorization|cookie|session_id|smtp_password|insspassword)/i
const PII_KEY_RE = /^(cpf|cnpj|document|rg|pis|pasep|nit|phone|telefone|whatsapp|email)$/i

function maskString(value: string): string {
  if (value.length <= 4) return '***'
  return `${'*'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}`
}

export function redactForLog(value: unknown, depth = 0): unknown {
  if (value == null) return value
  if (depth > 6) return '[TRUNCATED]'
  if (typeof value === 'string') return value.length > 500 ? `${value.slice(0, 500)}…[TRUNCATED]` : value
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactForLog(v, depth + 1))
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) out[k] = '[REDACTED]'
      else if (PII_KEY_RE.test(k)) out[k] = typeof v === 'string' ? maskString(v) : '[REDACTED]'
      else out[k] = redactForLog(v, depth + 1)
    }
    return out
  }
  return String(value)
}
