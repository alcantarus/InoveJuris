// Regressão 23502 (16/12/2026): salvar contrato com parcela nova caía em
// null value in column "id" of relation "installments". A função vigente
// forçava id := null e inseria a linha inteira; omitir id do payload não
// bastava. Este teste estrutural prova o corretivo mínimo (INSERT
// explícito sem id/geradas, DEFAULT via coalesce, backup, no-op sem
// rebaixar segurança) e que o SQL de segurança pendente já nasce sem
// id/created_at explícitos. Não executa SQL (banco vivo é do Al).

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const docs = path.resolve(__dirname, '..', 'docs')
const read = (f: string) => readFileSync(path.join(docs, f), 'utf8')

const verify = read('SQL-CORRECAO-SALVAR-CONTRATO-ID-VERIFY-20261216.sql')
const forward = read('SQL-CORRECAO-SALVAR-CONTRATO-ID-FORWARD-20261216.sql')
const rollback = read('SQL-CORRECAO-SALVAR-CONTRATO-ID-ROLLBACK-20261216.sql')
const seguranca = read('SQL-SEGURANCA-CONTRATOS-GPS-FORWARD-20261216.sql')

const stripComments = (sql: string) =>
  sql.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n')

describe('correção salvar contrato id nulo (23502)', () => {
  it('VERIFY é somente leitura e mostra antes/depois + identity/default', () => {
    // Literais procuram o padrão perigoso na definição; não são comandos.
    const sql = stripComments(verify).replace(/'(?:[^']|'')*'/g, "''").toLowerCase()
    for (const verb of ['insert ', 'update ', 'delete ', 'create ', 'drop ',
      'alter ', 'grant ', 'revoke ', 'truncate ']) {
      expect(sql, verb).not.toContain(verb)
    }
    expect(verify).toContain('insere_linha_inteira')
    expect(verify).toContain('id_null_explicito')
    expect(verify).toContain('correcao_id_aplicada')
    expect(verify).toContain('insert_explicito_sem_id')
    expect(verify).toContain('identity_generation')
    expect(verify).toContain('column_default')
    expect(verify).toContain('pg_get_serial_sequence')
  })

  it('FORWARD reescreve só os INSERTs: sem id/geradas, DEFAULT via coalesce', () => {
    const fwd = stripComments(forward)
    expect(fwd.trimStart().startsWith('begin;')).toBe(true)
    expect(fwd.trimEnd().endsWith('commit;')).toBe(true)
    // Backup da definição anterior, fechado para anon/authenticated.
    expect(fwd).toContain('_correcao_salvar_contrato_id_backup_20261216')
    expect(fwd).toContain(
      'revoke all on table public._correcao_salvar_contrato_id_backup_20261216')
    // Lista explícita gerada do catálogo, fora id e coluna gerada.
    expect(fwd).toContain("a.attname <> 'id' and a.attgenerated = ''")
    expect(fwd).toContain('pg_get_expr(d.adbin, d.adrelid)')
    expect(fwd).toContain("format('coalesce((v_contract).%I, (%s)::%s)'")
    expect(fwd).toContain("format('coalesce((v_row).%I, (%s)::%s)'")
    expect(fwd).toContain(
      "'insert into public.contracts (%s) values (%s) returning id into v_contract_id;'")
    expect(fwd).toContain(
      "'insert into public.installments (%s) values (%s);'")
    // Os padrões perigosos só aparecem como guarda/replace, nunca como
    // INSERT novo gravado pela correção.
    expect(fwd).toContain("replace(v_def, 'v_contract.id := null;'")
    expect(fwd).toContain("replace(v_patched,\n    'insert into public.contracts values (v_contract.*)")
    expect(fwd).toContain("replace(v_patched,\n    'insert into public.installments values (v_row.*);'")
    expect(fwd).not.toMatch(/create or replace function public\.app_salvar_contrato_v2/)
  })

  it('FORWARD é idempotente, não rebaixa segurança e aborta versão desconhecida', () => {
    const fwd = stripComments(forward)
    expect(fwd).toContain("v_def like '%correcao-salvar-contrato-id-20261216%'")
    expect(fwd).toContain("v_def not ilike '%jsonb_populate_record%'")
    expect(fwd).toContain('SQL de segurança já aplicado')
    expect(fwd).toContain('versão desconhecida')
    expect(fwd).toContain("pg_get_serial_sequence('public.contracts', 'id')")
    expect(fwd).toContain("pg_get_serial_sequence('public.installments', 'id')")
    expect(fwd).toContain("raise exception 'Verify falhou:")
  })

  it('ROLLBACK restaura o backup e nunca rebaixa o SQL de segurança', () => {
    const rb = stripComments(rollback)
    expect(rb.trimStart().startsWith('begin;')).toBe(true)
    expect(rb.trimEnd().endsWith('commit;')).toBe(true)
    expect(rb).toContain('execute v_backup;')
    expect(rb).toContain('SQL de segurança já aplicado')
    expect(rb).toContain('função atual não é a corrigida pelo FORWARD mínimo')
    expect(rb).toContain('backup da correção ausente')
  })

  it('SQL de segurança pendente insere sem id/created_at e trava a regressão', () => {
    const inserts = [...seguranca.matchAll(
      /insert into public\.(contracts|installments) \(([\s\S]*?)\)\s*values/g)]
    expect(inserts.length).toBeGreaterThanOrEqual(6)
    for (const [, , cols] of inserts) {
      const names = cols.split(',').map((c) => c.trim().replace(/"/g, ''))
      expect(names).not.toContain('id')
      expect(names).not.toContain('created_at')
    }
    expect(seguranca).not.toMatch(/insert into public\.\w+ values \(v_\w+\.\*\)/)
    expect(seguranca).toContain('ainda pode inserir id nulo (23502)')
  })
})
