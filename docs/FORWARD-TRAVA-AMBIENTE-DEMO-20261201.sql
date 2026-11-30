-- FORWARD — trava de ambiente: usuario vinculado SOMENTE a empresa de homologacao
--   nao pode ter canAccessProdEnv = true (01/12/2026).
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: cria o helper public._enforce_demo_environment() e um trigger
--   BEFORE INSERT OR UPDATE em public.users que desliga "canAccessProdEnv"
--   quando TODOS os vinculos ativos do usuario sao com organizacoes is_demo=true
--   e ele nao e superadmin.
-- O que NAO muda: nenhuma RPC existente, nenhuma policy, nenhum dado de negocio.
--   Usuarios com qualquer vinculo de producao permanecem inalterados.
--   Superadministradores permanecem inalterados.
-- Backup: public.backup_trava_ambiente_demo_20261201 (contagens anteriores).
-- Para desfazer: ROLLBACK-TRAVA-AMBIENTE-DEMO-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_trava_ambiente_demo_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  total_usuarios integer,
  total_com_producao integer
);

insert into public.backup_trava_ambiente_demo_20261201 (total_usuarios,total_com_producao)
select (select count(*) from public.users),
       (select count(*) from public.users where "canAccessProdEnv")
where not exists (select 1 from public.backup_trava_ambiente_demo_20261201);

create or replace function public._enforce_demo_environment()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_tem_producao boolean := false;
  v_tem_demo boolean := false;
begin
  if coalesce(new.is_superadmin,false) then
    return new;
  end if;

  select
    bool_or(coalesce(o.is_demo,false) = false),
    bool_or(coalesce(o.is_demo,false) = true)
  into v_tem_producao, v_tem_demo
  from public.user_organizations uo
  join public.organizations o on o.id = uo.organization_id
  where uo.user_id = new.id and uo.is_active;

  if v_tem_demo and not v_tem_producao then
    new."canAccessProdEnv" := false;
    new."canAccessTestEnv" := true;
  end if;

  return new;
end $$;

drop trigger if exists trg_enforce_demo_environment on public.users;
create trigger trg_enforce_demo_environment
before insert or update of "canAccessProdEnv", "canAccessTestEnv", is_superadmin
on public.users
for each row execute function public._enforce_demo_environment();

commit;
