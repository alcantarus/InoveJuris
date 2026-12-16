import { describe, expect, it } from 'vitest'
import {
  buildLancarGpsArgs, guideDisplayStatus, guideOpenBalance, isMissingRelation,
  matchesCarteira, parseGpsRpc, pickGpsCategory, validCompetence, validateGpsGuide,
} from '@/lib/gps-plus'

const today = '2026-12-16'

describe('gps-plus', () => {
  it('status da guia: vencida só quando a pagar e vencida', () => {
    expect(guideDisplayStatus({ status: 'a_pagar', due_date: '2026-12-10' }, today)).toBe('vencida')
    expect(guideDisplayStatus({ status: 'a_pagar', due_date: '2026-12-20' }, today)).toBe('a_pagar')
    expect(guideDisplayStatus({ status: 'aguardando_beneficio', due_date: '2026-12-10' }, today))
      .toBe('aguardando_beneficio')
  })

  it('saldo aberto desconta reembolsado e ignora guia a pagar', () => {
    expect(guideOpenBalance({ status: 'paga_escritorio', paid_amount: 183.85, reimbursed_amount: 83.85 })).toBe(100)
    expect(guideOpenBalance({ status: 'a_pagar', amount: 183.85 })).toBe(0)
    expect(matchesCarteira({ status: 'reembolsada' }, 'reembolsadas', today)).toBe(true)
    expect(matchesCarteira({ status: 'cancelada' }, 'todas', today)).toBe(false)
  })

  it('competência e validação da guia', () => {
    expect(validCompetence('01/2027')).toBe(true)
    expect(validCompetence('13/2027')).toBe(false)
    expect(validCompetence('2027-01')).toBe(false)
    expect(validateGpsGuide({
      contractId: 1, competence: '01/2027', dueDate: '2027-01-20', amount: 183.85, paidBy: 'escritorio',
    })).toBeNull()
    expect(validateGpsGuide({
      contractId: 0, competence: '01/2027', dueDate: '2027-01-20', amount: 183.85, paidBy: 'escritorio',
    })).toContain('contrato')
  })

  it('categoria própria do reembolso GPS tem preferência', () => {
    const cats = [{ id: 1, name: 'Honorários' }, { id: 2, name: 'Reembolso GPS' }, { id: 3, name: 'GPS' }]
    expect(pickGpsCategory(cats)?.id).toBe(2)
    expect(pickGpsCategory([{ id: 1, name: 'Honorários' }])).toBeNull()
  })

  it('args da RPC escopados e userId não numérico vira null', () => {
    const args = buildLancarGpsArgs({
      contractId: 5, competence: ' 01/2027 ', dueDate: '2027-01-20', amount: 183.85,
      paidBy: 'escritorio', paidDate: '2026-12-16', environment: 'test',
      organizationId: 'org-1', userId: 'uuid-de-sessao', idempotencyKey: 'k1',
    })
    expect(args.p_competence).toBe('01/2027')
    expect(args.p_user_id).toBeNull()
    expect(args.p_environment).toBe('test')
    expect(args.p_organization_id).toBe('org-1')
  })

  it('parse da RPC e degradação honesta sem SQL', () => {
    expect(parseGpsRpc({ success: true, guide_id: 9 }, 'erro')).toEqual({
      ok: true, result: { success: true, guide_id: 9, replayed: false },
    })
    expect(parseGpsRpc({ success: false, error: 'barrado' }, 'erro')).toEqual({ ok: false, error: 'barrado' })
    expect(isMissingRelation({ code: 'PGRST202', message: 'Could not find the function' })).toBe(true)
    expect(isMissingRelation({ code: '23505', message: 'duplicate' })).toBe(false)
  })
})
