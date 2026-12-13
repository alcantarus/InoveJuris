// A máscara é descartada apenas para comparação. Protocolos livres mantêm sua identidade.
export function identifierKey(value?: string | null) {
  return (value ?? '').toUpperCase().replace(/[.\/\s-]/g, '')
}

export function containsIdentifier(value: string | null | undefined, term: string) {
  const key = identifierKey(term)
  return key.length > 0 && identifierKey(value).includes(key)
}

function processKey(value?: string | null) {
  const raw = value?.trim() ?? ''
  const digits = raw.replace(/[.\s/-]/g, '')
  return /^\d{20}$/.test(digits) ? 'cnj:' + digits : raw ? 'raw:' + raw : ''
}

type ContractRef = { processNumber?: string | null, client_id?: string | number | null }
type ProcessRef = { number?: string | null, client_id?: string | number | null }

// Não escolher o primeiro ou o último contrato quando a associação é ambígua.
export function contractLookup<T extends ContractRef>(contracts: readonly T[]) {
  const index = new Map<string, T | null>()
  for (const c of contracts) {
    const key = processKey(c.processNumber)
    if (key) index.set(key, index.has(key) ? null : c)
  }
  return (p?: ProcessRef | null) => {
    const match = index.get(processKey(p?.number))
    if (p?.client_id != null && p.client_id !== match?.client_id) return null
    return match ?? null
  }
}
