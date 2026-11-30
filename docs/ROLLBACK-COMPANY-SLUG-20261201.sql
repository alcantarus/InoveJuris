-- ROLLBACK — ajuste de slug. Restaura a definicao antiga pelo backup.
begin;

do $rb$
declare v_def text;
begin
  select definicao into v_def
  from public.backup_app_unified_save_company_20261201
  order by id desc limit 1;
  if v_def is null then raise exception 'Backup da RPC nao encontrado.'; end if;
  execute v_def;
end $rb$;

commit;
