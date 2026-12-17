// Restauração do modelo residual (17/12/2026): árvore 1 → 1.1 →
// 1.1.1, só a folha ativa recebe/conta saldo, estorno colapso nível a
// nível, saneamento do contrato 144 de homologação para a árvore.
// Estrutural + Postgres descartável (PGlite, já presente no ambiente
// como dependência transitiva) com schema mínimo, helpers de sessão/
// permissão simulados e as funções ANTIGAS extraídas da migration
// viva 20261217140000_alinhar_payment_id_uuid.sql. Nenhum banco real
// é tocado; o SQL saldo-na-mãe pausado não existe mais nestes arquivos.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '..')
const docs = path.join(root, 'docs')
const read = (f: string) => readFileSync(path.join(docs, f), 'utf8')

const verify = read('SQL-CORRECAO-RECEBIMENTO-PARCIAL-VERIFY-20261217.sql')
const forward = read('SQL-CORRECAO-RECEBIMENTO-PARCIAL-FORWARD-20261217.sql')
const rollback = read('SQL-CORRECAO-RECEBIMENTO-PARCIAL-ROLLBACK-20261217.sql')
const migration = readFileSync(
  path.join(root, 'supabase/migrations/20261217140000_alinhar_payment_id_uuid.sql'),
  'utf8'
)

const ORG = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
const ORG2 = '11111111-2222-3333-4444-555555555555'
const PAY1 = '9550f321-2587-42f4-91cf-064b85704e73'
const PAY2 = '88c4e783-55a6-4b11-a5de-5c7e502cf9fe'
const SIG_RECEBER =
  'app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid)'
const SIG_ESTORNAR =
  'app_estornar_pagamento_v2(uuid,text,boolean,bigint,text,text,uuid)'

const stripComments = (sql: string) =>
  sql.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n')

describe('restauração modelo residual — estrutural', () => {
  it('VERIFY é somente leitura, com censo de produção e JSON decisivo por último', () => {
    const sql = stripComments(verify).replace(/'(?:[^']|'')*'/g, "''").toLowerCase()
    for (const verb of ['insert ', 'update ', 'delete ', 'create ', 'drop ',
      'alter ', 'grant ', 'revoke ', 'truncate ', 'begin;', 'commit;']) {
      expect(sql, verb).not.toContain(verb)
    }
    expect(verify).toContain('RESTAURAÇÃO DO MODELO RESIDUAL')
    expect(verify).toContain(ORG)
    expect(verify).toContain(PAY1)
    expect(verify).toContain(PAY2)
    expect(verify).toContain("environment = 'test'")
    expect(verify).toContain('censo_producao')
    expect(verify).toContain('maes_parcial_com_filha_ativa')
    expect(verify).toContain('saldo_duplicado_nas_maes_parcial')
    expect(verify).toContain('maes_com_irmas_ativas')
    expect(verify).toContain('pagamentos_em_mae_nao_folha')
    expect(verify).toContain('receber_restauracao_residual')
    expect(verify).toContain('receber_saldo_na_mae')
    expect(verify).toContain('pronto_para_forward')
    expect(verify).toContain('ja_aplicado')
    expect(verify).toContain('estado_144_saneado')
    expect(verify.trimEnd().endsWith('as resultado_decisivo;')).toBe(true)
  })

  it('FORWARD é transação única, idempotente, backup revogado e saneamento em árvore', () => {
    const fwd = stripComments(forward)
    expect(fwd.trimStart().startsWith('begin;')).toBe(true)
    expect(fwd.trimEnd().endsWith('commit;')).toBe(true)
    expect(forward).toContain('RESTAURAÇÃO DO MODELO RESIDUAL')
    expect(forward).toContain('_restauracao_modelo_residual_backup_20261217')
    expect(forward).toContain(
      'revoke all on table public._restauracao_modelo_residual_backup_20261217')
    expect(forward).toContain('from public, anon, authenticated')
    expect(forward).toContain('enable row level security')
    expect(forward).toContain(ORG)
    expect(forward).toContain(PAY1)
    expect(forward).toContain(PAY2)
    expect(forward).toContain('contrato 144 divergente')
    expect(forward).toContain('modelo pausado saldo-na-mãe detectado')
    // Saneamento em árvore, não reabsorção das filhas.
    expect(forward).toContain("installment_path = '1.1.1'")
    expect(forward).toContain('parent_installment_id = 286')
    expect(forward).toContain('set installment_id = 286')
    expect(forward).not.toContain("set status = 'Reabsorvida'\n   where id in (286, 287)")
    expect(forward).toContain('1178.31')
    expect(forward).toContain('1821.69')
  })

  it('helper soma recebido dos nós e saldo só das folhas, por tipo', () => {
    expect(forward).toContain('_app_recalcular_totais_contrato(bigint, text, uuid)')
    expect(forward).toContain('folhas as (')
    expect(forward).toContain('f.parent_installment_id = a.id')
    expect(forward).toContain('when i.expense_id is not null then \'despesas\'')
    expect(forward).toContain("coalesce(i.kind, 'honorarios') = 'gps_reembolso'")
    expect(forward).toContain("coalesce(i.kind, 'honorarios') <> 'excedente'")
    expect(forward).toContain("'por_tipo'")
    expect(forward).toContain("when v_status_atual in ('Cancelado', 'Cancelada', 'Pro Bono')")
    expect(forward).toMatch(
      /revoke all on function\s+public\._app_recalcular_totais_contrato\(bigint, text, uuid\)\s+from public, anon, authenticated;/)
  })

  it('receber só na folha e estornar colapsa nível a nível', () => {
    expect(forward).toContain('restauracao-modelo-residual-20261217')
    expect(forward).toContain('o saldo está na parcela ')
    expect(forward).toContain('receba nela')
    expect(forward).toContain("'child_installment_id', v_child_id")
    expect(forward).toContain("'child_installment_path', v_child_path")
    expect(forward).toContain("'leaf_installment_id'")
    expect(forward).toContain("status = 'Quitado'")
    // Filha herda GPS/despesa do nó.
    expect(forward).toContain('v_inst.gps_guide_id')
    expect(forward).toContain('v_inst.expense_id')
    expect(forward).toContain('Desfazer desdobramento')
    expect(forward).toContain('estorne o pagamento dela antes')
    expect(forward).toContain("set status = 'Reabsorvida', amount = 0")
    expect(forward).toContain("'collapsed_count', v_collapsed")
    expect(forward).toContain("'reabsorbed_installment_ids'")
    expect(forward).toContain('conta ORIGINAL')
    // Status reais e variantes defensivas.
    expect(forward).toContain("('Quitado', 'Quitada', 'Paga', 'Pago')")
    expect(forward).toContain("('Cancelada', 'Cancelado')")
    expect(forward).toContain("('Reabsorvida', 'Reabsorvido')")
    expect(forward).toContain("'Prorrogada', 'Prorrogado'")
    expect(forward).toContain('from public, anon;')
    expect(forward).toContain('to authenticated, service_role;')
    expect(forward).toContain('p_installment_id bigint,')
    expect(forward).toContain('p_payment_id uuid,')
    expect(rollback.replace(/'\s*\|\|\s*'/g, '')).toContain(SIG_RECEBER)
    expect(rollback.replace(/'\s*\|\|\s*'/g, '')).toContain(SIG_ESTORNAR)
    // Nenhum resquício executável do modelo pausado nos três arquivos.
    for (const sql of [forward, rollback]) {
      expect(sql).not.toContain('saldo fica na própria parcela')
      expect(sql).not.toContain("'child_installment_id', null")
      expect(sql).not.toContain("'collapsed_count', 0")
    }
  })

  it('integração: relatório/cashflow/views por folhas, salvar por âncoras, legadas substituídas', () => {
    expect(forward).toContain('app_report_a_receber')
    expect(forward).toContain('i.installment_path, i.parent_installment_id')
    expect(forward).toContain('app_cashflow_home')
    expect(forward).toContain('receitas_previstas_30d')
    expect(forward).toContain('vw_cash_flow_forecast')
    expect(forward).toContain('idx_residual_installments_parent')
    expect(forward).toContain('âncora 1 (replay de idempotência)')
    expect(forward).toContain('âncora 2 (delete do cronograma)')
    expect(forward).toContain('âncora 3 (resultado final)')
    expect(forward).toContain('árvore residual (1, 1.1, 1.1.1) é imutável')
    // View summary: colunas exatas do banco vivo, recriada por folhas.
    expect(forward).toContain(
      'create or replace view public.contract_receivables_summary')
    expect(forward).toContain(
      'contract_id:bigint,client_name:text,processNumber:text,contract_value:numeric(12,2)')
    expect(forward).toContain('security_invoker = true')
    // Tipos exatos das views (42P16): dinheiro numeric(12,2) com
    // cast em todas as colunas; VERIFY expõe e exige os tipos.
    expect(forward).toContain(
      'coalesce(i."amountPaid", 0)::numeric(12,2) as paid_amount')
    expect(forward).toMatch(/::numeric\s+as expected_amount/)
    expect(forward).toContain('::numeric(12,2) as contract_value')
    expect(forward).toContain('::numeric(12,2) as amount_received')
    expect(forward).toContain('::numeric(12,2) as amount_to_receive')
    expect(forward).toContain('::numeric(12,2) as overdue_amount')
    expect(forward).toContain('paid_amount:numeric(12,2)')
    expect(verify).toContain('view_forecast_tipos')
    expect(verify).toContain('view_summary_tipos')
    expect(verify).toContain('view_tipos_ok')
    expect(rollback).toContain(
      "'drop view if exists public.' || v_objeto")
    expect(verify).toContain('view_summary_divergencia')
    expect(verify).toContain('recriar_no_forward_colunas_exatas_folhas')
    expect(verify).toContain('recriada_folhas_colunas_exatas')
    expect(verify).toContain('paginacao_contratos_por_escopo')
    expect(verify).toContain('integracao_marcadores')
    expect(rollback).toContain("'salvar_contrato'")
    expect(rollback).toContain('integrada sem backup da definição original')
    // RPCs financeiras: legadas sem organização substituídas pelas
    // escopadas (claim fail-closed), nunca coexistindo.
    expect(forward).toContain('create or replace function public.get_financial_summary(')
    expect(forward).toContain('create or replace function public.get_financial_chart_data(')
    expect(forward).toContain(
      'drop function if exists public.get_financial_summary(\n  date, date, bigint, bigint, text)')
    expect(forward).toContain(
      'drop function if exists public.get_financial_chart_data(\n  date, date, text, text)')
    expect(forward).toContain("user_can('cashflow.read')")
    expect(forward).toContain('_tenant_claim_organization_id()')
    expect(forward).toContain('RPC financeira viva com assinatura desconhecida')
    expect(verify).toContain('financial_legadas_substituiveis')
    expect(verify).toContain(
      'p_account_id bigint, p_category_id bigint, p_environment text')
    expect(verify).toContain('financial_sobrecargas_divergentes')
    expect(rollback).toContain('drop function if exists public.get_financial_summary(')
    expect(rollback).toContain('drop function if exists public.get_financial_chart_data(')
    // Chamadores: só Movimentações, com os parâmetros que o SQL aceita.
    const movimentacoes = readFileSync(path.join(
      root, 'app/fluxo-caixa/movimentacoes/page.tsx'), 'utf8')
    expect(movimentacoes).toContain("'get_financial_summary'")
    expect(movimentacoes).toContain('p_account_id:')
    expect(movimentacoes).toContain('p_category_id:')
    expect(movimentacoes).toContain("'get_financial_chart_data'")
    expect(movimentacoes).toContain('p_type:')
    // Âncoras casam nas duas gerações versionadas reais do salvar.
    const populate = readFileSync(path.join(
      root, 'docs/SQL-CONTRATOS-SYNAPSE-GPS-FORWARD-20261216.sql'), 'utf8')
    const allowlist = readFileSync(path.join(
      root, 'docs/SQL-SEGURANCA-CONTRATOS-GPS-FORWARD-20261216.sql'), 'utf8')
    const ancora1 = /return\s+v_existing\.result\s*\|\|\s*jsonb_build_object\(\s*'replayed'\s*,\s*true\s*\);\s*end\s+if;/g
    const ancora2 = /delete\s+from\s+public\.installments\s+where\s+contract_id\s*=\s*p_contract_id[^;]*not\s*\(\s*id\s*=\s*any\(v_payload_ids\)\s*\);/g
    const ancora3 = /v_result\s*:=\s*jsonb_build_object\(\s*'success'\s*,\s*true\s*,\s*'contract_id'\s*,\s*v_contract_id\s*,\s*'replayed'\s*,\s*false\s*\);/g
    const segmentoSalvar = (arquivo: string) => {
      const inicio = arquivo.indexOf(
        'create or replace function public.app_salvar_contrato_v2')
      expect(inicio).toBeGreaterThanOrEqual(0)
      const proxima = arquivo.indexOf(
        'create or replace function public.', inicio + 10)
      return arquivo.slice(inicio, proxima < 0 ? undefined : proxima)
    }
    for (const arquivo of [populate, allowlist]) {
      const def = segmentoSalvar(arquivo)
      expect(def.match(ancora1)).toHaveLength(1)
      expect(def.match(ancora2)).toHaveLength(1)
      expect(def.match(ancora3)).toHaveLength(1)
    }
    const defAllowlist = segmentoSalvar(allowlist)
    expect(defAllowlist.match(
      /update\s+public\.installments\s+set\s+"installmentNumber"\s*=\s*-id[^;]*;/g))
      .toHaveLength(1)
    expect(defAllowlist.match(
      /v_final_number\s*:=\s*\(v_inst->>'installmentNumber'\)::int;/g))
      .toHaveLength(1)
  })

  it('ROLLBACK é guardado: uso posterior, árvore saneada e caixa idêntico', () => {
    const rb = stripComments(rollback)
    expect(rb.trimStart().startsWith('begin;')).toBe(true)
    expect(rb.trimEnd().endsWith('commit;')).toBe(true)
    expect(rollback).toContain('houve uso posterior')
    expect(rollback).toContain("operation in ('receber_parcela', 'estornar_pagamento',")
    expect(rollback).toContain('pagamentos do contrato 144 mudaram')
    expect(rollback).toContain('caixa do contrato 144 mudou')
    expect(rollback).toContain('set installment_id = 281')
    expect(rollback).toContain('execute v_receber_backup;')
    expect(rollback).toContain('execute v_estornar_backup;')
    expect(rollback).toContain(
      'drop function public._app_recalcular_totais_contrato(bigint, text, uuid);')
    expect(rollback).toContain(ORG)
  })
})

