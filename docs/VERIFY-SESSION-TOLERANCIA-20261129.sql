-- VERIFY — Item 4 / estabilidade de sessao
-- Somente leitura. Termina em rollback.

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as verificado_em;

-- 1. Definicao atual da funcao de sessao
select pg_get_functiondef(oid) as definicao
  from pg_proc
 where oid = 'public._auth_session_payload(uuid, text)'::regprocedure;

-- 2. Janela de tolerancia encontrada
with def as (
  select pg_get_functiondef(oid) as d
    from pg_proc
   where oid = 'public._auth_session_payload(uuid, text)'::regprocedure
)
select case
         when d ~* '20\s+minutes' then '20 minutos'
         when d ~* '10\s+minutes' then '10 minutos'
         when d ~* '90\s+seconds' then '90 segundos (original)'
         else 'nao identificado'
       end as tolerancia_heartbeat,
       d like '%12 hours%' as limite_12h_preservado
  from def;

-- 3. Conferencia do session_timeout em producao (decisao do item 6)
select environment,
       organization_id,
       key,
       value
  from public.system_settings
 where key = 'session_timeout'
 order by environment, organization_id nulls first;

-- 4. Sessoes ativas por ambiente (medicao, nao altera nada)
select environment,
       count(*) filter (where logout_at is null) as sessoes_ativas,
       count(*) filter (where logout_at is null
                          and last_seen_at < now() - interval '10 minutes') as possivelmente_ociosas
  from public.user_sessions
 group by environment
 order by environment;

-- 5. Situacao consolidada
with def as (
  select pg_get_functiondef(oid) as d
    from pg_proc
   where oid = 'public._auth_session_payload(uuid, text)'::regprocedure
)
select case when d like '%20 minutes%' and d like '%12 hours%'
            then 'OK' else 'FALHA' end as situacao
  from def;

rollback;
