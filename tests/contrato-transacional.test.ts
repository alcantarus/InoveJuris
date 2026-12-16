import { describe, expect, it } from 'vitest'
import {
  buildSalvarContratoArgs, formatSalvarContratoError, parseSalvarContratoResult,
} from '@/lib/contrato-transacional'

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
  it('contrato e parcela novos não levam id nem null em coluna com padrão', () => {
    const args = buildSalvarContratoArgs({
      contractId: null,
      contract: {
        id: null, client_id: 1, environment: 'production',
        organization_id: 'outra', created_at: null, gpsPaid: null,
        commissionPaid: null, has_gps_control: null, processNumber: null,
      },
      installments: [{
        id: null, contract_id: 999, environment: 'production',
        organization_id: 'outra', amount: 2800, amountPaid: null,
        status: null, created_at: null, interest: null, fine: null,
        is_excess: null, awaiting_benefit: null, kind: null, type: null,
        gps_guide_id: null,
      }, {
        id: 123, amount: 100, dueDate: '2027-02-18',
      }],
      diseaseIds: [], idempotencyKey: 'k-id-novo',
      environment: 'test', organizationId: 'org-1',
    })
    expect(args.p_contract).not.toHaveProperty('id')
    expect(args.p_contract).not.toHaveProperty('environment')
    expect(args.p_contract).not.toHaveProperty('organization_id')
    expect(args.p_contract).not.toHaveProperty('processNumber')
    expect(args.p_contract).not.toHaveProperty('created_at')
    expect(args.p_contract).toMatchObject({
      gpsPaid: false, commissionPaid: false, has_gps_control: false,
    })
    // Mesmo um id positivo é descartado em contrato novo: quem gera é o banco.
    for (const installment of args.p_installments) {
      expect(installment).not.toHaveProperty('id')
      expect(installment).not.toHaveProperty('contract_id')
      expect(installment).not.toHaveProperty('environment')
      expect(installment).not.toHaveProperty('organization_id')
      expect(Object.values(installment)).not.toContain(null)
      expect(installment).toMatchObject({
        amountPaid: 0, status: 'Aberto', interest: 0, fine: 0,
        is_excess: false, awaiting_benefit: false,
        kind: 'honorarios', type: 'income',
      })
      expect(installment).not.toHaveProperty('created_at')
    }
  })
  it('edição preserva só id positivo de parcela existente', () => {
    const args = buildSalvarContratoArgs({
      contractId: 118,
      contract: { id: 999, client_id: 1 },
      installments: [
        { id: '45', amount: 100 },
        { id: null, amount: 200 },
        { id: 0, amount: 300 },
        { id: 'x', amount: 400 },
      ],
      diseaseIds: [], idempotencyKey: 'k-id-edicao',
      environment: 'production', organizationId: 'org-1',
    })
    expect(args.p_contract_id).toBe(118)
    expect(args.p_contract).not.toHaveProperty('id')
    expect(args.p_installments[0].id).toBe(45)
    for (const installment of args.p_installments.slice(1)) {
      expect(installment).not.toHaveProperty('id')
    }
  })
  it('retry com a mesma chave monta pacote idêntico (hash estável)', () => {
    const input = {
      contractId: null, contract: { client_id: 1, created_at: '2026-12-16T10:00:00Z' },
      installments: [{ installmentNumber: 1, amount: 2800, dueDate: '2027-01-18', created_at: 'x' }],
      diseaseIds: [], idempotencyKey: 'k-retry',
      environment: 'production', organizationId: 'org-1',
    }
    expect(buildSalvarContratoArgs(input)).toEqual(buildSalvarContratoArgs(input))
  })
  it('parcela nova não colide com número de GPS/paga mantida (23505)', () => {
    const args = buildSalvarContratoArgs({
      contractId: 118, contract: { client_id: 1 },
      installments: [
        { id: 10, installmentNumber: 1, amount: 183.85, dueDate: '2027-01-10', kind: 'gps_reembolso' },
        { installmentNumber: 1, amount: 2800, dueDate: '2027-01-18', kind: 'honorarios' },
        { installmentNumber: 2, amount: 2800, dueDate: '2027-02-18', kind: 'honorarios' },
        { installmentNumber: 2, amount: 100, dueDate: '2027-03-18', kind: 'honorarios' },
      ],
      diseaseIds: [], idempotencyKey: 'k-23505',
      environment: 'production', organizationId: 'org-1',
    })
    expect(args.p_installments.map((i) => i.installmentNumber)).toEqual([1, 2, 3, 4])
    expect(args.p_installments[0].id).toBe(10)
  })
  it('23505 vira erro legível', () => {
    expect(formatSalvarContratoError({
      code: '23505',
      message: 'duplicate key value violates unique constraint "uq_installments_contract_number"',
    })).toContain('já existe com esse número')
  })
  it('recusa vira erro legível e sucesso exige id', () => {
    expect(parseSalvarContratoResult({ success: false, error: 'Parcela paga imutável.' }).ok).toBe(false)
    expect(parseSalvarContratoResult({ success: true }).ok).toBe(false)
    expect(parseSalvarContratoResult({ success: true, contract_id: 9, replayed: true }))
      .toEqual({ ok: true, contractId: 9, replayed: true })
  })
})