// ------------------------------------------------------------------ PGlite --
let PGliteCtor: any = null
try {
  // Dependência transitiva presente no ambiente; se sumir, o bloco
  // Postgres é pulado e resta a cobertura estrutural acima.
  ;({ PGlite: PGliteCtor } = await import('@electric-sql/pglite'))
} catch {
  PGliteCtor = null
}

const oldEstornar = migration.slice(
  migration.indexOf('create or replace function public.app_estornar_pagamento_v2('),
  migration.indexOf('\nrevoke all on function public.app_estornar_pagamento_v2')
)
const oldReceber = migration.slice(
  migration.indexOf('create or replace function public.app_receber_parcela_v2(')
)

const SCHEMA = `
create schema if not exists extensions;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create table public.contracts (
  id bigint primary key, status text, "contractValue" numeric(12,2),
  "amountReceived" numeric(12,2), "amountReceivable" numeric(12,2),
  environment text, organization_id uuid);
create table public.installments (
  id bigint generated by default as identity primary key,
  contract_id bigint, "installmentNumber" integer,
  "dueDate" date, amount numeric(12,2), "amountPaid" numeric(12,2),
  status text,
  environment text, organization_id uuid, parent_installment_id bigint,
  installment_path text, type text, kind text, gps_guide_id bigint,
  gps_competence text, awaiting_benefit boolean, expense_id bigint,
  is_excess boolean default false, excess_of_payment_id uuid,
  excess_of_installment_id bigint,
  constraint installments_status_check check (status in
    ('Aberto','Parcial','Quitado','Cancelado','Cancelada','Prorrogada',
     'Prorrogado','Atrasada','Estornado','Reabsorvida')));
create table public.payments (
  id uuid primary key default gen_random_uuid(), installment_id bigint,
  payment_date timestamptz, amount numeric(12,2), description text,
  account_id bigint,
  category_id bigint, payment_method text, type text,
  reverses_payment_id uuid, environment text, organization_id uuid);
create table public.financial_transactions (
  id bigint generated by default as identity primary key, date date,
  amount numeric(12,2), type text, account_id bigint, category_id bigint,
  description text, reverses_payment_id uuid, environment text,
  organization_id uuid);
create table public.bank_accounts (
  id bigint primary key, environment text, organization_id uuid);
create table public.financial_categories (
  id bigint primary key, environment text, organization_id uuid);
create table public.app_idempotency_keys (
  id bigint generated by default as identity primary key,
  environment text not null, organization_id uuid not null,
  operation text not null, idempotency_key text not null,
  payload_hash text not null, result jsonb not null,
  created_at timestamptz not null default now(),
  unique (environment, organization_id, operation, idempotency_key));
create function public._tenant_claim_organization_id() returns uuid
  language sql stable as
  $$ select nullif(current_setting('app.org', true), '')::uuid $$;
create function public._rls_environment() returns text
  language sql stable as
  $$ select nullif(current_setting('app.env', true), '') $$;
create function public.user_can(text) returns boolean
  language sql stable as
  $$ select coalesce(nullif(current_setting('app.can', true), '')::boolean, true) $$;
insert into public.bank_accounts values
  (1, 'test', '${ORG}'), (2, 'test', '${ORG}'),
  (3, 'production', '${ORG2}');
insert into public.financial_categories values
  (1, 'test', '${ORG}'), (2, 'test', '${ORG}'),
  (3, 'production', '${ORG2}');
-- Contrato 144 de homologação, estado exato do diagnóstico.
insert into public.contracts values
  (144, 'Parcial', 3000, 1178.31, 1821.69, 'test', '${ORG}');
insert into public.installments
  (id, contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
   status, environment, organization_id, parent_installment_id,
   installment_path, type, kind, gps_guide_id, expense_id, is_excess) values
  (281, 144, 1, '2027-01-10', 3000, 1000, 'Parcial', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, null, false),
  (282, 144, 2, '2027-01-10', 178.31, 178.31, 'Quitado', 'test', '${ORG}',
   null, null, 'income', 'gps_reembolso', 1, null, false),
  (286, 144, 3, '2027-01-10', 2500, 0, 'Aberto', 'test', '${ORG}',
   281, '1.1', 'income', 'honorarios', null, null, false),
  (287, 144, 4, '2027-01-10', 2000, 0, 'Aberto', 'test', '${ORG}',
   281, '1.2', 'income', 'honorarios', null, null, false);
insert into public.payments
  (id, installment_id, payment_date, amount, description, account_id,
   category_id, payment_method, type, environment, organization_id) values
  ('${PAY1}', 281, '2026-12-10', 500, 'Parcial 1', 1, 1, 'pix',
   'payment', 'test', '${ORG}'),
  ('${PAY2}', 281, '2026-12-12', 500, 'Parcial 2', 1, 1, 'pix',
   'payment', 'test', '${ORG}'),
  ('33333333-3333-3333-3333-333333333333', 282, '2026-12-12', 178.31,
   'GPS', 1, 1, 'pix', 'payment', 'test', '${ORG}');
insert into public.financial_transactions
  (id, date, amount, type, account_id, category_id, description,
   environment, organization_id) values
  (1390, '2026-12-12', 178.31, 'income', 1, 1, 'GPS', 'test', '${ORG}'),
  (1394, '2026-12-10', 500, 'income', 1, 1, 'Parcial 1', 'test', '${ORG}'),
  (1395, '2026-12-12', 500, 'income', 1, 1, 'Parcial 2', 'test', '${ORG}');
`

