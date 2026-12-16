// Regressão 23505 (16/12/2026): duplicate key (contract_id,
// installmentNumber)=(118,1) em uq_installments_contract_number após a
// correção do id nulo. Edição só substituía honorário 'Aberto', número
// único entre todos os tipos colidia com GPS/paga mantida e o hash de
// idempotência incluía created_at do navegador. Este teste estrutural
// prova o corretivo mínimo e o SQL de segurança pendente. Não executa
// SQL (banco vivo é do Al).

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const docs = path.resolve(__dirname, '..', 'docs')
const read = (f: string) => readFileSync(path.join(docs, f), 'utf8')

const verify = read('SQL-CORRECAO-SALVAR-CONTRATO-PARCELA-DUPLICADA-VERIFY-20261216.sql')
const forward = read('SQL-CORRECAO-SALVAR-CONTRATO-PARCELA-DUPLICADA-FORWARD-20261216.sql')
const rollback = read('SQL-CORRECAO-SALVAR-CONTRATO-PARCELA-DUPLICADA-ROLLBACK-20261216.sql')
const seguranca = read('SQL-SEGURANCA-CONTRATOS-GPS-FORWARD-20261216.sql')

const stripComments = (sql: string) =>
  sql.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n')

describe('correção salvar contrato parcela duplicada (23505)', () => {
  it('VERIFY é somente leitura e mostra função, constraint e contrato 118', () => {
    const sql = stripComments(verify).replace(/'(?:[^']|'')*'/g, "''").toLowerCase()
    for (const verb of ['insert ', 'update ', 'delete ', 'create ', 'drop ',
      'alter ', 'grant ', 'revoke ', 'truncate ']) {
      expect(sql, verb).not.toContain(verb)
    }
    expect(verify).toContain('correcao_duplicada_aplicada')
    expect(verify).toContain('ancora_1_declaracao_v_payload_ids')
    expect(verify).toContain('ancora_7_fim_loop_doencas')
    expect(verify).toContain('correcao_record_55000_aplicada')
    expect(verify).toContain('usa_v_existing_inst')
    expect(verify).toContain('ancora_8_declaracao_v_existing_inst_record')
    expect(verify).toContain('ancora_11_v_existing_contract_record')
    expect(verify).toContain('definicao_tem_crlf')
    expect(verify).toContain('definicao_completa')
    expect(verify).toContain('com_pagamento')
    expect(verify).toContain('uq_installments_contract_number')
    expect(verify).toContain('pg_get_constraintdef')
    expect(verify).toContain('c.id = 118')
    expect(verify).toContain("operation = 'salvar_contrato'")
  })

  it('FORWARD mínimo fecha as três causas sem apagar dado mantido', () => {
    const fwd = stripComments(forward)
    expect(fwd.trimStart().startsWith('begin;')).toBe(true)
    expect(fwd.trimEnd().endsWith('commit;')).toBe(true)
    expect(fwd).toContain('_correcao_parcela_duplicada_backup_20261216')
    expect(fwd).toContain('correcao-parcela-duplicada-20261216')
    // Âncoras robustas: CRLF normalizado e regexp_replace tolerante,
    // cada âncora conferida e nomeada no aborto (a v1 abortou no
    // replace() exato de várias linhas contra a definição viva).
    expect(forward).toContain("replace(replace(v_def, E'\\r\\n', E'\\n'), E'\\r', E'\\n')")
    expect(fwd.match(/regexp_replace\(v_patched,/g)?.length).toBe(21)
    for (const ancora of ['1-declaracao-v_payload_ids',
      '2-parcela-repetida-pacote', '3-hash-idempotencia',
      '4-delete-so-aberto', '5-loop-principal-parcelas',
      '6-kind-honorarios', '7-fim-loop-doencas',
      '8-declaracao-v_existing_inst-record', '9-select-v_existing_inst',
      '10-campos-v_existing_inst', '11-v_existing_contract-record']) {
      expect(fwd).toContain(ancora)
    }
    expect(fwd).toContain('correção do id nulo ainda não aplicada')
    // Honorário aberto substituído em qualquer status aberto sem
    // pagamento, incluindo variantes que o sistema já trata.
    expect(fwd).toContain(
      "status in (''Aberto'',''Atrasada'',''Prorrogada'',''Prorrogado'',")
    expect(fwd).toContain(
      "''Estornado'',''Estornada'',''Parcial'',''Antecipado'',''Antecipada'')")
    // Quitado/Cancelada e variantes preservam número, nunca renumeram.
    expect(fwd).toContain(
      "(''Quitado'',''Quitada'',''Cancelada'',''Cancelado'',")
    expect(fwd).toContain("''Reabsorvida'',''Paga'',''Pago''")
    // Reserva de números, troca via -id e próximo livre.
    expect(fwd).toContain('v_used_numbers')
    expect(fwd).toContain('set "installmentNumber" = -id')
    expect(fwd).toContain('v_final_number')
    // Paga/GPS/excedente preserva número; hash sem created_at.
    // Regressão 55000: nada de record indeterminado; escalares
    // inicializados a cada parcela e select de colunas into escalares.
    expect(fwd).toContain('correcao-parcela-duplicada-record-20261216')
    expect(fwd).toContain('v_existing_kind text; v_existing_amount_paid numeric;')
    expect(fwd).toContain('v_existing_kind := null; v_existing_amount_paid := null;')
    expect(fwd).toContain('into v_existing_kind, v_existing_amount_paid, v_existing_is_excess,')
    expect(fwd).toContain('v_row."installmentNumber" := v_existing_number;')
    expect(fwd).not.toContain('v_existing_inst record; v_has_existing')
    expect(fwd).not.toContain("select * into v_existing_inst from public.installments' ||")
    expect(fwd).toContain('#record-55000')
    expect(fwd).toContain("p_contract - ''created_at''")
    expect(fwd).toContain("x - ''created_at''")
    // Erro legível e guardas de versão.
    expect(fwd).toContain('exception when unique_violation')
    expect(fwd).toContain('já existe com esse número')
    expect(fwd).toContain('versão desconhecida')
    expect(fwd).not.toMatch(/create or replace function public\.app_salvar_contrato_v2/)
  })

  it('ROLLBACK restaura backup e nunca rebaixa segurança', () => {
    const rb = stripComments(rollback)
    expect(rb.trimStart().startsWith('begin;')).toBe(true)
    expect(rb.trimEnd().endsWith('commit;')).toBe(true)
    expect(rb).toContain('execute v_backup;')
    expect(rb).toContain('SQL de segurança já aplicado')
    expect(rb).toContain('backup da correção ausente')
  })

  it('SQL de segurança pendente traz a mesma correção', () => {
    expect(seguranca).toContain('correcao-parcela-duplicada-20261216')
    expect(seguranca).toContain(
      "status in ('Aberto','Atrasada','Prorrogada','Prorrogado','Estornado','Estornada','Parcial','Antecipado','Antecipada')")
    expect(seguranca.match(/status in \('Aberto','Atrasada','Prorrogada','Prorrogado'/g)?.length)
      .toBeGreaterThanOrEqual(3)
    expect(seguranca).toContain('v_used_numbers')
    expect(seguranca).toContain('set "installmentNumber" = -id')
    expect(seguranca).toContain('"installmentNumber" = v_final_number')
    expect(seguranca).toContain('v_contract_id, v_final_number,')
    expect(seguranca).toContain('correcao-parcela-duplicada-record-20261216')
    // Só resta a string do verify embutido que reprova o record.
    expect(seguranca).not.toContain('v_existing_inst record')
    expect(seguranca).not.toContain('into v_existing_inst')
    expect(seguranca).not.toContain('v_existing_inst.')
    expect(seguranca).not.toContain('v_existing_contract record;')
    expect(seguranca).toContain('v_existing_contract_status text;')
    expect(seguranca).toContain("(p_contract - 'created_at')::text")
    expect(seguranca).toContain("x - 'created_at'")
  })
})
