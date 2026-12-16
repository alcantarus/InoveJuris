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

export function buildSalvarContratoArgs(input: SalvarContratoInput) {
  const contractId = input.contractId != null ? Number(input.contractId) : null
  return {
    p_contract_id: contractId != null && Number.isFinite(contractId) && contractId > 0
      ? contractId : null,
    // A função vigente grava a linha inteira via jsonb_populate_record:
    // campo ausente vira NULL explícito e anula o DEFAULT do banco,
    // derrubando a gravação (400) em coluna NOT NULL. Os padrões abaixo
    // mantêm o pacote compatível com a função atual e com a versão do
    // SQL de segurança (allowlist), sem sobrescrever valor informado.
    p_contract: {
      created_at: new Date().toISOString(),
      gpsGenerated: false,
      gpsPaid: false,
      commissionPaid: false,
      has_gps_control: false,
      ...input.contract,
    },
    p_installments: input.installments.map((i) => ({
      created_at: new Date().toISOString(),
      interest: 0,
      fine: 0,
      is_excess: false,
      awaiting_benefit: false,
      type: 'income',
      ...i,
    })),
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
