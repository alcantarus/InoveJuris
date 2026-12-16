// Fase 2 Lote 4 — contrato e prazo tudo-ou-nada no banco. A tela manda o
// pacote inteiro (contrato + parcelas + doenças) e o banco grava ou não
// grava nada; comissão e totais são recalculados no banco, nunca no
// navegador. Repetir a mesma chave devolve o mesmo contrato.

export interface SalvarContratoInput {
  contractId?: number | string | null
  contract: Record<string, unknown>
  installments: Record<string, unknown>[]
  diseaseIds: (number | string)[]
  idempotencyKey: string
  environment: string
  organizationId: string
}

const positiveId = (value: unknown): number | null => {
  const id = Number(value)
  return Number.isFinite(id) && id > 0 ? id : null
}

// Na função vigente, jsonb_populate_record transforma campo ausente ou
// null em NULL explícito. Isso não pode acontecer com id/identity nem com
// coluna que tem DEFAULT/NOT NULL: o banco precisa gerar o id e aplicar
// os padrões. Campos opcionais null são omitidos (ausente também limpa o
// campo na edição, sem mandar NULL para uma coluna com padrão).
const withoutNullish = (row: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).filter(([, value]) => value != null))

export function buildSalvarContratoArgs(input: SalvarContratoInput) {
  const contractId = positiveId(input.contractId)

  const contract = withoutNullish(input.contract)
  // O id do contrato editado vai só em p_contract_id. Dentro do JSON ele
  // seria identidade forjada ou, quando null, anularia a sequence/identity
  // de um contrato novo. Escopo também não vem do payload.
  delete contract.id
  delete contract.environment
  delete contract.organization_id
  // created_at é do banco. Mandar o relógio do navegador mudava o hash da
  // idempotência a cada retry com a mesma chave: a primeira gravação
  // entrava, a repetição era recusada como "dados diferentes" em vez de
  // devolver o mesmo contrato. Sem created_at o pacote é determinístico.
  delete contract.created_at

  return {
    p_contract_id: contractId,
    // Padrões depois da limpeza: valor informado manda; null/ausente usa o
    // padrão, nunca NULL explícito. Compatível com a função atual e com a
    // allowlist do SQL de segurança.
    p_contract: {
      status: 'Aberto',
      isProBono: false,
      isFinanced: false,
      contractSigned: false,
      proxySigned: false,
      inssDeferred: false,
      gpsGenerated: false,
      gpsPaid: false,
      commissionPaid: false,
      has_gps_control: false,
      ...contract,
    },
    p_installments: (() => {
      const rows = input.installments.map((installment) => {
        const row = withoutNullish(installment)
        const existingId = contractId == null ? null : positiveId(row.id)
        // Parcela nova nunca leva id (nem null, nem inventado). Na edição,
        // só um id positivo de parcela existente é preservado.
        delete row.id
        delete row.environment
        delete row.organization_id
        delete row.contract_id
        delete row.created_at
        return {
          ...(existingId == null ? {} : { id: existingId }),
          amountPaid: 0,
          status: 'Aberto',
          interest: 0,
          fine: 0,
          is_excess: false,
          awaiting_benefit: false,
          kind: 'honorarios',
          type: 'income',
          ...row,
        } as Record<string, unknown>
      })
      // uq_installments_contract_number: número é único no contrato entre
      // TODOS os tipos. Parcela mantida (paga/GPS/excedente) reserva o
      // número dela; parcela nova que cairia no mesmo número (ex.: GPS
      // nº 1 de contrato pró-bono e honorário novo nº 1) é renumerada
      // para o próximo livre, nunca inserida colidindo (23505). O banco
      // repete esta resolução contra as linhas que não vêm no pacote.
      const used = new Set<number>()
      let next = 1
      for (const row of rows) {
        const n = positiveId(row.installmentNumber)
        if (row.id != null && n != null) {
          used.add(n)
          next = Math.max(next, n + 1)
        }
      }
      for (const row of rows) {
        if (row.id != null) continue
        let n = positiveId(row.installmentNumber)
        if (n == null || used.has(n)) {
          while (used.has(next)) next += 1
          n = next
        }
        row.installmentNumber = n
        used.add(n)
        next = Math.max(next, n + 1)
      }
      return rows
    })(),
    p_disease_ids: input.diseaseIds.map(Number)
      .filter((n) => Number.isFinite(n) && n > 0),
    p_idempotency_key: input.idempotencyKey,
    p_environment: input.environment,
    p_organization_id: input.organizationId,
  }
}

export function parseSalvarContratoResult(
  data: any
): { ok: true; contractId: number; replayed: boolean } | { ok: false; error: string } {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Resposta inesperada do banco ao salvar o contrato. Nada foi confirmado.' }
  }
  if (data.success === false) {
    return { ok: false, error: String(data.error || 'Salvamento recusado pelo banco.') }
  }
  if (data.contract_id == null) {
    return { ok: false, error: 'O banco não devolveu o contrato salvo. Confira antes de tentar de novo.' }
  }
  return { ok: true, contractId: Number(data.contract_id), replayed: Boolean(data.replayed) }
}

export const CONTRATO_V2_MISSING_MESSAGE =
  'Contrato transacional ainda não aplicado no banco (Fase 2 Lote 4). Rode o SQL do lote e tente de novo — nada foi gravado.'

export const PRAZO_PUBLICACAO_V2_MISSING_MESSAGE =
  'Prazo de publicação transacional ainda não aplicado no banco (Fase 2 Lote 4). Rode o SQL do lote e tente de novo — nenhum prazo foi criado.'

/** Erro do banco ao salvar contrato, em linguagem de usuário. */
export function formatSalvarContratoError(error: any): string {
  const code = String(error?.code || '')
  const message = String(error?.message || error || '')
  if (code === '23505' || message.includes('uq_installments_contract_number')) {
    return 'Uma parcela deste contrato já existe com esse número. Nada foi gravado nesta tentativa — reabra o contrato, confira as parcelas e salve de novo.'
  }
  if (code === '23502') {
    return 'O banco recusou o salvamento por campo obrigatório vazio. Nada foi gravado — confira o contrato e tente de novo.'
  }
  return message || 'Erro ao salvar o contrato. Nada foi confirmado.'
}
