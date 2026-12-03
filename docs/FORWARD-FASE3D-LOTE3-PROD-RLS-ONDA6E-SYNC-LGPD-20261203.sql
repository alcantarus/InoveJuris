-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6E (Sync/LGPD) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Onda 6E (mapeamento conservador):
--   - process_sync_log     -> processes.read / processes.update
--   - publication_sync_log -> publicacoes.read / publicacoes.update
--   - lgpd_consents        -> clients.read / clients.create / clients.update / clients.delete
--
-- Escopo: environment='production'. Test NÃO afetado.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda6e_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda6e_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('process_sync_log', 'publication_sync_log', 'lgpd_consents')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda6e_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L3 prod crud process_sync_log select','L3 prod crud process_sync_log insert','L3 prod crud process_sync_log update','L3 prod crud process_sync_log delete',
        'L3 prod crud publication_sync_log select','L3 prod crud publication_sync_log insert','L3 prod crud publication_sync_log update','L3 prod crud publication_sync_log delete',
        'L3 prod crud lgpd_consents select','L3 prod crud lgpd_consents insert','L3 prod crud lgpd_consents update','L3 prod crud lgpd_consents delete'
      )
  ) then
    raise exception 'Abortado: policies L3 prod Onda 6E já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- process_sync_log (processes.*)
create policy "L3 prod crud process_sync_log select" on public.process_sync_log as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('processes.read'));
create policy "L3 prod crud process_sync_log insert" on public.process_sync_log as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('processes.update') or public.user_can('processes.create'));
create policy "L3 prod crud process_sync_log update" on public.process_sync_log as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('processes.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('processes.update'));
create policy "L3 prod crud process_sync_log delete" on public.process_sync_log as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('processes.update'));

-- publication_sync_log (publicacoes.*)
create policy "L3 prod crud publication_sync_log select" on public.publication_sync_log as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('publicacoes.read'));
create policy "L3 prod crud publication_sync_log insert" on public.publication_sync_log as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('publicacoes.update') or public.user_can('publicacoes.create'));
create policy "L3 prod crud publication_sync_log update" on public.publication_sync_log as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('publicacoes.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('publicacoes.update'));
create policy "L3 prod crud publication_sync_log delete" on public.publication_sync_log as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('publicacoes.update'));

-- lgpd_consents (clients.*)
create policy "L3 prod crud lgpd_consents select" on public.lgpd_consents as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.read'));
create policy "L3 prod crud lgpd_consents insert" on public.lgpd_consents as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('clients.create') or public.user_can('clients.update'));
create policy "L3 prod crud lgpd_consents update" on public.lgpd_consents as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('clients.update'));
create policy "L3 prod crud lgpd_consents delete" on public.lgpd_consents as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('clients.delete') or public.user_can('clients.update'));

notify pgrst, 'reload schema';

commit;
