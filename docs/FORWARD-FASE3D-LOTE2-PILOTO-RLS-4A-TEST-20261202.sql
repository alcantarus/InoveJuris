-- FORWARD — Fase 3D Lote 2 Piloto RLS 4A (TEST) — 02/12/2026
-- Onda 4A (Módulos menores): leads, products (+ product_diseases, law_areas),
-- diseases, indicators e indicator_tokens. Escopo: environment='test' apenas.
-- PREPARADO, NÃO EXECUTADO.
begin;
create table if not exists public.backup_fase3d_lote2_piloto_rls_4a_test_20261202 (
  id bigserial primary key, capturado_em timestamptz not null default now(),
  tabela text not null, policyname text not null, cmd text not null, definicao text not null
);
insert into public.backup_fase3d_lote2_piloto_rls_4a_test_20261202 (tabela,policyname,cmd,definicao)
select p.tablename,p.policyname,p.cmd,jsonb_build_object('schemaname',p.schemaname,'tablename',p.tablename,'policyname',p.policyname,'permissive',p.permissive,'roles',p.roles,'cmd',p.cmd,'qual',p.qual,'with_check',p.with_check)::text
from pg_policies p
where p.schemaname='public' and p.tablename in ('leads','products','product_diseases','law_areas','diseases','indicators','indicator_tokens')
  and not exists (select 1 from public.backup_fase3d_lote2_piloto_rls_4a_test_20261202 b where b.tabela=p.tablename and b.policyname=p.policyname and b.cmd=p.cmd);

do $guard$ begin
  if exists (select 1 from pg_policies where schemaname='public' and policyname in (
    'L2 test crud leads select','L2 test crud leads insert','L2 test crud leads update',
    'L2 test crud products select','L2 test crud products insert','L2 test crud products update',
    'L2 test crud product_diseases select','L2 test crud product_diseases insert','L2 test crud product_diseases update',
    'L2 test crud law_areas select','L2 test crud law_areas insert','L2 test crud law_areas update',
    'L2 test crud diseases select','L2 test crud diseases insert','L2 test crud diseases update','L2 test crud diseases delete',
    'L2 test crud indicators select','L2 test crud indicators insert','L2 test crud indicators update','L2 test crud indicators delete',
    'L2 test crud indicator_tokens insert','L2 test crud indicator_tokens update'
  )) then raise exception 'Abortado: policies L2 4A já existem. Rode ROLLBACK antes de reaplicar.'; end if;
end $guard$;

-- leads (leads.*; sem delete no catálogo CRUD)
create policy "L2 test crud leads select" on public.leads as restrictive for select to public
using (coalesce(environment,'production') <> 'test' or public.user_can('leads.read'));
create policy "L2 test crud leads insert" on public.leads as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('leads.create'));
create policy "L2 test crud leads update" on public.leads as restrictive for update to public
using (coalesce(environment,'production') <> 'test' or public.user_can('leads.update'))
with check (coalesce(environment,'production') <> 'test' or public.user_can('leads.update'));

-- products (products.*; delete mapeado na UI para products.update)
create policy "L2 test crud products select" on public.products as restrictive for select to public
using (coalesce(environment,'production') <> 'test' or public.user_can('products.read'));
create policy "L2 test crud products insert" on public.products as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('products.create'));
create policy "L2 test crud products update" on public.products as restrictive for update to public
using (coalesce(environment,'production') <> 'test' or public.user_can('products.update'))
with check (coalesce(environment,'production') <> 'test' or public.user_can('products.update'));

-- product_diseases (ligação produto x CID; mesmo módulo products)
create policy "L2 test crud product_diseases select" on public.product_diseases as restrictive for select to public
using (coalesce(environment,'production') <> 'test' or public.user_can('products.read'));
create policy "L2 test crud product_diseases insert" on public.product_diseases as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('products.create'));
create policy "L2 test crud product_diseases update" on public.product_diseases as restrictive for update to public
using (coalesce(environment,'production') <> 'test' or public.user_can('products.update'))
with check (coalesce(environment,'production') <> 'test' or public.user_can('products.update'));

-- law_areas (áreas do direito; mesmo módulo products)
create policy "L2 test crud law_areas select" on public.law_areas as restrictive for select to public
using (coalesce(environment,'production') <> 'test' or public.user_can('products.read'));
create policy "L2 test crud law_areas insert" on public.law_areas as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('products.create'));
create policy "L2 test crud law_areas update" on public.law_areas as restrictive for update to public
using (coalesce(environment,'production') <> 'test' or public.user_can('products.update'))
with check (coalesce(environment,'production') <> 'test' or public.user_can('products.update'));

-- diseases (módulo acessado via /produtos -> family products.*)
create policy "L2 test crud diseases select" on public.diseases as restrictive for select to public
using (coalesce(environment,'production') <> 'test' or public.user_can('products.read'));
create policy "L2 test crud diseases insert" on public.diseases as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('products.create'));
create policy "L2 test crud diseases update" on public.diseases as restrictive for update to public
using (coalesce(environment,'production') <> 'test' or public.user_can('products.update'))
with check (coalesce(environment,'production') <> 'test' or public.user_can('products.update'));
create policy "L2 test crud diseases delete" on public.diseases as restrictive for delete to public
using (coalesce(environment,'production') <> 'test' or public.user_can('products.update'));

-- indicators (indicators.*; sem CRUD granular além de read no catálogo)
create policy "L2 test crud indicators select" on public.indicators as restrictive for select to public
using (coalesce(environment,'production') <> 'test' or public.user_can('indicators.read'));
create policy "L2 test crud indicators insert" on public.indicators as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('indicators.read'));
create policy "L2 test crud indicators update" on public.indicators as restrictive for update to public
using (coalesce(environment,'production') <> 'test' or public.user_can('indicators.read'))
with check (coalesce(environment,'production') <> 'test' or public.user_can('indicators.read'));
create policy "L2 test crud indicators delete" on public.indicators as restrictive for delete to public
using (coalesce(environment,'production') <> 'test' or public.user_can('indicators.read'));

-- indicator_tokens (gestão de acesso via family indicators; select segue público)
create policy "L2 test crud indicator_tokens insert" on public.indicator_tokens as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('indicators.read'));
create policy "L2 test crud indicator_tokens update" on public.indicator_tokens as restrictive for update to public
using (coalesce(environment,'production') <> 'test' or public.user_can('indicators.read'))
with check (coalesce(environment,'production') <> 'test' or public.user_can('indicators.read'));

notify pgrst,'reload schema';
commit;
