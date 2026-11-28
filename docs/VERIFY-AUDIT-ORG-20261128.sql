-- ============================================================================
-- VERIFY — auditoria com organization_id (somente leitura)
-- 28/11/2026
--
-- Confere a coluna nova, o trigger e que as novas linhas (se houver) já saem
-- com organization_id preenchido. Sem linhas completas de auditoria.
-- ============================================================================

begin;

select current_database() as database,
       'estrutura' as bloco,
       (select count(*) from information_schema.columns
         where table_schema = 'public'
           and table_name = 'audit_logs'
           and column_name = 'organization_id') as coluna_org,
       (select count(*) from pg_trigger
         where tgrelid = 'public.audit_logs'::regclass
           and tgname = 'trg_fill_organization_id'
           and not tgisinternal) as trigger_org,
       case when exists (
         select 1 from information_schema.columns
          where table_schema = 'public'
            and table_name = 'audit_logs'
            and column_name = 'organization_id'
       ) and exists (
         select 1 from pg_trigger
          where tgrelid = 'public.audit_logs'::regclass
            and tgname = 'trg_fill_organization_id'
            and not tgisinternal
       ) then 'OK' else 'FALHA' end as situacao

union all

select current_database(),
       'linhas ' || coalesce(environment::text, 'sem environment'),
       count(*),
       count(*) filter (where organization_id is not null),
       case when count(*) = count(*) filter (where organization_id is not null)
            then 'OK' else 'CONFERIR' end
  from public.audit_logs
 group by environment

order by 2;

select current_database() as database,
       (select count(*) from public.audit_logs) as linhas_atuais,
       (select count(*) from public.backup_audit_logs_exclusao_20261128) as backup_linhas,
       (select count(*) from public.audit_logs where organization_id is null) as sem_org,
       case when (select count(*) from public.audit_logs where organization_id is null) = 0
            then 'OK' else 'CONFERIR' end as situacao;

rollback;
