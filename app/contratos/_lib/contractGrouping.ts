// Agrupamento e ordenação puramente visuais da grid de Contratos.
// Funções puras: recebem a lista já filtrada e devolvem novos arrays,
// sem tocar em estado, queries ou regras de negócio.

export type StatusGroupKey = 'open' | 'settled' | 'proBono' | 'cancelled'
export type SortDirection = 'asc' | 'desc'

export interface ColumnSort {
  key: string | null
  direction: SortDirection
}

export interface ContractGroupRow {
  id: number
  status?: string | null
  isProBono?: boolean
  contractValue?: number
  amountReceived?: number
  amountReceivable?: number
  contractDate?: string | null
  launchDate?: string | null
}

export interface StatusGroupMeta {
  key: StatusGroupKey
  label: string
  sumLabel: string
  dotClass: string
  pillClass: string
  headerClass: string
  rowClass: string
  defaultDirection: SortDirection
}

export const STATUS_GROUP_ORDER: StatusGroupKey[] = ['open', 'settled', 'proBono', 'cancelled']

export const STATUS_GROUP_META: Record<StatusGroupKey, StatusGroupMeta> = {
  open: {
    key: 'open',
    label: 'Em aberto e prorrogados',
    sumLabel: 'a receber',
    dotClass: 'bg-blue-500',
    pillClass: 'border-blue-100 bg-blue-50 text-blue-700',
    headerClass: 'bg-blue-50/70',
    rowClass: 'bg-blue-50/20 hover:bg-blue-50/50',
    defaultDirection: 'asc',
  },
  settled: {
    key: 'settled',
    label: 'Quitados',
    sumLabel: 'recebido',
    dotClass: 'bg-emerald-500',
    pillClass: 'border-emerald-100 bg-emerald-50 text-emerald-700',
    headerClass: 'bg-emerald-50/70',
    rowClass: 'bg-emerald-50/20 hover:bg-emerald-50/50',
    defaultDirection: 'desc',
  },
  proBono: {
    key: 'proBono',
    label: 'Pro bono',
    sumLabel: 'valor',
    dotClass: 'bg-violet-500',
    pillClass: 'border-violet-100 bg-violet-50 text-violet-700',
    headerClass: 'bg-violet-50/70',
    rowClass: 'bg-violet-50/20 hover:bg-violet-50/50',
    defaultDirection: 'desc',
  },
  cancelled: {
    key: 'cancelled',
    label: 'Cancelados',
    sumLabel: 'valor',
    dotClass: 'bg-rose-400',
    pillClass: 'border-rose-100 bg-rose-50 text-rose-600',
    headerClass: 'bg-rose-50/70',
    rowClass: 'bg-rose-50/20 hover:bg-rose-50/50',
    defaultDirection: 'desc',
  },
}

/** Converte datas ISO, timestamps e dd/mm/aaaa em epoch comparável. */
export function toComparableTime(value?: string | null): number | null {
  const raw = String(value ?? '').trim()
  if (!raw) return null

  const iso = raw.slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const time = new Date(`${iso}T00:00:00`).getTime()
    return Number.isNaN(time) ? null : time
  }

  const br = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  if (br) {
    const time = new Date(`${br[3]}-${br[2]}-${br[1]}T00:00:00`).getTime()
    return Number.isNaN(time) ? null : time
  }

  const time = new Date(raw).getTime()
  return Number.isNaN(time) ? null : time
}

export function compareDateValues(
  a?: string | null,
  b?: string | null,
  direction: SortDirection = 'asc'
): number {
  const timeA = toComparableTime(a)
  const timeB = toComparableTime(b)
  if (timeA === null && timeB === null) return 0
  if (timeA === null) return 1
  if (timeB === null) return -1
  const diff = timeA - timeB
  return direction === 'asc' ? diff : -diff
}

function isSettled(contract: ContractGroupRow): boolean {
  if (String(contract.status ?? '').trim().toLowerCase() === 'quitado') return true
  const value = Number(contract.contractValue ?? 0)
  const received = Number(contract.amountReceived ?? 0)
  return value > 0 && received >= value
}

export function getContractStatusGroup(contract: ContractGroupRow): StatusGroupKey {
  const status = String(contract.status ?? '').trim().toLowerCase()
  if (status === 'cancelado' || status === 'cancelada') return 'cancelled'
  if (contract.isProBono) return 'proBono'
  // Prorrogado pertence ao grupo aberto mesmo que o valor já tenha sido pago.
  if (status === 'prorrogado' || status === 'prorrogada') return 'open'
  if (isSettled(contract)) return 'settled'
  return 'open'
}

export function getContractGroupDate(contract: ContractGroupRow): string {
  return contract.contractDate || contract.launchDate || ''
}

export function getContractGroupAmount(
  contract: ContractGroupRow,
  group: StatusGroupKey
): number {
  if (group === 'open') return Number(contract.amountReceivable ?? 0)
  if (group === 'settled') return Number(contract.amountReceived ?? 0)
  return Number(contract.contractValue ?? 0)
}

export interface ContractGroup<T extends ContractGroupRow = ContractGroupRow> {
  key: StatusGroupKey
  meta: StatusGroupMeta
  items: T[]
  count: number
  total: number
}

/**
 * Agrupa na ordem fixa Em aberto/Prorrogados → Quitados → Pro bono →
 * Cancelados. Dentro de cada grupo usa o comparador da coluna quando houver;
 * caso contrário ordena por data (asc no grupo aberto, desc nos demais).
 */
export function groupContracts<T extends ContractGroupRow>(
  contracts: T[],
  options: {
    sort?: ColumnSort | null
    compare?: ((a: T, b: T) => number) | null
  } = {}
): ContractGroup<T>[] {
  const buckets = new Map<StatusGroupKey, T[]>()
  for (const key of STATUS_GROUP_ORDER) buckets.set(key, [])
  for (const contract of contracts) {
    buckets.get(getContractStatusGroup(contract))!.push(contract)
  }

  const usesColumnSort = Boolean(options.sort?.key && options.compare)

  return STATUS_GROUP_ORDER.map((key) => {
    const meta = STATUS_GROUP_META[key]
    const items = [...(buckets.get(key) ?? [])]

    items.sort((a, b) => {
      const byColumn =
        usesColumnSort && options.compare ? options.compare(a, b) : 0
      if (byColumn !== 0) return byColumn

      const byDate = compareDateValues(
        getContractGroupDate(a),
        getContractGroupDate(b),
        meta.defaultDirection
      )
      if (byDate !== 0) return byDate

      return Number(a.id ?? 0) - Number(b.id ?? 0)
    })

    return {
      key,
      meta,
      items,
      count: items.length,
      total: items.reduce(
        (acc, item) => acc + getContractGroupAmount(item, key),
        0
      ),
    }
  })
}
