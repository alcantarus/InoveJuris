-- ============================================================================
-- ROLLBACK — backup_logs: remover ambiente/organizacao/autor e reabrir grants
-- Data: 01/12/2026
-- Ambiente declarado: production + test (banco unico)
--
-- ATENCAO: este rollback apaga as colunas novas e o valor de ambiente ja
-- gravado nos logs. Ele existe para desfazer a mudanca estrutural, nao para
-- "limpar" o log.
--
-- RLS permanece ligada. Restauramos apenas SELECT/INSERT para authenticated,
-- que e o par usado pela policy p12 ("D demo backup select/insert"). Se a
-- instancia anterior tinha grants mais amplos (por exemplo anon), restaure
-- manualmente conforme o inventario do banco.
-- ============================================================================

begin;

do $guard$
begin
  if to_regclass('public.backup_logs') is null then
    raise exception 'Abortado: public.backup_logs nao existe.';
  end if;
end
$guard$;

drop index if exists public.idx_backup_logs_environment_org_created;

alter table public.backup_logs
  drop constraint if exists backup_logs_actor_user_id_fkey,
  drop constraint if exists backup_logs_organization_id_fkey,
  drop constraint if exists backup_logs_environment_check;

alter table public.backup_logs
  drop column if exists actor_user_id,
  drop column if exists organization_id,
  drop column if exists environment;

grant select, insert on table public.backup_logs to authenticated;

notify pgrst, 'reload schema';

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as revertido_em,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'backup_logs'
           and column_name in ('environment', 'organization_id', 'actor_user_id')) as colunas_removidas,
       has_table_privilege('authenticated', 'public.backup_logs', 'SELECT') as authenticated_select,
       has_table_privilege('service_role', 'public.backup_logs', 'SELECT') as service_role_select;

commit;
