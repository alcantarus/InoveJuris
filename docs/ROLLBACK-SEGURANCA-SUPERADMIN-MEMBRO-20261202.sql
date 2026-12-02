-- ROLLBACK — SEGURANCA-SUPERADMIN-MEMBRO-20261202
-- Restaura as definições anteriores das 7 funções a partir do backup capturado pelo FORWARD.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $guard$
begin
  if not exists (
    select 1 from information_schema.tables
     where table_schema = 'public' and table_name = 'backup_seguranca_superadmin_membro_20261202'
  ) then
    raise exception 'Abortado: tabela de backup public.backup_seguranca_superadmin_membro_20261202 não existe.';
  end if;
  if (select count(*) from public.backup_seguranca_superadmin_membro_20261202) < 7 then
    raise exception 'Abortado: backup incompleto (esperado >= 7 linhas).';
  end if;
end
$guard$;

do $restore$
declare r record;
begin
  for r in
    select proname, identity_args, definicao
      from public.backup_seguranca_superadmin_membro_20261202
     order by id
  loop
    execute r.definicao;
  end loop;
end
$restore$;

-- Reaplica grants padrão (idempotente, iguais aos estados anteriores conhecidos)
revoke all on function public.app_org_remove_member(uuid, bigint) from public;
revoke all on function public.app_org_update_member_role(uuid, bigint, text) from public;
revoke all on function public.app_org_invite_member(uuid, text, text) from public;
revoke all on function public.app_unified_set_member_profile(uuid, bigint, uuid, bigint) from public, anon;
revoke all on function public.app_unified_set_access(uuid, bigint, uuid, text[], text[]) from public;
revoke all on function public.app_unified_replace_access(uuid, bigint, uuid, text[]) from public;
revoke all on function public.app_unified_access(uuid, uuid) from public;

grant execute on function public.app_org_remove_member(uuid, bigint) to authenticated;
grant execute on function public.app_org_update_member_role(uuid, bigint, text) to authenticated;
grant execute on function public.app_org_invite_member(uuid, text, text) to authenticated;
grant execute on function public.app_unified_set_member_profile(uuid, bigint, uuid, bigint) to authenticated;
grant execute on function public.app_unified_set_access(uuid, bigint, uuid, text[], text[]) to authenticated;
grant execute on function public.app_unified_replace_access(uuid, bigint, uuid, text[]) to authenticated;
grant execute on function public.app_unified_access(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;