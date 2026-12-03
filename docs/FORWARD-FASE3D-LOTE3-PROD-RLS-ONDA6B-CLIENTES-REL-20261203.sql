-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6B (Clientes relacionados) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Onda 6B: client_tags, client_interactions, client_relationships.
-- Mapeamento conservador: sub-recursos de clientes -> clients.read/create/update/delete.
-- Escopo: environment='production'. Test NÃO afetado.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda6b_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda6b_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('client_tags', 'client_interactions', 'client_relationships')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda6b_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L3 prod crud client_tags select','L3 prod crud client_tags insert','L3 prod crud client_tags update','L3 prod crud client_tags delete',
        'L3 prod crud client_interactions select','L3 prod crud client_interactions insert','L3 prod crud client_interactions update','L3 prod crud client_interactions delete',
        'L3 prod crud client_relationships select','L3 prod crud client_relationships insert','L3 prod crud client_relationships update','L3 prod crud client_relationships delete'
      )
  ) then
    raise exception 'Abortado: policies L3 prod Onda 6B já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- client_tags (clients.*)
create policy "L3 prod crud client_tags select" on public.client_tags as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.read'));
create policy "L3 prod crud client_tags insert" on public.client_tags as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('clients.create') or public.user_can('clients.update'));
create policy "L3 prod crud client_tags update" on public.client_tags as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update'));
create policy "L3 prod crud client_tags delete" on public.client_tags as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update') or public.user_can('clients.delete'));

-- client_interactions (clients.*)
create policy "L3 prod crud client_interactions select" on public.client_interactions as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.read'));
create policy "L3 prod crud client_interactions insert" on public.client_interactions as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('clients.create') or public.user_can('clients.update'));
create policy "L3 prod crud client_interactions update" on public.client_interactions as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update'));
create policy "L3 prod crud client_interactions delete" on public.client_interactions as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update') or public.user_can('clients.delete'));

-- client_relationships (clients.*)
create policy "L3 prod crud client_relationships select" on public.client_relationships as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.read'));
create policy "L3 prod crud client_relationships insert" on public.client_relationships as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('clients.create') or public.user_can('clients.update'));
create policy "L3 prod crud client_relationships update" on public.client_relationships as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update'));
create policy "L3 prod crud client_relationships delete" on public.client_relationships as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update') or public.user_can('clients.delete'));

notify pgrst, 'reload schema';

commit;
