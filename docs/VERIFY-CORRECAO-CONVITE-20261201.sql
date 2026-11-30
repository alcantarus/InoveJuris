-- VERIFY — corrige app_org_invite_member (01/12/2026). Somente leitura.

-- 1) Funcao recriada e com role_id no INSERT
select
  p.proname is not null as funcao_existe,
  pg_get_functiondef(p.oid) like '%role_id%' as define_role_id,
  pg_get_functiondef(p.oid) like '%v_role_id%' as resolve_role_id,
  pg_get_functiondef(p.oid) like '%backup%' as tem_backup_marcador
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'app_org_invite_member';

-- 2) Backup da definicao antiga preservado
select count(*) as backup_linhas
from public.backup_app_org_invite_member_20261201;

-- 3) Grants
select
  has_function_privilege('authenticated', 'public.app_org_invite_member(uuid,text,text)', 'EXECUTE') as auth_executa,
  has_function_privilege('anon', 'public.app_org_invite_member(uuid,text,text)', 'EXECUTE') as anon_executa;

-- 4) Situacao final
select case
  when exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
               where n.nspname='public' and p.proname='app_org_invite_member'
                 and pg_get_functiondef(p.oid) like '%v_role_id%')
   and (select count(*) from public.backup_app_org_invite_member_20261201) >= 1
  then 'OK' else 'FALHA'
end as situacao;
