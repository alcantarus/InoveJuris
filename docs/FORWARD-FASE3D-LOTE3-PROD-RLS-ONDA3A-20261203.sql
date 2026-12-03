-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 3A — 03/12/2026
-- Tabelas: process_deadlines (prazos.*), publications (publicacoes.*).
-- Escopo: environment='production'. Test NÃO afetado.
-- Diferença vs piloto 3A test: inclui deadlines delete (prazos.delete) pois a
-- chave foi criada no alinhamento granular 20261203.
-- PREPARADO, NÃO EXECUTADO.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda3a_20261203 (
  id bigserial primary key, capturado_em timestamptz not null default now(),
  tabela text not null, policyname text not null, cmd text not null, definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda3a_20261203 (tabela,policyname,cmd,definicao)
select p.tablename,p.policyname,p.cmd,jsonb_build_object('schemaname',p.schemaname,'tablename',p.tablename,'policyname',p.policyname,'permissive',p.permissive,'roles',p.roles,'cmd',p.cmd,'qual',p.qual,'with_check',p.with_check)::text
from pg_policies p
where p.schemaname='public' and p.tablename in ('process_deadlines','publications')
  and not exists (select 1 from public.backup_fase3d_lote3_prod_rls_onda3a_20261203 b where b.tabela=p.tablename and b.policyname=p.policyname and b.cmd=p.cmd);

do $guard$ begin
  if exists (select 1 from pg_policies where schemaname='public' and policyname in (
    'L3 prod crud deadlines select','L3 prod crud deadlines insert','L3 prod crud deadlines update','L3 prod crud deadlines delete',
    'L3 prod crud publications select','L3 prod crud publications insert','L3 prod crud publications update'
  )) then raise exception 'Abortado: policies L3 prod 3A já existem. Rode ROLLBACK antes de reaplicar.'; end if;
end $guard$;

-- process_deadlines (prazos.*)
create policy "L3 prod crud deadlines select" on public.process_deadlines as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('prazos.read'));
create policy "L3 prod crud deadlines insert" on public.process_deadlines as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('prazos.create'));
create policy "L3 prod crud deadlines update" on public.process_deadlines as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('prazos.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('prazos.update'));
create policy "L3 prod crud deadlines delete" on public.process_deadlines as restrictive for delete to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('prazos.delete'));

-- publications (publicacoes.*)
create policy "L3 prod crud publications select" on public.publications as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('publicacoes.read'));
create policy "L3 prod crud publications insert" on public.publications as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('publicacoes.create'));
create policy "L3 prod crud publications update" on public.publications as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('publicacoes.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('publicacoes.update'));

notify pgrst,'reload schema';
commit;