const EXTRA = `
-- Contrato 200: honorários 3000 + GPS 178.31 + despesa financiada 50.
insert into public.contracts values
  (200, 'Aberto', 3000, 0, 3228.31, 'test', '${ORG}');
insert into public.installments
  (id, contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
   status, environment, organization_id, parent_installment_id,
   installment_path, type, kind, gps_guide_id, expense_id, is_excess) values
  (1001, 200, 1, '2027-02-10', 3000, 0, 'Aberto', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, null, false),
  (1002, 200, 2, '2027-02-10', 178.31, 0, 'Aberto', 'test', '${ORG}',
   null, null, 'income', 'gps_reembolso', 7, null, false),
  (1003, 200, 3, '2027-02-10', 50, 0, 'Aberto', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, 999, false);
-- Contrato 201: excedente.
insert into public.contracts values
  (201, 'Aberto', 1000, 0, 1000, 'test', '${ORG}');
insert into public.installments
  (id, contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
   status, environment, organization_id, parent_installment_id,
   installment_path, type, kind, gps_guide_id, expense_id, is_excess) values
  (1101, 201, 1, '2027-02-10', 1000, 0, 'Aberto', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, null, false);
-- Contrato 202: GPS e despesa parciais (filha herda tipo/guia/despesa).
insert into public.contracts values
  (202, 'Aberto', 0, 0, 500, 'test', '${ORG}');
insert into public.installments
  (id, contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
   status, environment, organization_id, parent_installment_id,
   installment_path, type, kind, gps_guide_id, expense_id, is_excess) values
  (1201, 202, 1, '2027-02-10', 300, 0, 'Aberto', 'test', '${ORG}',
   null, null, 'income', 'gps_reembolso', 9, null, false),
  (1202, 202, 2, '2027-02-10', 200, 0, 'Aberto', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, 888, false);
-- Contrato 203: amountPaid menor que o pagamento (guarda do estorno).
insert into public.contracts values
  (203, 'Parcial', 500, 100, 400, 'test', '${ORG}');
insert into public.installments
  (id, contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
   status, environment, organization_id, parent_installment_id,
   installment_path, type, kind, gps_guide_id, expense_id, is_excess) values
  (1301, 203, 1, '2027-02-10', 500, 100, 'Parcial', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, null, false);
insert into public.payments
  (id, installment_id, payment_date, amount, description, account_id,
   category_id, payment_method, type, environment, organization_id) values
  ('55555555-5555-5555-5555-555555555555', 1301, '2026-12-11', 300,
   'Inconsistente', 1, 1, 'pix', 'payment', 'test', '${ORG}');
-- Contrato 204 cancelado e 205 Pro Bono.
insert into public.contracts values
  (204, 'Cancelado', 500, 0, 0, 'test', '${ORG}'),
  (205, 'Pro Bono', 500, 0, 500, 'test', '${ORG}');
insert into public.installments
  (id, contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
   status, environment, organization_id, parent_installment_id,
   installment_path, type, kind, gps_guide_id, expense_id, is_excess) values
  (1401, 204, 1, '2027-02-10', 500, 0, 'Aberto', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, null, false),
  (1501, 205, 1, '2027-02-10', 500, 0, 'Aberto', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, null, false);
-- Contrato 206: status reais (Prorrogada recebe; Cancelada/Reabsorvida não).
insert into public.contracts values
  (206, 'Aberto', 800, 0, 800, 'test', '${ORG}');
insert into public.installments
  (id, contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
   status, environment, organization_id, parent_installment_id,
   installment_path, type, kind, gps_guide_id, expense_id, is_excess) values
  (1601, 206, 1, '2027-02-10', 800, 0, 'Prorrogada', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, null, false),
  (1602, 206, 2, '2027-02-10', 100, 0, 'Cancelada', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, null, false),
  (1603, 206, 3, '2027-02-10', 0, 0, 'Reabsorvida', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, null, false);
-- Produção: árvore duplicada da Fase 2 (300) + árvore saudável (301).
insert into public.contracts values
  (300, 'Parcial', 1000, 450, 750, 'production', '${ORG2}'),
  (301, 'Parcial', 3000, 500, 2500, 'production', '${ORG2}');
insert into public.installments
  (id, contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
   status, environment, organization_id, parent_installment_id,
   installment_path, type, kind, gps_guide_id, expense_id, is_excess) values
  (3001, 300, 1, '2026-01-10', 1000, 400, 'Parcial', 'production',
   '${ORG2}', null, null, 'income', 'honorarios', null, null, false),
  (3002, 300, 2, '2026-01-10', 600, 0, 'Aberto', 'production',
   '${ORG2}', 3001, '1.1', 'income', 'honorarios', null, null, false),
  (3003, 300, 3, '2026-01-10', 200, 50, 'Parcial', 'production',
   '${ORG2}', 3001, '1.2', 'income', 'honorarios', null, null, false),
  (3101, 301, 1, '2027-02-10', 3000, 500, 'Quitado', 'production',
   '${ORG2}', null, null, 'income', 'honorarios', null, null, false),
  (3102, 301, 2, '2027-02-10', 2500, 0, 'Aberto', 'production',
   '${ORG2}', 3101, '1.1', 'income', 'honorarios', null, null, false);
insert into public.payments
  (id, installment_id, payment_date, amount, description, account_id,
   category_id, payment_method, type, environment, organization_id) values
  ('66666666-6666-6666-6666-666666666666', 3001, '2026-12-11', 400,
   'Mãe não folha', 3, 3, 'pix', 'payment', 'production', '${ORG2}'),
  ('77777777-7777-7777-7777-777777777777', 3003, '2026-12-11', 50,
   'Irmã', 3, 3, 'pix', 'payment', 'production', '${ORG2}');
-- Contrato 207 (homologação): árvore duplicada da Fase 2 p/ relatório.
insert into public.contracts values
  (207, 'Parcial', 1000, 450, 1350, 'test', '${ORG}');
insert into public.installments
  (id, contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
   status, environment, organization_id, parent_installment_id,
   installment_path, type, kind, gps_guide_id, expense_id, is_excess) values
  (1701, 207, 1, '2026-01-10', 1000, 400, 'Parcial', 'test', '${ORG}',
   null, null, 'income', 'honorarios', null, null, false),
  (1702, 207, 2, '2026-01-10', 600, 0, 'Aberto', 'test', '${ORG}',
   1701, '1.1', 'income', 'honorarios', null, null, false),
  (1703, 207, 3, '2026-01-10', 200, 50, 'Parcial', 'test', '${ORG}',
   1701, '1.2', 'income', 'honorarios', null, null, false);
update public.contracts set client_id = 1, "processNumber" = 'PROC-' || id
 where environment = 'test' and client_id is null;
update public.contracts set client_id = 2, "processNumber" = 'PROC-' || id
 where environment = 'production';
`


