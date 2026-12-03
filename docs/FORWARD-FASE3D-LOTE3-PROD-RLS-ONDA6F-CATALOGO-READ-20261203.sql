-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6F (Catálogo/Leitura) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Onda 6F (conservadora, somente SELECT restritivo):
--   - legal_contracts          -> contracts.read
--   - legal_contract_workflow  -> contracts.read
--   - permissions              -> settings.read ou users.read
--   - roles                    -> settings.read ou users.read
--   - role_permissions         -> settings.read ou users.read
--   - user_roles               -> settings.read ou users.read
--
-- Tabelas já possuem P0 somente leitura / catálogo; não adiciona write policies.
-- Escopo: environment='production'. Test NÃO afetado.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda6f_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda6f_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('legal_contracts', 'legal_contract_workflow', 'permissions', 'roles', 'role_permissions', 'user_roles')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda6f_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L3 prod crud legal_contracts select',
        'L3 prod crud legal_contract_workflow select',
        'L3 prod crud permissions select',
        'L3 prod crud roles select',
        'L3 prod crud role_permissions select',
        'L3 prod crud user_roles select'
      )
  ) then
    raise exception 'Abortado: policies L3 prod Onda 6F já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

create policy "L3 prod crud legal_contracts select" on public.legal_contracts as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('contracts.read'));

create policy "L3 prod crud legal_contract_workflow select" on public.legal_contract_workflow as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('contracts.read'));

create policy "L3 prod crud permissions select" on public.permissions as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.read') or public.user_can('users.read'));

create policy "L3 prod crud roles select" on public.roles as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.read') or public.user_can('users.read'));

create policy "L3 prod crud role_permissions select" on public.role_permissions as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.read') or public.user_can('users.read'));

create policy "L3 prod crud user_roles select" on public.user_roles as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.read') or public.user_can('users.read'));

notify pgrst, 'reload schema';

commit;
