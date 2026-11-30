-- VERIFY (somente leitura) — diagnosticar o gate que abortou
-- Item 4 / estabilidade de sessao. Nao altera nada. Termina em rollback.

select current_database() as database,
       now() as verificado_em;

-- 1. Definicao viva da funcao (fonte da verdade)
select pg_get_functiondef(
         'public._auth_session_payload(uuid, text)'::regprocedure
       ) as definicao_atual;

-- 2. Trecho de tolerancia, extraido de forma tolerante a formatacao
with def as (
  select pg_get_functiondef(
           'public._auth_session_payload(uuid, text)'::regprocedure
         ) as d
)
select case
         when d ~* '10\s+minutes' then 'contem 10 minutes'
         when d ~* '20\s+minutes' then 'contem 20 minutes'
         when d ~* 'interval\s+''[0-9]+\s+min' then 'contem intervalo em minutos (outro valor)'
         else 'nenhum padrao de minutos encontrado'
       end as padrao_encontrado,
       d like '%last_seen_at%' as usa_last_seen_at
  from def;

-- 3. Backup capturado pelo FORWARD (so existe se o FORWARD tiver committed)
select to_regclass('public.backup_func_session_payload_20261129') as tabela_backup;

rollback;
