-- ROLLBACK — Fix upper() em app_unified_save_company — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

do $rb$
declare v_def text;
begin
  select definicao into v_def
  from public.backup_app_unified_save_company_upperfix_20261203
  order by id desc limit 1;
  if v_def is null then
    raise exception 'Backup não encontrado.';
  end if;
  execute v_def;
  execute 'revoke all on function public.app_unified_save_company(uuid, uuid, text, boolean, text, text, text, text) from public';
  execute 'grant execute on function public.app_unified_save_company(uuid, uuid, text, boolean, text, text, text, text) to authenticated';
end $rb$;

notify pgrst, 'reload schema';

commit;