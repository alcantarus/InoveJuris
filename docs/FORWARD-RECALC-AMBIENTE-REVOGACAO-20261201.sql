-- FORWARD — recalcula flag de ambiente quando vinculo muda (01/12/2026)
-- Motivo: canAccessProdEnv ficava true mesmo apos revogar o ultimo vinculo
--   com empresa de producao, porque o trigger so rodava em UPDATE de users.
-- O que muda: cria helper public._recalc_user_environment(bigint) e trigger
--   AFTER INSERT OR UPDATE OR DELETE em user_organizations.
--   Se nao houver vinculo ativo com empresa is_demo=false, desliga
--   canAccessProdEnv. Se houver qualquer vinculo ativo, garante
--   canAccessTestEnv=true. Nao mexe em superadmin nem em outras flags.
-- O que NAO muda: nenhuma policy, RPC ou dado de negocio.
-- BACKUP: tabela com contagens anteriores.
-- Para desfazer: ROLLBACK-RECALC-AMBIENTE-REVOGACAO-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_recalc_ambiente_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  total_com_producao integer,
  total_sem_vinculo integer
);

insert into public.backup_recalc_ambiente_20261201 (total_com_producao,total_sem_vinculo)
select
  (select count(*) from public.users where "canAccessProdEnv"),
  (select count(*) from public.users u
    where not exists (select 1 from public.user_organizations uo
                       where uo.user_id=u.id and uo.is_active))
where not exists (select 1 from public.backup_recalc_ambiente_20261201);

create or replace function public._recalc_user_environment(p_user_id bigint)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_prod boolean := false;
  v_demo boolean := false;
begin
  if p_user_id is null then return; end if;

  select
    bool_or(coalesce(o.is_demo,false) = false),
    bool_or(coalesce(o.is_demo,false) = true)
  into v_prod, v_demo
  from public.user_organizations uo
  join public.organizations o on o.id=uo.organization_id
  where uo.user_id=p_user_id and uo.is_active;

  update public.users u
     set "canAccessProdEnv" = case
           when coalesce(u.is_superadmin,false) then u."canAccessProdEnv"
           when v_prod then true
           else false
         end,
         "canAccessTestEnv" = case
           when coalesce(u.is_superadmin,false) then u."canAccessTestEnv"
           when v_demo or v_prod then true
           else u."canAccessTestEnv"
         end
   where u.id=p_user_id;
end $$;

create or replace function public._trg_recalc_environment()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._recalc_user_environment(coalesce(new.user_id, old.user_id));
  return null;
end $$;

drop trigger if exists trg_recalc_environment on public.user_organizations;
create trigger trg_recalc_environment
after insert or update or delete on public.user_organizations
for each row execute function public._trg_recalc_environment();

-- Recalculo inicial de todos os usuarios com vinculo (corrige o estado atual)
do $fix$
declare r record;
begin
  for r in select distinct user_id from public.user_organizations loop
    perform public._recalc_user_environment(r.user_id);
  end loop;
end
$fix$;

commit;
