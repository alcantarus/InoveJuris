-- ============================================================================
-- PORTAL DO INDICADOR — VERIFY (somente leitura, nenhum token é exibido).
-- Bloco A: rode ANTES e DEPOIS do FORWARD.
-- Bloco B: rode só DEPOIS do FORWARD (usa a coluna token_hash) e de novo
-- depois da LIMPEZA — esperado então: linhas_com_token_em_claro = 0.
-- Contagens sempre por environment + organization_id.
-- ============================================================================

-- BLOCO A --------------------------------------------------------------------
select environment,
       organization_id,
       type,
       is_active,
       count(*) as linhas,
       count(*) filter (where expires_at is not null and expires_at <= now()) as expirados,
       count(*) filter (where type = 'temporary' and expires_at is null) as temporarios_sem_validade
  from public.indicator_tokens
 group by environment, organization_id, type, is_active
 order by environment, organization_id, type, is_active;

-- BLOCO B (depois do FORWARD) -------------------------------------------------
select environment,
       organization_id,
       count(*) as linhas,
       count(*) filter (where token_hash is not null) as linhas_com_hash,
       count(*) filter (where token is not null and btrim(token) <> '') as linhas_com_token_em_claro,
       count(*) filter (where token is not null and btrim(token) <> '' and token_hash is null) as claro_sem_hash,
       count(*) filter (where token_hash is null and (token is null or btrim(token) = '')) as sem_token_nem_hash
  from public.indicator_tokens
 group by environment, organization_id
 order by environment, organization_id;

-- Estrutura criada pelo FORWARD (esperado: 1 índice único, 1 trigger,
-- 1 constraint; token anulável = YES).
select indexname, indexdef
  from pg_indexes
 where schemaname = 'public' and tablename = 'indicator_tokens'
   and indexname = 'indicator_tokens_token_hash_uidx';

select trigger_name, event_manipulation, action_timing
  from information_schema.triggers
 where event_object_schema = 'public'
   and event_object_table = 'indicator_tokens'
   and trigger_name = 'indicator_tokens_hash_token_trg';

select conname, convalidated
  from pg_constraint
 where conrelid = 'public.indicator_tokens'::regclass
   and conname = 'indicator_tokens_temporary_requires_expiry';

select column_name, is_nullable, data_type
  from information_schema.columns
 where table_schema = 'public' and table_name = 'indicator_tokens'
   and column_name in ('token', 'token_hash')
 order by column_name;
