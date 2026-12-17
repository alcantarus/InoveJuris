// Regressão 42883 (17/12/2026): operator does not exist: uuid = bigint em
// app_estornar_pagamento_v2. payments.id é uuid, mas a função recebia
// p_payment_id bigint e as colunas excess_of_payment_id / reverses_payment_id
// (financial_transactions) também eram bigint.
// Este teste estrutural garante o alinhamento na migration.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const migration = readFileSync(
  path.join(root, 'supabase/migrations/20261217140000_alinhar_payment_id_uuid.sql'),
  'utf8'
)
const rollback = readFileSync(
  path.join(root, 'supabase/migrations/20261217140000_alinhar_payment_id_uuid_rollback.sql'),
  'utf8'
)

describe('alinhamento de payment ids para uuid', () => {
  it('colunas viram uuid com FK para payments e abortam se houver dados', () => {
    expect(migration).toContain('alter table public.installments')
    expect(migration).toContain('alter column excess_of_payment_id type uuid')
    expect(migration).toContain('references public.payments(id)')
    expect(migration).toContain('alter table public.financial_transactions')
    expect(migration).toContain('alter column reverses_payment_id type uuid')
    expect(migration).toContain('raise exception')
    expect(migration).toContain('financial_transactions_reverses_payment_id_fkey')
    expect(migration).toContain('installments_excess_of_payment_id_fkey')
  })

  it('app_estornar_pagamento_v2 passa a receber uuid e devolve uuid', () => {
    expect(migration).toContain('drop function public.app_estornar_pagamento_v2(bigint,')
    expect(migration).toContain('p_payment_id uuid,')
    expect(migration).toContain('v_reversal_id uuid;')
    expect(migration).toContain('revoke all on function public.app_estornar_pagamento_v2(uuid,')
    expect(migration).toContain('revoke all on function public.app_estornar_pagamento_v2(uuid, text, boolean, bigint, text, text, uuid) from anon;')
  })

  it('app_receber_parcela_v2 grava o uuid do pagamento no excedente', () => {
    expect(migration).toContain('true, v_payment_id, p_installment_id,')
  })

  it('rollback restaura bigint e as funções anteriores', () => {
    expect(rollback).toContain('alter column excess_of_payment_id type bigint')
    expect(rollback).toContain('alter column reverses_payment_id type bigint')
    expect(rollback).toContain('p_payment_id bigint,')
    expect(rollback).toContain('true, null, p_installment_id,')
  })
})
