// Regressão 23505 (17/12/2026): duplicate key (contract_id,
// installmentNumber)=(144,1) em uq_installments_contract_number ao receber
// parcialmente. A função copiava o número da mãe para a filha e para o
// excedente. Este teste estrutural garante que a migration mantenha o número
// novo (max+1), o installment_path da árvore e o excedente fora da árvore.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const migration = readFileSync(
  path.join(root, 'supabase/migrations/20261217130000_fix_receber_parcela_numero_filho.sql'),
  'utf8'
)
const body = (() => {
  const start = migration.indexOf('as $function$')
  const end = migration.lastIndexOf('$function$')
  return migration.slice(start, end)
})()

describe('app_receber_parcela_v2 sem número duplicado na filha/excedente', () => {
  it('parcela-filha recebe número novo e installment_path da árvore', () => {
    expect(body).toContain('v_numero_novo integer;')
    expect(body).toContain('coalesce(max("installmentNumber"), 0) + 1')
    expect(body).toContain("v_path_novo := v_path_pai || '.' || v_indice_filha::text;")
    expect(body).toContain('parent_installment_id = p_installment_id')
    expect(body).toContain('installment_path)')
    expect(body).toContain('v_path_novo)')
  })

  it('excedente também usa número novo e não entra na árvore', () => {
    expect(body).toContain("true, null, p_installment_id,")
    expect(body).toContain("null, coalesce(v_inst.type, 'income'), 'excedente')")
  })

  it('nenhum insert herda o installmentNumber da parcela-mãe', () => {
    const inserts = body.slice(body.indexOf('if p_amount_paid < v_saldo') )
    expect(inserts).not.toContain('v_inst."installmentNumber", v_inst."dueDate"')
    expect(inserts).not.toContain('v_inst."installmentNumber", p_date')
  })
})
