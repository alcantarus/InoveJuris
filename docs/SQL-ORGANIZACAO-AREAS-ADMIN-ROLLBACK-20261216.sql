-- ============================================================================
-- ORGANIZAÇÃO — ÁREAS DO ADMIN — ROLLBACK (16/12/2026).
--
-- Desfaz SÓ o backfill do FORWARD, usando o estado anterior salvo em
-- _organizacao_areas_admin_backup_20261216:
--   * vínculo que já tinha linha: volta ao access_mode anterior;
--   * vínculo que não tinha linha: a linha criada é apagada — somente se
--     ainda estiver all_enabled. Se alguém alterou o acesso depois do
--     FORWARD, a linha é MANTIDA (não desfaz decisão posterior) e o
--     NOTICE conta quantas foram mantidas.
-- Grants individuais nunca foram tocados e continuam como estão.
--
-- Atenção: após o rollback, administradores voltam a depender dos grants
-- individuais nas telas que leem o banco (a exibição do overview continua
-- mostrando todas para admin/superadmin, com aviso de backfill pendente).
-- A tabela de backup é mantida para conferência; apague-a manualmente
-- depois do VERIFY se não for reaplicar o FORWARD:
--   drop table public._organizacao_areas_admin_backup_20261216;
-- Rodar de novo é seguro (restaura o mesmo estado anterior).
-- ============================================================================
begin;

do $$
declare
  v_tem_updated boolean;
  v_set_extra text := '';
  v_restaurados integer;
  v_apagados integer;
  v_mantidos integer;
begin
  if to_regclass('public._organizacao_areas_admin_backup_20261216') is null then
    raise exception 'Abortado: backup do backfill não existe — o FORWARD não consta como aplicado.';
  end if;
  if to_regclass('public.organization_member_area_access') is null then
    raise exception 'Abortado: organization_member_area_access não existe.';
  end if;

  select exists (select 1 from information_schema.columns
                  where table_schema = 'public'
                    and table_name = 'organization_member_area_access'
                    and column_name = 'updated_at')
    into v_tem_updated;
  if v_tem_updated then
    v_set_extra := ', updated_at = now()';
  end if;

  execute format(
    'update public.organization_member_area_access a
        set access_mode = b.access_mode_anterior %s
       from public._organizacao_areas_admin_backup_20261216 b
      where a.membership_id = b.membership_id
        and b.existia = true
        and b.access_mode_anterior is not null',
    v_set_extra);
  get diagnostics v_restaurados = row_count;

  delete from public.organization_member_area_access a
   using public._organizacao_areas_admin_backup_20261216 b
   where a.membership_id = b.membership_id
     and b.existia = false
     and a.access_mode = 'all_enabled';
  get diagnostics v_apagados = row_count;

  select count(*) into v_mantidos
    from public._organizacao_areas_admin_backup_20261216 b
    join public.organization_member_area_access a on a.membership_id = b.membership_id
   where b.existia = false
     and a.access_mode is distinct from 'all_enabled';

  raise notice 'Rollback áreas do admin: % modo(s) anterior(es) restaurado(s), % linha(s) criada(s) apagada(s), % linha(s) mantida(s) por alteração posterior ao FORWARD.',
    v_restaurados, v_apagados, v_mantidos;
end $$;

notify pgrst, 'reload schema';
commit;
