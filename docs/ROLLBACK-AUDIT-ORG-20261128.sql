-- ============================================================================
-- ROLLBACK — auditoria (PREPARADO, NÃO EXECUTADO)
-- 28/11/2026
--
-- Restaura as 704 linhas do backup, remove o trigger e a coluna
-- organization_id. Não apaga a tabela de backup — ela fica como evidência.
-- ============================================================================

begin;

insert into public.audit_logs
select (jsonb_populate_record(null::public.audit_logs, to_jsonb(b))).*
  from public.backup_audit_logs_exclusao_20261128 b;

drop trigger if exists trg_fill_organization_id on public.audit_logs;

alter table public.audit_logs
  drop column if exists organization_id;

select current_database() as database,
       (select count(*) from public.audit_logs) as linhas_restauradas,
       (select count(*) from public.backup_audit_logs_exclusao_20261128) as backup_linhas,
       (select count(*) from information_schema.columns
         where table_schema = 'public'
           and table_name = 'audit_logs'
           and column_name = 'organization_id') as coluna_org_restante;

commit;
