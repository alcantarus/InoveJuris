-- ============================================================================
-- CORREÇÃO SALVAR CONTRATO — PARCELA DUPLICADA (23505) — VERIFY
-- Somente leitura. Rode antes e depois do FORWARD mínimo.
-- Erro provado: duplicate key (contract_id, installmentNumber) = (118, 1)
-- em uq_installments_contract_number, parcela existente 'Prorrogada',
-- após a correção do id nulo (23502). A primeira versão do FORWARD
-- abortou sem alterar nada (âncora de várias linhas não casou com a
-- definição viva). Se o FORWARD novo abortar nomeando uma âncora, envie
-- a ÚLTIMA linha deste VERIFY: ela traz cada âncora (true/false), se a
-- definição tem CRLF e a definição completa da função.
-- ============================================================================

-- 1) Estado da função: correção aplicada? segurança já aplicada?
select 'app_salvar_contrato_v2' as funcao,
       pg_get_functiondef(to_regprocedure(
         'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
         like '%correcao-parcela-duplicada-20261216%' as correcao_duplicada_aplicada,
       pg_get_functiondef(to_regprocedure(
         'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
         like '%correcao-salvar-contrato-id-20261216%' as correcao_id_aplicada,
       pg_get_functiondef(to_regprocedure(
         'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
         not ilike '%jsonb_populate_record%' as seguranca_allowlist_aplicada,
       pg_get_functiondef(to_regprocedure(
         'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
         ~ 'status\s*=\s*''Aberto''' as delete_so_aberto;

-- 2) Definição real da unicidade (predicado, se houver, aparece aqui)
select conname as constraint_name, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conrelid = 'public.installments'::regclass
   and conname = 'uq_installments_contract_number';

-- 3) Contrato 118 como está hoje (não apague nada sem conferir com Al):
--    a tentativa que falhou fez rollback; o que existe é o salvamento
--    anterior que criou/manteve o contrato e a parcela nº 1.
select c.id as contract_id, c.environment, c.organization_id, c.status,
       c."contractValue", c."installmentsCount", c.created_at
  from public.contracts c
 where c.id = 118;

select i.id, i.contract_id, i.environment, i.organization_id,
       i."installmentNumber", i.kind, i.status, i.amount, i."amountPaid",
       i."dueDate", i.parent_installment_id, i.gps_guide_id, i.is_excess
  from public.installments i
 where i.contract_id = 118
 order by i."installmentNumber", i.id;

-- 4) Idempotência: salvamento anterior do contrato 118 já registrado?
--    Retry com a mesma chave/pacote devolve este resultado (replayed).
select environment, organization_id, operation,
       result->>'contract_id' as contract_id_resultado, created_at
  from public.app_idempotency_keys
 where operation = 'salvar_contrato'
   and result->>'contract_id' = '118'
 order by created_at desc
 limit 5;

-- 5) Census de números duplicados por contrato/escopo (esperado: 0 linhas
--    fora filha de parcial/excedente, se a constraint permitir esses casos)
select contract_id, environment, organization_id, "installmentNumber",
       count(*) as linhas
  from public.installments
 where "installmentNumber" is not null
 group by contract_id, environment, organization_id, "installmentNumber"
having count(*) > 1
 order by contract_id, "installmentNumber"
 limit 50;

-- 6) Status reais de parcela hoje, por ambiente/organização/tipo:
--    prova quais status existem (Aberto, Atrasada, Prorrogada,
--    Estornado, Parcial, Quitado, Cancelada, Reabsorvida e variantes)
--    para a correção tratar todos, sem presumir.
select environment, organization_id, coalesce(kind, 'honorarios') as kind,
       status, count(*) as parcelas,
       count(*) filter (where coalesce("amountPaid", 0) > 0.005) as com_pagamento
  from public.installments
 group by environment, organization_id, coalesce(kind, 'honorarios'), status
 order by environment, organization_id, kind, status;

-- 7) ÚLTIMA LINHA — âncoras do FORWARD + definição completa.
--    O editor do Supabase mostra só o último bloco: é esta linha que
--    deve ser enviada se o FORWARD abortar nomeando uma âncora.
--    ancora_* = true significa que o trecho casa na definição viva
--    (regex tolerante a CRLF/espaço/cast, igual à do FORWARD).
with def as (
  select pg_get_functiondef(to_regprocedure(
           'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)')) as d
)
select
  d like '%correcao-parcela-duplicada-20261216%' as correcao_duplicada_aplicada,
  d like '%correcao-parcela-duplicada-record-20261216%'
    as correcao_record_55000_aplicada,
  d like '%v_existing_inst%' as usa_v_existing_inst,
  d ~ 'v_existing_contract\s+record\s*;' as usa_v_existing_contract_record,
  d like '%correcao-salvar-contrato-id-20261216%' as correcao_id_aplicada,
  position(E'\r' in d) > 0 as definicao_tem_crlf,
  d ~ 'v_payload_ids\s+bigint\[\]\s*:=\s*''\{\}''(?:::bigint\[\])?\s*;'
    as ancora_1_declaracao_v_payload_ids,
  d ~ ('if\s+v_inst->>''id''\s+is\s+not\s+null\s+then\s+'
       || 'v_payload_ids\s*:=\s*v_payload_ids\s*\|\|\s*\(v_inst->>''id''\)::bigint;\s+end\s+if;')
    as ancora_2_parcela_repetida_pacote,
  d ~ ('v_hash\s*:=\s*md5\(\s*p_contract::text\s*\|\|\s*''\|''\s*\|\|\s*'
       || 'p_installments::text\s*\|\|\s*''\|''\s*\|\|\s*'
       || 'coalesce\(\s*p_disease_ids::text\s*,\s*''''\s*\)\s*\);')
    as ancora_3_hash_idempotencia,
  d ~ ('and\s+coalesce\(\s*"amountPaid"\s*,\s*0\s*\)\s*<=\s*0\.005\s+and\s+'
       || 'status\s*=\s*''Aberto''(?:::text)?\s+and\s+not\s*\(\s*id\s*=\s*any\(\s*v_payload_ids\s*\)\s*\);')
    as ancora_4_delete_so_aberto,
  d ~ ('for\s+v_inst\s+in\s+select\s+\*\s+from\s+jsonb_array_elements\(\s*p_installments\s*\)\s+loop\s+'
       || 'v_row\s*:=\s*jsonb_populate_record\(\s*null::public\.installments\s*,\s*v_inst\s*\);')
    as ancora_5_loop_principal_parcelas,
  d ~ ('v_row\.kind\s*:=\s*coalesce\(\s*nullif\(\s*v_row\.kind\s*,\s*''''\s*\)\s*,\s*''honorarios''\s*\);\s+'
       || 'if\s+v_row\.id\s+is\s+not\s+null\s+and\s+p_contract_id\s+is\s+not\s+null\s+then')
    as ancora_6_kind_honorarios,
  d ~ ('end\s+loop;\s+if\s+to_regclass\(\s*''public\.contract_diseases''\s*\)\s+is\s+not\s+null\s+then')
    as ancora_7_fim_loop_doencas,
  d ~ 'v_existing_inst\s+record\s*;'
    as ancora_8_declaracao_v_existing_inst_record,
  d ~ 'select\s+\*\s+into\s+v_existing_inst\s+from\s+public\.installments'
    as ancora_9_select_v_existing_inst,
  d ~ 'v_existing_inst\.' as ancora_10_campos_v_existing_inst,
  (d ~ 'v_existing_contract\s+record\s*;'
   and d ~ 'select\s+\*\s+into\s+v_existing_contract\s+from\s+public\.contracts'
   and d ~ 'v_existing_contract\.status')
    as ancora_11_v_existing_contract_record,
  length(d) as definicao_bytes,
  d as definicao_completa
from def;
