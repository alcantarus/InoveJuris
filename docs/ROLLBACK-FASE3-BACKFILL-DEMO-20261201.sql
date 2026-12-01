-- ROLLBACK — FASE 3, PARTE 2: restaura overrides da demo a partir do backup.
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
-- Ordem de rollback recomendada: RLS-DEMO -> BACKFILL-DEMO -> HELPERS.

begin;

do $rb$
declare v_demo uuid; v_n bigint;
begin
  select id into v_demo from public.organizations where is_demo order by created_at limit 1;
  if v_demo is null then
    raise exception 'Abortado: organizacao demo nao encontrada.';
  end if;
  if to_regclass('public.backup_fase3_overrides_20261201') is null then
    raise exception 'Abortado: backup_fase3_overrides_20261201 nao existe.';
  end if;

  delete from public.user_permission_overrides
   where organization_id = v_demo;

  insert into public.user_permission_overrides
  select * from public.backup_fase3_overrides_20261201
   where organization_id = v_demo;

  get diagnostics v_n = row_count;
  raise notice 'Rollback backfill demo: % linhas restauradas para org %', v_n, v_demo;
end
$rb$;

notify pgrst, 'reload schema';

commit;