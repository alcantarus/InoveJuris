-- ROLLBACK — Correcao Fase 3 acesso demo (01/12/2026)
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
-- Restaura overrides da demo a partir de backup_correcao_fase3_acesso_demo_20261201.

begin;

do $rb$
declare v_demo uuid; v_n bigint;
begin
  select id into v_demo from public.organizations where is_demo order by created_at limit 1;
  if v_demo is null then raise exception 'Abortado: org demo nao encontrada.'; end if;
  if to_regclass('public.backup_correcao_fase3_acesso_demo_20261201') is null then
    raise exception 'Abortado: backup_correcao_fase3_acesso_demo_20261201 nao existe.';
  end if;
  if not exists (select 1 from public.backup_correcao_fase3_acesso_demo_20261201) then
    raise exception 'Abortado: backup_correcao_fase3_acesso_demo_20261201 vazio.';
  end if;

  delete from public.user_permission_overrides where organization_id = v_demo;
  insert into public.user_permission_overrides
  select * from public.backup_correcao_fase3_acesso_demo_20261201
   where organization_id = v_demo;
  get diagnostics v_n = row_count;
  raise notice 'Rollback correcao Fase 3: % linhas restauradas para org %', v_n, v_demo;
end
$rb$;

notify pgrst, 'reload schema';

commit;