-- ROLLBACK — Remove overload ambíguo de app_unified_save_company — 03/12/2026
-- PREPARADO, NÃO EXECUTADO. Restaura a definição de 4 args a partir do backup.

begin;

do $rb$
declare v_def text;
begin
  select definicao into v_def
  from public.backup_app_unified_save_company_overload_20261203
  where args = 'p_session_id uuid, p_id uuid, p_name text, p_is_demo boolean'
  order by id desc limit 1;
  if v_def is null then
    raise exception 'Backup do overload 4-args não encontrado.';
  end if;
  execute v_def;
end $rb$;

notify pgrst, 'reload schema';

commit;