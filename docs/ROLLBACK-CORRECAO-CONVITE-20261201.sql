-- ROLLBACK — corrige app_org_invite_member (01/12/2026)
-- Restaura exatamente a definicao antiga salva no backup. Nao apaga o backup.

begin;

do $rb$
declare
  v_def text;
begin
  select definicao into v_def
  from public.backup_app_org_invite_member_20261201
  order by id desc
  limit 1;

  if v_def is null then
    raise exception 'Abortado: backup da definicao nao encontrado.';
  end if;

  execute v_def;
end
$rb$;

commit;
