-- VERIFY — Item 4 / aviso de inatividade em producao
-- Somente leitura. Termina em rollback.

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as verificado_em;

-- 1. Configuracao atual dos dois ambientes
select environment,
       organization_id,
       key,
       value
  from public.system_settings
 where key = 'session_timeout'
 order by environment, organization_id nulls first;

-- 2. Situacao consolidada
with prod as (
  select value
    from public.system_settings
   where key = 'session_timeout'
     and environment = 'production'
     and organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid
)
select case
         when (value->>'enabled')::boolean = true
          and (value->>'seconds')::integer = 600
          and (value->>'warning_seconds')::integer = 300
          and (value->>'warning_minutes')::integer = 5
         then 'OK' else 'FALHA'
       end as situacao,
       value->>'minutes' as minutos_logout,
       value->>'warning_minutes' as minutos_aviso
  from prod;

-- 3. Backup preservado
select count(*) as linhas_no_backup
  from public.backup_session_timeout_20261129;

rollback;
