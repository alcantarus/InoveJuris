-- ============================================================================
-- CORREÇÃO SALVAR CONTRATO — ID NULO (23502) — VERIFY — SOMENTE LEITURA
-- Rode ANTES e DEPOIS do FORWARD mínimo. Não grava nada.
--
-- Causa provada pelo erro: app_salvar_contrato_v2 vigente monta a linha
-- com jsonb_populate_record, força id := null e insere a linha inteira
-- (values (v_row.*)). NULL explícito anula sequence/identity/default e
-- viola NOT NULL em installments.id. Omitir id do payload não basta.
--
-- Como ler:
--   ANTES:  insere_linha_inteira = true e id_null_explicito = true.
--   DEPOIS: correcao_id_aplicada = true (FORWARD mínimo), OU
--           insert_explicito_sem_id = true e mass_assignment = false
--           (SQL de segurança Contratos/GPS já aplicado; nesse caso o
--           FORWARD mínimo vira no-op e não deve rebaixar a função).
-- ============================================================================

-- 1) Estado da função vigente.
select 'app_salvar_contrato_v2' as funcao,
       to_regprocedure(
         'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'
       ) is not null as existe,
       case when to_regprocedure(
              'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'
            ) is null then null
            else pg_get_functiondef(to_regprocedure(
                   'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
                 ilike '%jsonb_populate_record%' end as mass_assignment,
       case when to_regprocedure(
              'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'
            ) is null then null
            else pg_get_functiondef(to_regprocedure(
                   'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
                 like '%insert into public.contracts values (v_contract.*)%'
              or pg_get_functiondef(to_regprocedure(
                   'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
                 like '%insert into public.installments values (v_row.*)%'
       end as insere_linha_inteira,
       case when to_regprocedure(
              'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'
            ) is null then null
            else pg_get_functiondef(to_regprocedure(
                   'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
                 like '%v_contract.id := null%'
              or pg_get_functiondef(to_regprocedure(
                   'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
                 like '%v_row.id := null%'
       end as id_null_explicito,
       case when to_regprocedure(
              'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'
            ) is null then null
            else pg_get_functiondef(to_regprocedure(
                   'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
                 like '%correcao-salvar-contrato-id-20261216%'
       end as correcao_id_aplicada,
       case when to_regprocedure(
              'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'
            ) is null then null
            else pg_get_functiondef(to_regprocedure(
                   'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
                 ~ 'insert into public\.contracts \(\s*client_id'
              and pg_get_functiondef(to_regprocedure(
                   'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'))
                 ~ 'insert into public\.installments \(\s*contract_id'
       end as insert_explicito_sem_id,
       to_regclass('public._correcao_salvar_contrato_id_backup_20261216')
         is not null as backup_correcao_existe;

-- 2) Identity/sequence/default de TODAS as colunas de contracts e
--    installments. O FORWARD mínimo omite id e colunas geradas do INSERT
--    e usa coalesce(valor, default) nas demais colunas com DEFAULT, para
--    NULL explícito nunca anular o padrão do banco.
select c.table_name as tabela,
       c.column_name as coluna,
       c.data_type as tipo,
       c.is_nullable as aceita_null,
       c.is_identity as identity,
       c.identity_generation as identity_geracao,
       c.column_default as padrao,
       pg_get_serial_sequence('public.' || c.table_name, c.column_name)
         as sequence
  from information_schema.columns c
 where c.table_schema = 'public'
   and c.table_name in ('contracts', 'installments')
   and (c.column_name = 'id'
        or c.is_identity = 'YES'
        or c.column_default is not null)
 order by c.table_name, c.ordinal_position;
