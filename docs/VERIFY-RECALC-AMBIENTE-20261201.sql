-- VERIFY — recalculo de ambiente apos revogacao (somente leitura)
select
  (select count(*) from pg_trigger
    where tgrelid='public.user_organizations'::regclass
      and tgname='trg_recalc_environment' and not tgisinternal) as trigger_existe,
  to_regprocedure('public._recalc_user_environment(bigint)') is not null as helper_existe,
  (select count(*) from public.backup_recalc_ambiente_20261201) as backup_linhas;

-- Heitor deve ter flag_producao = false e apenas vinculo demo ativo
select u.name, u."canAccessProdEnv" as flag_producao, u."canAccessTestEnv" as flag_homologacao,
       count(uo.id) filter (where uo.is_active and not o.is_demo) as vinculos_producao,
       count(uo.id) filter (where uo.is_active and o.is_demo) as vinculos_demo
from public.users u
left join public.user_organizations uo on uo.user_id=u.id
left join public.organizations o on o.id=uo.organization_id
where lower(u.name) like '%heitor%'
group by u.id, u.name;

select case
  when exists (select 1 from pg_trigger where tgrelid='public.user_organizations'::regclass
                and tgname='trg_recalc_environment' and not tgisinternal)
   and not exists (
     select 1 from public.users u
      where lower(u.name) like '%heitor%' and u."canAccessProdEnv"
   )
  then 'OK' else 'FALHA'
end as situacao;
