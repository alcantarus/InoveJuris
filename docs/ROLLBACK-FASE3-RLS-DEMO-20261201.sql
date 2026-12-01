-- ROLLBACK — FASE 3, PARTE 3: restaura _rls_demo_allowed da definicao anterior.
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
-- Ordem de rollback recomendada: RLS-DEMO -> BACKFILL-DEMO -> HELPERS.

begin;

do $rb$
declare v_def text;
begin
  select definicao into v_def
    from public.backup_fase3_rls_20261201
   order by id desc limit 1;
  if v_def is null then
    raise exception 'Abortado: backup_fase3_rls_20261201 vazio ou ausente.';
  end if;
  execute v_def;
end
$rb$;

revoke all on function public._rls_demo_allowed(text) from public;
grant execute on function public._rls_demo_allowed(text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;