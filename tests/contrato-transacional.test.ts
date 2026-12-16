import { describe, expect, it } from 'vitest'
import { buildSalvarContratoArgs, parseSalvarContratoResult } from '@/lib/contrato-transacional'

describe('contrato transacional (Fase 2 Lote 4)', () => {
  it('monta pacote único com escopo e chave', () => {
    const args = buildSalvarContratoArgs({
      contractId: null, contract: { client_id: 1 }, installments: [{ amount: 100 }],
      diseaseIds: ['3'], idempotencyKey: 'k1', environment: 'test', organizationId: 'org-1',
    })
    expect(args.p_contract_id).toBeNull()
    expect(args.p_disease_ids).toEqual([3])
    expect(args.p_environment).toBe('test')
    expect(args.p_organization_id).toBe('org-1')
  })
  it('preenche padrões NOT NULL sem sobrescrever valor informado', () => {
    const args = buildSalvarContratoArgs({
      contractId: 'x', contract: { client_id: 1, gpsPaid: true },
      installments: [{ amount: 100, interest: 5 }],
      diseaseIds: ['3', 'x', 0], idempotencyKey: 'k2',
      environment: 'test', organizationId: 'org-1',
    })
    expect(args.p_contract_id).toBeNull()
    expect(args.p_disease_ids).toEqual([3])
    expect(args.p_contract).toMatchObject({
      gpsGenerated: false, gpsPaid: true, commissionPaid: false,
      has_gps_control: false,
    })
    expect(args.p_installments[0]).toMatchObject({
      interest: 5, fine: 0, is_excess: false, awaiting_benefit: false,
      type: 'income',
    })
  })
  it('recusa vira erro legível e sucesso exige id', () => {
    expect(parseSalvarContratoResult({ success: false, error: 'Parcela paga imutável.' }).ok).toBe(false)
    expect(parseSalvarContratoResult({ success: true }).ok).toBe(false)
    expect(parseSalvarContratoResult({ success: true, contract_id: 9, replayed: true }))
      .toEqual({ ok: true, contractId: 9, replayed: true })
  })
})
