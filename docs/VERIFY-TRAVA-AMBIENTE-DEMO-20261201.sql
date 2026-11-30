-- VERIFY — trava de ambiente demo (somente leitura)

select
  t.tgname,
  t.tgenabled,
  pg_get_triggerdef(t.oid) as definicao
from pg_trigger t
where not t.tgisinternal
  and t.tgrelid = 'public.users'::regclass
  and t.tgname = 'trg_enforce_demo_environment';

select to_regprocedure('public._enforce_demo_environment()') is not null as funcao_existe;

-- Usuarios que nao deveriam poder entrar em producao (vinculo so com demo)
select u.name, u.email, u."canAccessProdEnv" as producao, u."canAccessTestEnv" as homologacao
from public.users u
where not coalesce(u.is_superadmin,false)
  and exists (select 1 from public.user_organizations uo join public.organizations o on o.id=uo.organization_id
               where uo.user_id=u.id and uo.is_active and o.is_demo)
  and not exists (select 1 from public.user_organizations uo join public.organizations o on o.id=uo.organization_id
               where uo.user_id=u.id and uo.is_active and coalesce(o.is_demo,false)=false)
order by u.name;

select count(*) as backup_linhas
from public.backup_trava_ambiente_demo_20261201;

select case
  when exists (select 1 from pg_trigger where tgrelid='public.users'::regclass
                and tgname='trg_enforce_demo_environment' and not tgisinternal)
   and to_regprocedure('public._enforce_demo_environment()') is not null
   and (select count(*) from public.backup_trava_ambiente_demo_20261201) >= 1
  then 'OK' else 'FALHA'
end as situacao;