// Fixture de integração: versões ANTIGAS (duplicadoras) de relatório,
// cashflow, salvar (geração jsonb_populate_record, âncoras reais) e
// views, como estavam antes do FORWARD.
const INTEGRACAO = `
alter table public.contracts add column client_id bigint;
alter table public.contracts add column "processNumber" text;
alter table public.bank_accounts add column current_balance numeric default 0;
alter table public.bank_accounts add column name text;
alter table public.financial_categories add column name text;
create table public.clients (
  id bigint primary key, name text, tags jsonb,
  environment text, organization_id uuid);
create table public.contract_expenses (
  id bigint primary key, type text, environment text,
  organization_id uuid);
insert into public.clients values
  (1, 'Cliente Teste', '[]'::jsonb, 'test', '${ORG}'),
  (2, 'Cliente Producao', '[]'::jsonb, 'production', '${ORG2}');
update public.contracts set client_id = 1, "processNumber" = 'PROC-' || id
 where environment = 'test';
update public.bank_accounts set current_balance = 1000, name = 'Conta ' || id;
create function public._app_report_scope_error(
  p_environment text, p_organization_id uuid)
returns text language plpgsql stable as $fn$
begin
  if public._tenant_claim_organization_id() is null
     or p_organization_id is distinct from public._tenant_claim_organization_id()
     or p_environment is distinct from public._rls_environment() then
    return 'Escopo divergente da sessão.';
  end if;
  if not public.user_can('reports.read') then
    return 'Sem permissão para relatórios.';
  end if;
  return null;
end $fn$;
create or replace function public.app_report_a_receber(
  p_environment text, p_organization_id uuid,
  p_start date, p_end date, p_show_all boolean,
  p_search text, p_tag text, p_status_filter text,
  p_limit int, p_offset int)
returns jsonb language plpgsql stable security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_result jsonb;
begin
  v_err := public._app_report_scope_error(p_environment, p_organization_id);
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  with filtered as (
    select i.id, i.amount, i."amountPaid" as amount_paid,
           i."dueDate" as due_date, i.status,
           i."installmentNumber" as installment_number, i.contract_id,
           coalesce(i.kind, 'honorarios') as kind,
           i.expense_id, ex.type as expense_type, i.gps_guide_id,
           case
             when i.expense_id is not null then 'Despesa financiada'
             when coalesce(i.kind, 'honorarios') = 'gps_reembolso' then 'Reembolso GPS'
             else 'Honorários' end as type_label,
           c."processNumber" as process_number,
           c.status as contract_status,
           cl.name as client_name, cl.tags as client_tags,
           greatest(coalesce(i.amount,0) - coalesce(i."amountPaid",0), 0)
             as remaining
      from public.installments i
      join public.contracts c on c.id = i.contract_id
        and c.environment = p_environment
        and c.organization_id = p_organization_id
      left join public.clients cl on cl.id = c.client_id
        and cl.environment = p_environment
        and cl.organization_id = p_organization_id
      left join public.contract_expenses ex on ex.id = i.expense_id
        and ex.environment = p_environment
        and ex.organization_id = p_organization_id
     where i.environment = p_environment
       and i.organization_id = p_organization_id
       and i.status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada',
                        'Prorrogado', 'Estornado', 'Estornada',
                        'Antecipado', 'Antecipada')
       and coalesce(i.is_excess, false) = false
       and coalesce(i.kind, 'honorarios') <> 'excedente'
       and c.status <> 'Cancelado'
       and coalesce(i.amount,0) - coalesce(i."amountPaid",0) > 0.005
       and (coalesce(p_show_all, true)
            or (i."dueDate" >= p_start and i."dueDate" <= p_end))
       and (coalesce(p_search, '') = ''
            or cl.name ilike '%' || p_search || '%'
            or c."processNumber" ilike '%' || p_search || '%')
       and (coalesce(p_tag, '') = '' or cl.tags::text ilike '%' || p_tag || '%')
       and (coalesce(p_status_filter, 'all') = 'all'
            or (p_status_filter = 'pending' and i."dueDate" >= current_date)
            or (p_status_filter = 'overdue' and i."dueDate" < current_date))
  )
  select jsonb_build_object(
    'success', true,
    'total_count', (select count(*) from filtered),
    'totals', jsonb_build_object(
      'total_pendente', (select coalesce(sum(remaining),0) from filtered),
      'total_residuais', (select coalesce(sum(remaining),0) from filtered
        where amount_paid > 0 and amount_paid < amount)),
    'rows', coalesce((select jsonb_agg(row_to_json(f) order by f.due_date, f.id)
                        from (select * from filtered order by due_date, id
                               limit greatest(coalesce(p_limit, 1000), 0)
                              offset greatest(coalesce(p_offset, 0), 0)) f),
                     '[]'::jsonb))
  into v_result;
  return v_result;
end $fn$;
create or replace function public.app_cashflow_home(
  p_environment text, p_organization_id uuid,
  p_hoje date default current_date)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $function$
declare v_result jsonb;
begin
  if public._tenant_claim_organization_id() is null
     or p_organization_id is distinct from public._tenant_claim_organization_id()
     or p_environment is distinct from public._rls_environment() then
    return jsonb_build_object('success', false, 'error', 'Escopo divergente da sessão.');
  end if;
  if not public.user_can('cashflow.read') then
    return jsonb_build_object('success', false, 'error', 'Sem permissão para o fluxo de caixa.');
  end if;
  select jsonb_build_object(
    'success', true,
    'saldo_total', coalesce((
      select sum(coalesce(current_balance, 0)) from public.bank_accounts
       where environment = p_environment
         and organization_id = p_organization_id), 0),
    'receitas_previstas_30d', coalesce((
      select sum(greatest(0, coalesce(i.amount, 0)
                             - coalesce(i."amountPaid", 0)))
        from public.installments i
        left join public.contracts c on c.id = i.contract_id
       where i.environment = p_environment
         and i.organization_id = p_organization_id
         and i.type = 'income'
         and i.status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada',
                          'Estornado')
         and coalesce(c.status, '') <> 'Cancelado'
         and i."dueDate" >= p_hoje
         and i."dueDate" <= p_hoje + 30), 0),
    'saidas_previstas_30d', 0,
    'serie_30d', '[]'::jsonb)
  into v_result;
  return v_result;
end;
$function$;
create or replace function public.app_salvar_contrato_v2(
  p_contract_id bigint, p_contract jsonb, p_installments jsonb,
  p_disease_ids bigint[], p_idempotency_key text,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_hash text; v_existing record;
  v_contract public.contracts%rowtype;
  v_inst jsonb; v_row public.installments%rowtype;
  v_contract_id bigint; v_received numeric := 0; v_result jsonb;
  v_payload_ids bigint[] := '{}';
begin
  if public._tenant_claim_organization_id() is null
     or p_organization_id is distinct from public._tenant_claim_organization_id()
     or p_environment is distinct from public._rls_environment() then
    return jsonb_build_object('success', false, 'error', 'Escopo divergente da sessão.');
  end if;
  if coalesce(p_idempotency_key, '') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.'); end if;
  for v_inst in select * from jsonb_array_elements(p_installments) loop
    if v_inst->>'id' is not null then
      v_payload_ids := v_payload_ids || (v_inst->>'id')::bigint;
    end if;
  end loop;
  v_hash := md5(p_contract::text || '|' || p_installments::text || '|'
                || coalesce(p_disease_ids::text, ''));
  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text
    || '|salvar_contrato|' || p_idempotency_key, 0));
  select * into v_existing from public.app_idempotency_keys
   where environment = p_environment
     and organization_id = p_organization_id
     and operation = 'salvar_contrato'
     and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash <> v_hash then
      return jsonb_build_object('success', false,
        'error', 'Esta operação já foi enviada com dados diferentes.');
    end if;
    return v_existing.result || jsonb_build_object('replayed', true);
  end if;
  v_contract := jsonb_populate_record(null::public.contracts, p_contract);
  if p_contract_id is null then
    insert into public.contracts
      (status, "contractValue", "amountReceived", "amountReceivable",
       environment, organization_id, client_id, "processNumber")
    values (coalesce(v_contract.status, 'Aberto'),
            coalesce(v_contract."contractValue", 0), 0,
            coalesce(v_contract."contractValue", 0),
            p_environment, p_organization_id, v_contract.client_id,
            v_contract."processNumber")
    returning id into v_contract_id;
  else
    v_contract_id := p_contract_id;
    select coalesce(sum("amountPaid"),0) into v_received
      from public.installments
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and coalesce(kind,'honorarios') = 'honorarios'
       and coalesce(is_excess,false) = false
       and status not in ('Reabsorvida','Cancelada');
    update public.contracts c set
      status = coalesce(v_contract.status, c.status),
      "contractValue" = coalesce(v_contract."contractValue",
                                  c."contractValue"),
      "amountReceived" = v_received,
      "amountReceivable" = greatest(
        coalesce(v_contract."contractValue", c."contractValue", 0)
        - v_received, 0)
     where c.id = p_contract_id and c.environment = p_environment
       and c.organization_id = p_organization_id;
    if not found then
      return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.');
    end if;
    delete from public.installments
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and coalesce(kind,'honorarios') = 'honorarios'
       and coalesce("amountPaid",0) <= 0.005 and status = 'Aberto'
       and not (id = any(v_payload_ids));
  end if;
  for v_inst in select * from jsonb_array_elements(p_installments) loop
    v_row := jsonb_populate_record(null::public.installments, v_inst);
    if v_row.id is not null and p_contract_id is not null then
      update public.installments i set
        "installmentNumber" = v_row."installmentNumber",
        "dueDate" = v_row."dueDate", amount = v_row.amount,
        "amountPaid" = v_row."amountPaid", status = v_row.status,
        kind = coalesce(nullif(v_row.kind,''), 'honorarios'),
        gps_guide_id = v_row.gps_guide_id
       where i.id = v_row.id and i.contract_id = v_contract_id
         and i.environment = p_environment
         and i.organization_id = p_organization_id;
      if not found then
        raise exception 'Parcela % fora deste contrato/escopo.', v_row.id;
      end if;
    else
      insert into public.installments
        (contract_id, "installmentNumber", "dueDate", amount,
         "amountPaid", status, environment, organization_id, kind, type,
         is_excess, parent_installment_id, installment_path, expense_id)
      values (v_contract_id, v_row."installmentNumber", v_row."dueDate",
              v_row.amount, coalesce(v_row."amountPaid",0),
              coalesce(v_row.status,'Aberto'), p_environment,
              p_organization_id,
              coalesce(nullif(v_row.kind,''),'honorarios'), 'income',
              coalesce(v_row.is_excess,false),
              v_row.parent_installment_id, v_row.installment_path,
              v_row.expense_id);
    end if;
  end loop;
  v_result := jsonb_build_object('success', true, 'contract_id', v_contract_id, 'replayed', false);
  insert into public.app_idempotency_keys
    (environment, organization_id, operation, idempotency_key,
     payload_hash, result)
  values (p_environment, p_organization_id, 'salvar_contrato',
          p_idempotency_key, v_hash, v_result);
  return v_result;
end $fn$;
-- View antiga com dinheiro numeric(12,2) (banco vivo: paid_amount
-- numeric(12,2) confirmado no 42P16); casts exatos em todas.
create view public.contract_receivables_summary as
select c.id::bigint as contract_id, cl.name::text as client_name,
       c."processNumber"::text as "processNumber",
       c."contractValue"::numeric(12,2) as contract_value,
       coalesce(sum(i."amountPaid"), 0)::numeric(12,2) as amount_received,
       coalesce(sum(greatest(coalesce(i.amount,0)
                             - coalesce(i."amountPaid",0), 0))
                      filter (where i.status in
                        ('Aberto','Parcial','Atrasada','Prorrogada',
                         'Estornado')), 0)::numeric(12,2)
         as amount_to_receive,
       min(i."dueDate") filter (
         where i.status in ('Aberto','Parcial','Atrasada','Prorrogada',
                            'Estornado'))::date as next_due_date,
       c.status::text as contract_status,
       c.environment::text as environment,
       coalesce(sum(case
         when i."dueDate" < current_date
          and i.status in ('Aberto','Parcial','Atrasada','Prorrogada',
                           'Estornado')
         then greatest(coalesce(i.amount,0)
                       - coalesce(i."amountPaid",0), 0)
         else 0 end), 0)::numeric(12,2) as overdue_amount,
       count(*) filter (
         where i."dueDate" < current_date
           and i.status in ('Aberto','Parcial','Atrasada','Prorrogada',
                            'Estornado'))::integer as overdue_installments,
       (coalesce(sum(case
         when i."dueDate" < current_date
          and i.status in ('Aberto','Parcial','Atrasada','Prorrogada',
                           'Estornado')
         then greatest(coalesce(i.amount,0)
                       - coalesce(i."amountPaid",0), 0)
         else 0 end), 0) > 0)::boolean as is_overdue,
       c.organization_id::uuid as organization_id
  from public.contracts c
  left join public.clients cl on cl.id = c.client_id
   and cl.environment = c.environment
   and cl.organization_id = c.organization_id
  left join public.installments i on i.contract_id = c.id
   and i.environment = c.environment
   and i.organization_id = c.organization_id
 group by c.id, cl.name, c."processNumber", c.status,
          c."contractValue", c.environment, c.organization_id;
-- Legadas financeiras vivas sem organização (assinaturas do VERIFY
-- real): summary conta/categoria bigint, chart sem organization.
create function public.get_financial_summary(
  p_start_date date, p_end_date date, p_account_id bigint,
  p_category_id bigint, p_environment text)
returns table (transaction_type text, total_amount numeric)
language sql stable as $fn$
  select type, coalesce(sum(amount), 0)
    from public.financial_transactions
   where environment = p_environment
     and (p_start_date is null or date >= p_start_date)
     and (p_end_date is null or date <= p_end_date)
     and (p_account_id is null or account_id = p_account_id)
     and (p_category_id is null or category_id = p_category_id)
   group by type
$fn$;
create function public.get_financial_chart_data(
  p_start_date date, p_end_date date, p_type text,
  p_environment text)
returns table (category_name text, total_amount numeric)
language sql stable as $fn$
  select coalesce(c.name, 'Sem categoria'), coalesce(sum(t.amount), 0)
    from public.financial_transactions t
    left join public.financial_categories c
      on c.id = t.category_id and c.environment = t.environment
     and c.organization_id = t.organization_id
   where t.environment = p_environment and t.type = p_type
     and (p_start_date is null or t.date >= p_start_date)
     and (p_end_date is null or t.date <= p_end_date)
   group by coalesce(c.name, 'Sem categoria')
$fn$;
grant execute on function public.get_financial_summary(
  date, date, bigint, bigint, text) to authenticated;
grant execute on function public.get_financial_chart_data(
  date, date, text, text) to authenticated;
create or replace view public.vw_cash_flow_forecast
with (security_invoker = true) as
select i.id::bigint as installment_id,
       i.contract_id::bigint as contract_id,
       i."dueDate"::date as due_date,
       i.amount::numeric(12,2) as amount,
       coalesce(i."amountPaid", 0)::numeric(12,2) as paid_amount,
       i.status::text as status,
       greatest(i.amount - coalesce(i."amountPaid", 0), 0)::numeric
         as expected_amount,
       i.environment::text as environment,
       i.organization_id::uuid as organization_id
  from public.installments i
  join public.contracts c on c.id = i.contract_id
   and c.environment = i.environment
   and c.organization_id = i.organization_id
 where i.status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada',
                    'Estornado')
   and c.status is distinct from 'Cancelado'
   and coalesce(i.is_excess, false) = false;
`


async function makeDb(extra = '') {
  const db = new PGliteCtor()
  await db.exec(SCHEMA)
  await db.exec(oldEstornar)
  await db.exec(oldReceber)
  await db.exec(INTEGRACAO)
  if (extra) await db.exec(extra)
  await db.query(
    `select set_config('app.org', $1, false),
            set_config('app.env', 'test', false),
            set_config('app.can', 'true', false)`, [ORG])
  return db
}

