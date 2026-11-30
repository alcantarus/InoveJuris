-- ROLLBACK — FASE 3, PARTE 2: restaura os overrides da homologacao.
-- Apaga SOMENTE os overrides da organizacao demo e reintegra a copia integral
-- feita antes do backfill. Producao nao e tocada.

begin;

do $rb$
declare
  v_demo uuid;
  v_linhas integer;
begin
  select id into v_demo from public.organizations where is_demo order by created_at limit 1;
  if v_demo is null then raise exception 'Abortado: organizacao demo nao encontrada.'; end if;

  delete from public.user_permission_overrides o where o.organization_id = v_demo;

  insert into public.user_permission_overrides
  select * from public.backup_fase3_overrides_20261201
   where organization_id = v_demo;
  get diagnostics v_linhas = row_count;

  raise notice 'Overrides restaurados na demo: %', v_linhas;
end
$rb$;

notify pgrst, 'reload schema';

commit;
