-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 4A — 03/12/2026
-- Tabelas: leads, products, product_diseases, law_areas, diseases, indicators, indicator_tokens.
-- Escopo: environment='production'. Test NÃO afetado.
-- Diferenças vs 4A test: usa chaves granulares novas (diseases.*, indicators.create/update/delete,
-- products.delete) criadas no alinhamento granular 20261203.
-- PREPARADO, NÃO EXECUTADO.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda4a_20261203 (
  id bigserial primary key, capturado_em timestamptz not null default now(),
  tabela text not null, policyname text not null, cmd text not null, definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda4a_20261203 (tabela,policyname,cmd,definicao)
select p.tablename,p.policyname,p.cmd,jsonb_build_object('schemaname',p.schemaname,'tablename',p.tablename,'policyname',p.policyname,'permissive',p.permissive,'roles',p.roles,'cmd',p.cmd,'qual',p.qual,'with_check',p.with_check)::text
from pg_policies p
where p.schemaname='public' and p.tablename in ('leads','products','product_diseases','law_areas','diseases','indicators','indicator_tokens')
  and not exists (select 1 from public.backup_fase3d_lote3_prod_rls_onda4a_20261203 b where b.tabela=p.tablename and b.policyname=p.policyname and b.cmd=p.cmd);

do $guard$ begin
  if exists (select 1 from pg_policies where schemaname='public' and policyname in (
    'L3 prod crud leads select','L3 prod crud leads insert','L3 prod crud leads update',
    'L3 prod crud products select','L3 prod crud products insert','L3 prod crud products update','L3 prod crud products delete',
    'L3 prod crud product_diseases select','L3 prod crud product_diseases insert','L3 prod crud product_diseases update',
    'L3 prod crud law_areas select','L3 prod crud law_areas insert','L3 prod crud law_areas update',
    'L3 prod crud diseases select','L3 prod crud diseases insert','L3 prod crud diseases update','L3 prod crud diseases delete',
    'L3 prod crud indicators select','L3 prod crud indicators insert','L3 prod crud indicators update','L3 prod crud indicators delete',
    'L3 prod crud indicator_tokens insert','L3 prod crud indicator_tokens update'
  )) then raise exception 'Abortado: policies L3 prod 4A já existem. Rode ROLLBACK antes de reaplicar.'; end if;
end $guard$;

-- leads
create policy "L3 prod crud leads select" on public.leads as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('leads.read'));
create policy "L3 prod crud leads insert" on public.leads as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('leads.create'));
create policy "L3 prod crud leads update" on public.leads as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('leads.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('leads.update'));

-- products
create policy "L3 prod crud products select" on public.products as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('products.read'));
create policy "L3 prod crud products insert" on public.products as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('products.create'));
create policy "L3 prod crud products update" on public.products as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('products.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('products.update'));
create policy "L3 prod crud products delete" on public.products as restrictive for delete to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('products.delete'));

-- product_diseases (sub-recurso de products)
create policy "L3 prod crud product_diseases select" on public.product_diseases as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('products.read'));
create policy "L3 prod crud product_diseases insert" on public.product_diseases as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('products.create') or public.user_can('products.update'));
create policy "L3 prod crud product_diseases update" on public.product_diseases as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('products.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('products.update'));

-- law_areas (sub-recurso de products)
create policy "L3 prod crud law_areas select" on public.law_areas as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('products.read'));
create policy "L3 prod crud law_areas insert" on public.law_areas as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('products.create'));
create policy "L3 prod crud law_areas update" on public.law_areas as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('products.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('products.update'));

-- diseases (módulo próprio diseases.*)
create policy "L3 prod crud diseases select" on public.diseases as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('diseases.read'));
create policy "L3 prod crud diseases insert" on public.diseases as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('diseases.create'));
create policy "L3 prod crud diseases update" on public.diseases as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('diseases.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('diseases.update'));
create policy "L3 prod crud diseases delete" on public.diseases as restrictive for delete to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('diseases.delete'));

-- indicators (chaves granulares)
create policy "L3 prod crud indicators select" on public.indicators as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('indicators.read'));
create policy "L3 prod crud indicators insert" on public.indicators as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('indicators.create'));
create policy "L3 prod crud indicators update" on public.indicators as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('indicators.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('indicators.update'));
create policy "L3 prod crud indicators delete" on public.indicators as restrictive for delete to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('indicators.delete'));

-- indicator_tokens (gestão de acesso; select segue política existente; escrita exige indicators.update)
create policy "L3 prod crud indicator_tokens insert" on public.indicator_tokens as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('indicators.update') or public.user_can('indicators.create'));
create policy "L3 prod crud indicator_tokens update" on public.indicator_tokens as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('indicators.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('indicators.update'));

notify pgrst,'reload schema';
commit;