const rows = async (db: any, sql: string) => (await db.query(sql)).rows
const one = async (db: any, sql: string) => (await rows(db, sql))[0]
const num = (v: any) => Number(v)

async function receber(db: any, id: number, amount: number, key: string,
                       account = 1, category = 1) {
  const r = await one(db, `select public.app_receber_parcela_v2(
    ${id}, ${amount}, '2026-12-17', 'Recebimento teste', ${account},
    ${category}, 'pix', 1, 0, 0, '${key}', 'test', '${ORG}') as r`)
  return r.r
}

async function estornar(db: any, paymentId: string, key: string,
                        collapse = true) {
  const r = await one(db, `select public.app_estornar_pagamento_v2(
    '${paymentId}', 'Erro de lançamento', ${collapse}, 1, '${key}',
    'test', '${ORG}') as r`)
  return r.r
}

async function decisivo(db: any) {
  const results = await db.exec(verify)
  return results[results.length - 1].rows[0].resultado_decisivo
}

describe.skipIf(!PGliteCtor)('restauração modelo residual — Postgres descartável', () => {
  let db: any
  let dbRollback: any
  let dbAbort: any
  let dbGuard: any
  let payMae: string
  let payFilha: string
  let folha11: number
  let folha111: number
  let folhaRenascida: number

  beforeAll(async () => {
    db = await makeDb(EXTRA)
  }, 60000)

  afterAll(async () => {
    await db?.close()
    await dbRollback?.close()
    await dbAbort?.close()
    await dbGuard?.close()
  })

  it('VERIFY antes: pronto, censo de produção e marcadores antigos', async () => {
    const d = await decisivo(db)
    expect(d.pronto_para_forward).toBe(true)
    expect(d.ja_aplicado).toBe(false)
    expect(d.tipos_ok).toBe(true)
    expect(d.marcadores.receber_tem_filha).toBe(true)
    expect(d.marcadores.estornar_tem_descendentes).toBe(true)
    expect(d.marcadores.receber_residual).toBe(false)
    expect(d.marcadores.receber_saldo_na_mae).toBe(false)
    expect(d.estado_144.exato_antes_do_saneamento).toBe(true)
    expect(d.estado_144.saneado_em_arvore).toBe(false)
    expect(num(d.estado_144.pagamentos_liquidos)).toBe(1178.31)
    expect(d.estado_144.caixa_1390_1394_1395_ok).toBe(true)
    expect(d.censo_producao).toHaveLength(1)
    const censo = d.censo_producao[0]
    expect(censo.organization_id).toBe(ORG2)
    expect(num(censo.filhas_residuais_ativas)).toBe(3)
    expect(num(censo.contratos_com_arvore)).toBe(2)
    expect(num(censo.soma_saldo_filhas)).toBe(3250)
    expect(num(censo.maes_parcial_com_filha_ativa)).toBe(1)
    expect(num(censo.saldo_duplicado_nas_maes_parcial)).toBe(600)
    expect(num(censo.maes_com_irmas_ativas)).toBe(1)
    expect(num(censo.filhas_irmas_ativas)).toBe(2)
    expect(num(censo.pagamentos_em_mae_nao_folha)).toBe(1)
    expect(num(censo.soma_pagamentos_em_mae_nao_folha)).toBe(400)
    // Integração antes: gerações conhecidas, sem marcador residual;
    // view summary diverge do cálculo por folhas (mãe duplicada).
    expect(d.integracao.salvar_existe).toBe(true)
    expect(d.integracao.salvar_populate).toBe(true)
    expect(d.integracao.salvar_residual).toBe(false)
    expect(d.integracao.report_conhecido).toBe(true)
    expect(d.integracao.report_residual).toBe(false)
    expect(d.integracao.cashflow_conhecido).toBe(true)
    expect(d.integracao.view_forecast_existe).toBe(true)
    expect(d.integracao.view_forecast_folhas).toBe(false)
    expect(d.integracao.view_summary.existe).toBe(true)
    expect(d.integracao.view_summary.definicao_versionada).toBe(true)
    expect(d.integracao.view_summary.colunas_exatas).toBe(true)
    expect(d.integracao.view_summary.folhas).toBe(false)
    expect(d.integracao.view_summary.correcao)
      .toBe('recriar_no_forward_colunas_exatas_folhas')
    expect(num(d.integracao.view_summary.contratos_divergentes))
      .toBeGreaterThan(0)
    expect(num(d.integracao.view_summary.soma_vencido_view))
      .toBeGreaterThan(num(d.integracao.view_summary.soma_vencido_folhas))
    expect(d.integracao.paginacao_contratos_por_escopo.length)
      .toBeGreaterThan(0)
    // Legadas vivas sem organização: substituíveis, pronto continua.
    expect(d.integracao.financial_summary_existe).toBe(false)
    expect(d.integracao.financial_chart_existe).toBe(false)
    expect(d.integracao.financial_summary_legada_existe).toBe(true)
    expect(d.integracao.financial_chart_legada_existe).toBe(true)
    expect(d.integracao.financial_legadas_substituiveis).toBe(true)
    expect(num(d.integracao.financial_sobrecargas_total)).toBe(2)
    expect(d.integracao.financial_sobrecargas_divergentes).toEqual([])
  }, 60000)

  it('FORWARD saneia o 144 em árvore sem tocar valores/caixa/GPS e é idempotente', async () => {
    const caixaAntes = await rows(db,
      `select * from public.financial_transactions order by id`)
    await db.exec(forward)
    const contrato = await one(db,
      `select * from public.contracts where id = 144`)
    expect(num(contrato.amountReceived)).toBe(1178.31)
    expect(num(contrato.amountReceivable)).toBe(2000)
    expect(contrato.status).toBe('Parcial')
    const parcelas = await rows(db,
      `select * from public.installments where contract_id = 144 order by id`)
    const porId = Object.fromEntries(parcelas.map((p: any) => [num(p.id), p]))
    expect(porId[281].status).toBe('Quitado')
    expect(num(porId[281].amountPaid)).toBe(500)
    expect(porId[281].parent_installment_id).toBeNull()
    expect(porId[281].installment_path).toBeNull()
    expect(porId[282].status).toBe('Quitado')
    expect(num(porId[282].amountPaid)).toBe(178.31)
    expect(num(porId[282].gps_guide_id)).toBe(1)
    expect(porId[286].status).toBe('Quitado')
    expect(num(porId[286].amountPaid)).toBe(500)
    expect(num(porId[286].parent_installment_id)).toBe(281)
    expect(porId[286].installment_path).toBe('1.1')
    expect(porId[287].status).toBe('Aberto')
    expect(num(porId[287].amount)).toBe(2000)
    expect(num(porId[287].amountPaid)).toBe(0)
    expect(num(porId[287].parent_installment_id)).toBe(286)
    expect(porId[287].installment_path).toBe('1.1.1')
    const pagamentos = await rows(db,
      `select id, installment_id, amount from public.payments
        where installment_id in (281, 282, 286, 287) order by amount desc, id`)
    const vinculo = Object.fromEntries(
      pagamentos.map((p: any) => [p.id, num(p.installment_id)]))
    expect(vinculo[PAY1]).toBe(281)
    expect(vinculo[PAY2]).toBe(286)
    const caixaDepois = await rows(db,
      `select * from public.financial_transactions order by id`)
    expect(caixaDepois).toEqual(caixaAntes)
    // Produção não foi saneada.
    const prod = await one(db,
      `select count(*) as qtd from public.installments
        where environment = 'production' and status = 'Parcial'
          and parent_installment_id is null`)
    expect(num(prod.qtd)).toBe(1)

    const meta1 = await one(db,
      `select dados ->> 'aplicado_em' as aplicado_em
         from public._restauracao_modelo_residual_backup_20261217
        where objeto = 'meta'`)
    await db.exec(forward)
    const meta2 = await one(db,
      `select dados ->> 'aplicado_em' as aplicado_em
         from public._restauracao_modelo_residual_backup_20261217
        where objeto = 'meta'`)
    expect(meta2.aplicado_em).toBe(meta1.aplicado_em)

    const d = await decisivo(db)
    expect(d.ja_aplicado).toBe(true)
    expect(d.estado_144.saneado_em_arvore).toBe(true)
    expect(d.marcadores.receber_residual).toBe(true)
    expect(d.marcadores.estornar_residual).toBe(true)
    expect(d.integracao.salvar_residual).toBe(true)
    expect(d.integracao.report_residual).toBe(true)
    expect(d.integracao.cashflow_residual).toBe(true)
    expect(d.integracao.view_forecast_folhas).toBe(true)
    expect(d.integracao.view_tipos_ok).toBe(true)
    expect(d.integracao.view_forecast_tipos)
      .toContain('paid_amount:numeric(12,2)')
    expect(d.integracao.view_summary_tipos)
      .toContain('amount_to_receive:numeric(12,2)')
    expect(num(d.integracao.indices_residual)).toBe(3)
    // View summary recriada por folhas, sem divergência; legadas fora.
    expect(d.integracao.view_summary.correcao)
      .toBe('recriada_folhas_colunas_exatas')
    expect(d.integracao.view_summary.colunas_exatas).toBe(true)
    expect(d.integracao.view_summary.folhas).toBe(true)
    expect(num(d.integracao.view_summary.contratos_divergentes)).toBe(0)
    expect(d.integracao.financial_summary_residual).toBe(true)
    expect(d.integracao.financial_chart_residual).toBe(true)
    expect(d.integracao.financial_summary_legada_existe).toBe(false)
    expect(d.integracao.financial_chart_legada_existe).toBe(false)
    expect(num(d.integracao.financial_sobrecargas_total)).toBe(2)
    const summary144 = await one(db,
      `select * from public.contract_receivables_summary
        where contract_id = 144 and environment = 'test'
          and organization_id = '${ORG}'`)
    expect(num(summary144.contract_value)).toBe(3178.31)
    expect(num(summary144.amount_received)).toBe(1178.31)
    expect(num(summary144.amount_to_receive)).toBe(2000)
    expect(summary144.contract_status).toBe('Parcial')
    expect(num(summary144.overdue_amount)).toBe(0)
    expect(summary144.is_overdue).toBe(false)
  }, 60000)

  it('dois parciais: 1 fecha e nasce 1.1; 1.1 fecha e nasce 1.1.1; mãe recusada', async () => {
    const r1 = await receber(db, 1001, 500, 'r1')
    expect(r1.success).toBe(true)
    payMae = r1.payment_id
    folha11 = num(r1.child_installment_id)
    expect(r1.child_installment_path).toBe('1.1')
    expect(num(r1.leaf_installment_id)).toBe(folha11)
    expect(num(r1.balance)).toBe(2500)
    expect(r1.installment_status).toBe('Quitado')
    expect(num(r1.amount_paid)).toBe(500)
    expect(num(r1.contract_totals.por_tipo.honorarios.received)).toBe(500)
    expect(num(r1.contract_totals.por_tipo.honorarios.receivable)).toBe(2500)
    expect(num(r1.contract_totals.por_tipo.gps.receivable)).toBe(178.31)
    expect(num(r1.contract_totals.por_tipo.despesas.receivable)).toBe(50)
    expect(num(r1.new_received)).toBe(500)
    expect(num(r1.new_receivable)).toBe(2728.31)
    expect(r1.new_status).toBe('Parcial')
    expect(num(r1.totals.honorarios)).toBe(500)
    expect(num(r1.totals.a_receber)).toBe(2728.31)
    const mae = await one(db, `select * from public.installments where id = 1001`)
    expect(mae.status).toBe('Quitado')
    expect(num(mae.amountPaid)).toBe(500)
    const filha = await one(db,
      `select * from public.installments where id = ${folha11}`)
    expect(filha.status).toBe('Aberto')
    expect(num(filha.amount)).toBe(2500)
    expect(num(filha.amountPaid)).toBe(0)
    expect(num(filha.parent_installment_id)).toBe(1001)
    expect(num(filha.installmentNumber)).toBe(4)
    expect(filha.dueDate).toEqual(mae.dueDate)

    // Replay idempotente: mesmo resultado, nada grava de novo.
    const replay = await receber(db, 1001, 500, 'r1')
    expect(replay.replayed).toBe(true)
    expect(replay.payment_id).toBe(payMae)
    expect(num(replay.child_installment_id)).toBe(folha11)

    // Mãe fechada/desdobrada não recebe: aponta a folha, sem irmã 1.2.
    const naMae = await receber(db, 1001, 500, 'r-mae')
    expect(naMae.success).toBe(false)
    expect(naMae.error).toContain('saldo está na parcela 1.1')
    expect(naMae.error).toContain('receba nela')

    const r2 = await receber(db, folha11, 500, 'r2', 2, 2)
    expect(r2.success).toBe(true)
    payFilha = r2.payment_id
    folha111 = num(r2.child_installment_id)
    expect(r2.child_installment_path).toBe('1.1.1')
    expect(num(r2.balance)).toBe(2000)
    expect(num(r2.contract_totals.por_tipo.honorarios.received)).toBe(1000)
    expect(num(r2.contract_totals.por_tipo.honorarios.receivable)).toBe(2000)
    expect(num(r2.new_received)).toBe(1000)
    expect(num(r2.new_receivable)).toBe(2228.31)
    const no11 = await one(db,
      `select * from public.installments where id = ${folha11}`)
    expect(no11.status).toBe('Quitado')
    expect(num(no11.amountPaid)).toBe(500)
    const no111 = await one(db,
      `select * from public.installments where id = ${folha111}`)
    expect(no111.status).toBe('Aberto')
    expect(num(no111.amount)).toBe(2000)
    expect(num(no111.parent_installment_id)).toBe(folha11)
    expect(num(no111.installmentNumber)).toBe(5)

    // Nem a raiz nem a 1.1 recebem de novo; só a folha 1.1.1.
    const naRaiz = await receber(db, 1001, 100, 'r-raiz')
    expect(naRaiz.success).toBe(false)
    expect(naRaiz.error).toContain('parcela 1.1.1')
    const na11 = await receber(db, folha11, 100, 'r-11')
    expect(na11.success).toBe(false)
    expect(na11.error).toContain('parcela 1.1.1')
    const qtd = await one(db,
      `select count(*) as qtd from public.installments where contract_id = 200`)
    expect(num(qtd.qtd)).toBe(5)
    const irmas = await one(db,
      `select count(*) as qtd from public.installments
        where contract_id = 200 and installment_path = '1.2'`)
    expect(num(irmas.qtd)).toBe(0)
  }, 60000)

  it('estorno colapso nível a nível, conta original, até a raiz dever o cheio', async () => {
    // Nível de baixo com pagamento barra o estorno da raiz.
    const barrado = await estornar(db, payMae, 'e-raiz-cedo')
    expect(barrado.success).toBe(false)
    expect(barrado.error).toContain('parcela 1.1 tem pagamento')
    // Sem colapso, descendente ativo recusa (compatibilidade legada).
    const semColapso = await estornar(db, payFilha, 'e-sem-colapso', false)
    expect(semColapso.success).toBe(false)
    expect(semColapso.error).toContain('Desfazer desdobramento')

    const e1 = await estornar(db, payFilha, 'e1')
    expect(e1.success).toBe(true)
    expect(num(e1.collapsed_count)).toBe(1)
    expect(e1.reabsorbed_installment_ids.map(num)).toEqual([folha111])
    expect(num(e1.amount_paid)).toBe(0)
    expect(e1.installment_status).toBe('Estornado')
    expect(num(e1.balance)).toBe(2500)
    expect(num(e1.account_id)).toBe(2)
    expect(num(e1.new_received)).toBe(500)
    expect(num(e1.new_receivable)).toBe(2728.31)
    const no11 = await one(db,
      `select * from public.installments where id = ${folha11}`)
    expect(no11.status).toBe('Estornado')
    expect(num(no11.amount)).toBe(2500)
    expect(num(no11.amountPaid)).toBe(0)
    const reabsorvida = await one(db,
      `select * from public.installments where id = ${folha111}`)
    expect(reabsorvida.status).toBe('Reabsorvida')
    expect(num(reabsorvida.amount)).toBe(0)
    expect(num(reabsorvida.amountPaid)).toBe(0)
    expect(reabsorvida.parent_installment_id).toBeNull()
    expect(reabsorvida.installment_path).toBeNull()
    const reversao = await one(db,
      `select * from public.payments where id = '${e1.reversal_payment_id}'`)
    expect(reversao.type).toBe('reversal')
    expect(reversao.reverses_payment_id).toBe(payFilha)
    expect(num(reversao.account_id)).toBe(2)
    const caixa = await one(db,
      `select * from public.financial_transactions
        where reverses_payment_id = '${payFilha}'`)
    expect(caixa.type).toBe('expense')
    expect(num(caixa.amount)).toBe(500)
    expect(num(caixa.account_id)).toBe(2)

    // Replay do estorno (mesmo com p_collapse diferente no envio).
    const replay = await estornar(db, payFilha, 'e1', false)
    expect(replay.replayed).toBe(true)
    expect(replay.reversal_payment_id).toBe(e1.reversal_payment_id)

    // Agora a raiz: reabsorve a 1.1 estornada e volta a dever 3000.
    const e2 = await estornar(db, payMae, 'e2')
    expect(e2.success).toBe(true)
    expect(num(e2.collapsed_count)).toBe(1)
    expect(e2.reabsorbed_installment_ids.map(num)).toEqual([folha11])
    expect(e2.installment_status).toBe('Estornado')
    expect(num(e2.balance)).toBe(3000)
    expect(num(e2.new_received)).toBe(0)
    expect(num(e2.new_receivable)).toBe(3228.31)
    expect(e2.new_status).toBe('Aberto')
    const raiz = await one(db, `select * from public.installments where id = 1001`)
    expect(raiz.status).toBe('Estornado')
    expect(num(raiz.amountPaid)).toBe(0)

    // Folha estornada recebe de novo e a árvore renasce em 1.1.
    const r3 = await receber(db, 1001, 500, 'r3')
    expect(r3.success).toBe(true)
    folhaRenascida = num(r3.child_installment_id)
    expect(r3.child_installment_path).toBe('1.1')
    expect(num(r3.balance)).toBe(2500)
    expect(num(r3.new_received)).toBe(500)
  }, 60000)

  it('excedente fora da árvore/comissão/totais e estorno dele na conta original', async () => {
    const r = await receber(db, 1101, 1200, 'r-exc', 2, 1)
    expect(r.success).toBe(true)
    expect(num(r.applied_amount)).toBe(1000)
    expect(num(r.excess_amount)).toBe(200)
    expect(r.child_installment_id).toBeNull()
    expect(num(r.new_received)).toBe(1000)
    expect(num(r.new_receivable)).toBe(0)
    expect(num(r.totals.excedente)).toBe(200)
    expect(r.new_status).toBe('Quitado')
    const exc = await one(db,
      `select * from public.installments where id = ${r.excess_installment_id}`)
    expect(exc.status).toBe('Quitado')
    expect(exc.kind).toBe('excedente')
    expect(exc.is_excess).toBe(true)
    expect(exc.excess_of_payment_id).toBe(r.payment_id)
    expect(exc.parent_installment_id).toBeNull()
    expect(exc.installment_path).toBeNull()
    const naExc = await receber(db, num(r.excess_installment_id), 10, 'r-exc-2')
    expect(naExc.success).toBe(false)
    expect(naExc.error).toContain('excedente')

    const e = await estornar(db, r.payment_id, 'e-exc')
    expect(e.success).toBe(true)
    expect(num(e.excess_amount)).toBe(200)
    expect(num(e.applied_amount)).toBe(1000)
    expect(num(e.collapsed_count)).toBe(0)
    expect(e.installment_status).toBe('Estornado')
    expect(num(e.balance)).toBe(1000)
    expect(num(e.new_received)).toBe(0)
    expect(num(e.new_receivable)).toBe(1000)
    expect(num(e.totals.excedente)).toBe(0)
    const excDepois = await one(db,
      `select * from public.installments where id = ${r.excess_installment_id}`)
    expect(excDepois.status).toBe('Cancelada')
    expect(num(excDepois.amountPaid)).toBe(0)
    const caixa = await one(db,
      `select * from public.financial_transactions
        where reverses_payment_id = '${r.payment_id}'`)
    expect(caixa.type).toBe('expense')
    expect(num(caixa.amount)).toBe(1200)
    expect(num(caixa.account_id)).toBe(2)
  }, 60000)

  it('GPS e despesa financiada: filha herda tipo/guia/despesa e totais separam', async () => {
    const rGps = await receber(db, 1201, 100, 'r-gps')
    expect(rGps.success).toBe(true)
    expect(rGps.child_installment_path).toBe('1.1')
    const filhaGps = await one(db,
      `select * from public.installments where id = ${rGps.child_installment_id}`)
    expect(filhaGps.kind).toBe('gps_reembolso')
    expect(num(filhaGps.gps_guide_id)).toBe(9)
    expect(num(filhaGps.amount)).toBe(200)
    expect(num(rGps.contract_totals.por_tipo.gps.received)).toBe(100)
    expect(num(rGps.contract_totals.por_tipo.gps.receivable)).toBe(200)
    expect(num(rGps.contract_totals.por_tipo.honorarios.received)).toBe(0)

    const rDesp = await receber(db, 1202, 50, 'r-desp')
    expect(rDesp.success).toBe(true)
    const filhaDesp = await one(db,
      `select * from public.installments where id = ${rDesp.child_installment_id}`)
    expect(num(filhaDesp.expense_id)).toBe(888)
    expect(num(filhaDesp.amount)).toBe(150)
    expect(num(rDesp.contract_totals.por_tipo.despesas.received)).toBe(50)
    expect(num(rDesp.contract_totals.por_tipo.despesas.receivable)).toBe(150)
    expect(num(rDesp.new_received)).toBe(150)
    expect(num(rDesp.new_receivable)).toBe(350)

    const rFolha = await receber(db, num(rGps.child_installment_id), 200, 'r-gps-folha')
    expect(rFolha.success).toBe(true)
    expect(rFolha.child_installment_id).toBeNull()
    expect(num(rFolha.contract_totals.por_tipo.gps.received)).toBe(300)
    expect(num(rFolha.contract_totals.por_tipo.gps.receivable)).toBe(0)
  }, 60000)

  it('guardas: insuficiente, cancelado, reabsorvida/cancelada, conta fora, Prorrogada', async () => {
    const insuficiente = await estornar(
      db, '55555555-5555-5555-5555-555555555555', 'e-insuficiente')
    expect(insuficiente.success).toBe(false)
    expect(insuficiente.error).toContain('menor que o valor aplicado')

    const cancelado = await receber(db, 1401, 100, 'r-cancelado')
    expect(cancelado.success).toBe(false)
    expect(cancelado.error).toContain('Contrato cancelado')

    const reabsorvida = await receber(db, folha111, 100, 'r-reabsorvida')
    expect(reabsorvida.success).toBe(false)
    expect(reabsorvida.error).toContain('reabsorvida')

    const cancelada = await receber(db, 1602, 100, 'r-cancelada')
    expect(cancelada.success).toBe(false)
    expect(cancelada.error).toContain('cancelada')

    const contaFora = await receber(db, 287, 100, 'r-conta-fora', 3, 1)
    expect(contaFora.success).toBe(false)
    expect(contaFora.error).toContain('Conta fora')

    const prorrogada = await receber(db, 1601, 300, 'r-prorrogada')
    expect(prorrogada.success).toBe(true)
    expect(prorrogada.child_installment_path).toBe('1.1')
    expect(num(prorrogada.balance)).toBe(500)
  }, 60000)

  it('Pro Bono e Cancelado preservados pelo helper de totais', async () => {
    const r = await receber(db, 1501, 500, 'r-probono')
    expect(r.success).toBe(true)
    expect(r.new_status).toBe('Pro Bono')
    expect(num(r.new_received)).toBe(500)
    expect(num(r.new_receivable)).toBe(0)
    const contrato = await one(db, `select * from public.contracts where id = 205`)
    expect(contrato.status).toBe('Pro Bono')

    const helper = await one(db,
      `select public._app_recalcular_totais_contrato(204, 'test', '${ORG}') as r`)
    expect(helper.r.status).toBe('Cancelado')
  }, 60000)

  it('integração relatório/cashflow/view: só folhas, path/pai/excedente, paginação', async () => {
    const rel = await one(db, `select public.app_report_a_receber(
      'test', '${ORG}', null, null, true, 'PROC-207', '', 'all', 1000, 0) as r`)
    expect(rel.r.success).toBe(true)
    // Mãe Parcial duplicada fora; só as folhas 1.1/1.2 somam 750.
    expect(num(rel.r.total_count)).toBe(2)
    expect(num(rel.r.totals.total_pendente)).toBe(750)
    expect(num(rel.r.totals.total_residuais)).toBe(750)
    expect(rel.r.rows.map((x: any) => x.installment_path))
      .toEqual(['1.1', '1.2'])
    expect(rel.r.rows.map((x: any) => num(x.parent_installment_id)))
      .toEqual([1701, 1701])
    expect(rel.r.rows.map((x: any) => x.is_excess)).toEqual([false, false])
    // Paginação servidor depois do filtro de folha.
    const pagina = await one(db, `select public.app_report_a_receber(
      'test', '${ORG}', null, null, true, 'PROC-207', '', 'all', 1, 1) as r`)
    expect(num(pagina.r.total_count)).toBe(2)
    expect(pagina.r.rows).toHaveLength(1)
    expect(pagina.r.rows[0].installment_path).toBe('1.2')
    expect(num(pagina.r.totals.total_pendente)).toBe(750)

    // Cashflow previstas = soma das folhas na janela (oráculo SQL).
    const esperado = await one(db, `select coalesce(sum(
        greatest(0, coalesce(i.amount,0) - coalesce(i."amountPaid",0))),0)
        as total
      from public.installments i
      left join public.contracts c on c.id = i.contract_id
        and c.environment = 'test' and c.organization_id = '${ORG}'
     where i.environment = 'test' and i.organization_id = '${ORG}'
       and i.type = 'income'
       and i.status in ('Aberto','Aberta','Parcial','Atrasada','Atrasado',
                        'Prorrogada','Prorrogado','Estornado','Estornada')
       and coalesce(i.is_excess,false) = false
       and coalesce(i.kind,'honorarios') <> 'excedente'
       and not exists (select 1 from public.installments f
                        where f.parent_installment_id = i.id
                          and f.environment = 'test'
                          and f.organization_id = '${ORG}'
                          and coalesce(f.is_excess,false) = false
                          and coalesce(f.kind,'honorarios') <> 'excedente'
                          and f.status not in ('Reabsorvida','Reabsorvido',
                                               'Cancelada','Cancelado'))
       and coalesce(c.status,'') not in ('Cancelado','Cancelada')
       and i."dueDate" >= '2027-01-20' and i."dueDate" <= '2027-02-19'`)
    const cash = await one(db, `select public.app_cashflow_home(
      'test', '${ORG}', '2027-01-20') as r`)
    expect(cash.r.success).toBe(true)
    expect(num(cash.r.receitas_previstas_30d)).toBe(num(esperado.total))

    // View de previsão: mãe duplicada fora da soma.
    const view = await one(db, `select coalesce(sum(expected_amount),0)
        as total, count(*) as qtd
      from public.vw_cash_flow_forecast
     where environment = 'test' and organization_id = '${ORG}'
       and contract_id = 207`)
    expect(num(view.qtd)).toBe(2)
    expect(num(view.total)).toBe(750)
  }, 60000)

  it('integração salvar: árvore intacta passa, omitir/alterar/forjar é recusado', async () => {
    const linhas = await rows(db,
      `select * from public.installments
        where contract_id = 200
          and status not in ('Reabsorvida','Cancelada')
        order by id`)
    const payload = linhas.map((i: any) => ({
      id: num(i.id), installmentNumber: num(i.installmentNumber),
      dueDate: i.dueDate instanceof Date
        ? i.dueDate.toISOString().slice(0, 10)
        : String(i.dueDate).slice(0, 10),
      amount: num(i.amount), amountPaid: num(i.amountPaid),
      status: i.status, kind: i.kind,
      ...(i.gps_guide_id != null
        ? { gps_guide_id: num(i.gps_guide_id) } : {}),
      ...(i.expense_id != null ? { expense_id: num(i.expense_id) } : {}),
      ...(i.parent_installment_id != null
        ? { parent_installment_id: num(i.parent_installment_id) } : {}),
      ...(i.installment_path
        ? { installment_path: i.installment_path } : {}),
      is_excess: Boolean(i.is_excess),
    }))
    const salvar = async (rowsPayload: any[], key: string) => {
      const r = await one(db, `select public.app_salvar_contrato_v2(
        200, '{"client_id":1,"status":"Parcial","contractValue":3000}'::jsonb,
        '${JSON.stringify(rowsPayload).replace(/'/g, "''")}'::jsonb,
        null, '${key}', 'test', '${ORG}') as r`)
      return r.r
    }
    const ok = await salvar(payload, 'salvar-arvore-ok')
    expect(ok.success).toBe(true)
    const folha = await one(db,
      `select * from public.installments where id = ${folhaRenascida}`)
    expect(num(folha.parent_installment_id)).toBe(1001)
    expect(folha.installment_path).toBe('1.1')
    expect(num(folha.amount)).toBe(2500)
    // Totais pelo helper de folhas: GPS/despesa não somem do contrato.
    const contrato = await one(db,
      `select * from public.contracts where id = 200`)
    expect(num(contrato.amountReceived)).toBe(500)
    expect(num(contrato.amountReceivable)).toBe(2728.31)

    const semFolha = payload.filter(
      (x: any) => x.id !== folhaRenascida)
    const omitida = await salvar(semFolha, 'salvar-sem-folha')
    expect(omitida.success).toBe(false)
    expect(omitida.error).toContain('árvore residual')

    const alterada = payload.map((x: any) =>
      x.id === folhaRenascida ? { ...x, amount: 2400 } : x)
    const mudou = await salvar(alterada, 'salvar-altera-folha')
    expect(mudou.success).toBe(false)
    expect(mudou.error).toContain('árvore residual')

    const forjada = [...payload, {
      installmentNumber: 99, dueDate: '2027-03-10', amount: 100,
      amountPaid: 0, status: 'Aberto', kind: 'honorarios',
      parent_installment_id: 1001, installment_path: '1.2',
    }]
    const forjou = await salvar(forjada, 'salvar-forja-residual')
    expect(forjou.success).toBe(false)
    expect(forjou.error).toContain('não nasce residual')
    const qtd = await one(db,
      `select count(*) as qtd from public.installments
        where contract_id = 200 and installment_path = '1.2'`)
    expect(num(qtd.qtd)).toBe(0)
  }, 60000)

  it('RPCs financeiras: resumo/gráfico escopados, filtros e permissão', async () => {
    await db.exec(`
      update public.financial_categories set name = 'Honorários' where id = 1;
      update public.financial_categories set name = 'Custas' where id = 2;
      insert into public.financial_transactions
        (id, date, amount, type, account_id, category_id, description,
         environment, organization_id) values
        (9001, '2026-12-15', 200, 'expense', 1, 2, 'Custa', 'test', '${ORG}'),
        (9002, '2026-12-15', 300, 'transfer', 1, 2, 'Transferência',
         'test', '${ORG}'),
        (9003, '2026-12-15', 9999, 'income', 3, 3, 'Produção',
         'production', '${ORG2}'),
        (9004, '2026-12-15', 70, 'income', 2, null, 'Sem categoria',
         'test', '${ORG}');`)
    const resumo = await rows(db, `select * from public.get_financial_summary(
      '1900-01-01', '2100-01-01', null, null, 'test', '${ORG}')
      order by transaction_type`)
    const oraculo = await rows(db, `select type as transaction_type,
        sum(amount) as total_amount
      from public.financial_transactions
     where environment = 'test' and organization_id = '${ORG}'
     group by type order by type`)
    expect(resumo.map((r: any) => [r.transaction_type, num(r.total_amount)]))
      .toEqual(oraculo.map((r: any) =>
        [r.transaction_type, num(r.total_amount)]))
    expect(resumo.find((r: any) => r.transaction_type === 'expense')
      .total_amount).toBeDefined()
    // Filtro conta/categoria como texto, igual à tela.
    const filtrado = await rows(db,
      `select * from public.get_financial_summary(
        '2026-12-15', '2026-12-15', '1', '2', 'test', '${ORG}')
       order by transaction_type`)
    expect(filtrado.map((r: any) =>
      [r.transaction_type, num(r.total_amount)]))
      .toEqual([['expense', 200], ['transfer', 300]])
    const grafico = await rows(db,
      `select * from public.get_financial_chart_data(
        '2026-12-15', '2026-12-15', 'income', 'test', '${ORG}')`)
    expect(grafico.map((r: any) => [r.category_name, num(r.total_amount)]))
      .toEqual([['Sem categoria', 70]])
    const graficoSaida = await rows(db,
      `select * from public.get_financial_chart_data(
        '2026-12-15', '2026-12-15', 'expense', 'test', '${ORG}')`)
    expect(graficoSaida.map((r: any) =>
      [r.category_name, num(r.total_amount)])).toEqual([['Custas', 200]])
    // Escopo divergente e sem permissão: erro, nunca zero fingido.
    await expect(rows(db, `select * from public.get_financial_summary(
      null::date, null::date, null::text, null::text,
      'production', '${ORG2}')`))
      .rejects.toThrow(/Escopo divergente/)
    await db.exec(`select set_config('app.can', 'false', false)`)
    await expect(rows(db, `select * from public.get_financial_chart_data(
      null::date, null::date, 'income', 'test', '${ORG}')`))
      .rejects.toThrow(/Sem permissão/)
    await db.exec(`select set_config('app.can', 'true', false)`)
  }, 60000)

  it('ROLLBACK restaura definições e o 144 duplicado; FORWARD reaplica', async () => {
    dbRollback = await makeDb()
    await dbRollback.exec(forward)
    await dbRollback.exec(rollback)
    const parcelas = await rows(dbRollback,
      `select * from public.installments where contract_id = 144 order by id`)
    const porId = Object.fromEntries(parcelas.map((p: any) => [num(p.id), p]))
    expect(porId[281].status).toBe('Parcial')
    expect(num(porId[281].amountPaid)).toBe(1000)
    expect(porId[286].status).toBe('Aberto')
    expect(num(porId[286].amountPaid)).toBe(0)
    expect(num(porId[286].parent_installment_id)).toBe(281)
    expect(porId[287].installment_path).toBe('1.2')
    expect(num(porId[287].parent_installment_id)).toBe(281)
    const pay2 = await one(dbRollback,
      `select installment_id from public.payments where id = '${PAY2}'`)
    expect(num(pay2.installment_id)).toBe(281)
    const contrato = await one(dbRollback,
      `select * from public.contracts where id = 144`)
    expect(num(contrato.amountReceived)).toBe(1178.31)
    expect(num(contrato.amountReceivable)).toBe(1821.69)
    expect(contrato.status).toBe('Parcial')
    const funcoes = await one(dbRollback, `select
      pg_get_functiondef(to_regprocedure('public.${SIG_RECEBER}'))
        like '%v_child_id%' as receber_antiga,
      pg_get_functiondef(to_regprocedure('public.${SIG_RECEBER}'))
        like '%restauracao-modelo-residual-20261217%' as receber_residual,
      pg_get_functiondef(to_regprocedure('public.${SIG_ESTORNAR}'))
        like '%v_descendants%' as estornar_antiga,
      to_regprocedure(
        'public._app_recalcular_totais_contrato(bigint,text,uuid)')
        is null as helper_removido`)
    expect(funcoes.receber_antiga).toBe(true)
    expect(funcoes.receber_residual).toBe(false)
    expect(funcoes.estornar_antiga).toBe(true)
    expect(funcoes.helper_removido).toBe(true)
    const integracao = await one(dbRollback, `select
      pg_get_functiondef(to_regprocedure(
        'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
        like '%restauracao-modelo-residual-20261217%' as salvar_residual,
      pg_get_functiondef(to_regprocedure(
        'public.app_report_a_receber(text,uuid,date,date,boolean,text,text,text,int,int)'))
        like '%restauracao-modelo-residual-20261217%' as report_residual,
      pg_get_functiondef(to_regprocedure(
        'public.app_cashflow_home(text,uuid,date)'))
        like '%restauracao-modelo-residual-20261217%' as cashflow_residual,
      pg_get_viewdef(to_regclass('public.vw_cash_flow_forecast'), true)
        like '%parent_installment_id%' as view_folhas,
      to_regclass('public.contract_receivables_summary') is not null
        as summary_intacta,
      pg_get_viewdef(to_regclass('public.contract_receivables_summary'), true)
        like '%parent_installment_id%' as summary_folhas`)
    expect(integracao.salvar_residual).toBe(false)
    expect(integracao.report_residual).toBe(false)
    expect(integracao.cashflow_residual).toBe(false)
    expect(integracao.view_folhas).toBe(false)
    expect(integracao.summary_intacta).toBe(true)
    expect(integracao.summary_folhas).toBe(false)
    const financeiras = await one(dbRollback, `select
      to_regprocedure('public.get_financial_summary(date,date,text,text,text,uuid)')
        is null as summary_escopada_removida,
      to_regprocedure('public.get_financial_chart_data(date,date,text,text,uuid)')
        is null as chart_escopada_removida,
      to_regprocedure('public.get_financial_summary(date,date,bigint,bigint,text)')
        is not null as summary_legada_restaurada,
      to_regprocedure('public.get_financial_chart_data(date,date,text,text)')
        is not null as chart_legada_restaurada,
      has_function_privilege('authenticated',
        'public.get_financial_summary(date,date,bigint,bigint,text)',
        'execute') as summary_legada_acl,
      has_function_privilege('authenticated',
        'public.get_financial_chart_data(date,date,text,text)',
        'execute') as chart_legada_acl`)
    expect(financeiras.summary_escopada_removida).toBe(true)
    expect(financeiras.chart_escopada_removida).toBe(true)
    expect(financeiras.summary_legada_restaurada).toBe(true)
    expect(financeiras.chart_legada_restaurada).toBe(true)
    expect(financeiras.summary_legada_acl).toBe(true)
    expect(financeiras.chart_legada_acl).toBe(true)

    await dbRollback.exec(forward)
    const saneado = await one(dbRollback,
      `select * from public.contracts where id = 144`)
    expect(num(saneado.amountReceivable)).toBe(2000)
    await dbRollback.exec(rollback)
    const restaurado = await one(dbRollback,
      `select * from public.contracts where id = 144`)
    expect(num(restaurado.amountReceivable)).toBe(1821.69)
  }, 60000)

  it('ROLLBACK aborta se houve uso posterior das funções novas', async () => {
    dbAbort = await makeDb()
    await dbAbort.exec(forward)
    const uso = await receber(dbAbort, 287, 500, 'uso-posterior')
    expect(uso.success).toBe(true)
    expect(uso.child_installment_path).toBe('1.1.1.1')
    expect(num(uso.balance)).toBe(1500)
    await expect(dbAbort.exec(rollback)).rejects.toThrow(/uso posterior/)
    await dbAbort.exec('rollback;') // limpa a transação abortada
    const folha = await one(dbAbort,
      `select * from public.installments where id = 287`)
    expect(folha.status).toBe('Quitado')
    expect(num(folha.amountPaid)).toBe(500)
  }, 60000)

  it('FORWARD aborta com 144 divergente e com marcador saldo-na-mãe', async () => {
    dbGuard = await makeDb()
    await dbGuard.exec(
      `update public.installments set "amountPaid" = 900 where id = 281`)
    await expect(dbGuard.exec(forward)).rejects.toThrow(/divergente/)
    await dbGuard.exec('rollback;')
    const intacta = await one(dbGuard,
      `select pg_get_functiondef(to_regprocedure('public.${SIG_RECEBER}'))
         like '%restauracao-modelo-residual-20261217%' as residual`)
    expect(intacta.residual).toBe(false)

    await dbGuard.exec(
      `update public.installments set "amountPaid" = 1000 where id = 281`)
    await dbGuard.exec(`
      create or replace function public.app_receber_parcela_v2(
        p_installment_id bigint, p_amount_paid numeric, p_date date,
        p_description text, p_account_id bigint, p_category_id bigint,
        p_payment_method text, p_user_id bigint, p_interest numeric,
        p_fine numeric, p_idempotency_key text, p_environment text,
        p_organization_id uuid)
      returns jsonb language plpgsql as $f$
      -- correcao-recebimento-parcial-20261217
      declare v_child_id bigint;
      begin return jsonb_build_object('success', false); end;
      $f$;`)
    await expect(dbGuard.exec(forward)).rejects.toThrow(/saldo-na-mãe/)
    await dbGuard.exec('rollback;')
  }, 60000)

  it('FORWARD aborta com RPC financeira desconhecida ou legada+escopada', async () => {
    const db = await makeDb()
    try {
      await db.exec(`
        create function public.get_financial_summary(p_environment text)
        returns table (transaction_type text, total_amount numeric)
        language sql stable as $fn$
          select type, coalesce(sum(amount), 0)
            from public.financial_transactions
           where environment = p_environment group by type
        $fn$;`)
      const desconhecida = await decisivo(db)
      expect(desconhecida.pronto_para_forward).toBe(false)
      expect(desconhecida.integracao.financial_sobrecargas_divergentes)
        .toHaveLength(1)
      await expect(db.exec(forward)).rejects.toThrow(/assinatura desconhecida/)
      await db.exec('rollback;')
      await db.exec(
        'drop function public.get_financial_summary(text);')
      await db.exec(`
        create function public.get_financial_chart_data(
          p_start_date date, p_end_date date, p_type text,
          p_environment text, p_organization_id uuid)
        returns table (category_name text, total_amount numeric)
        language sql stable as $fn$
          select 'x'::text, 0::numeric where false
        $fn$;`)
      const coexistindo = await decisivo(db)
      expect(coexistindo.pronto_para_forward).toBe(false)
      expect(coexistindo.integracao.financial_legadas_substituiveis)
        .toBe(false)
      await expect(db.exec(forward)).rejects.toThrow(/sobrecargas coexistindo/)
      await db.exec('rollback;')
    } finally {
      await db.close()
    }
  }, 60000)
})
