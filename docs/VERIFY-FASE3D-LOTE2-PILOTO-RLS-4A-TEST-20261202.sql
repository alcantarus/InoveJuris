-- VERIFY — Fase 3D Lote 2 Piloto RLS 4A (TEST) — 02/12/2026
select count(*) as backup_rows from public.backup_fase3d_lote2_piloto_rls_4a_test_20261202;
select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies where schemaname='public' and policyname in (
  'L2 test crud leads select','L2 test crud leads insert','L2 test crud leads update',
  'L2 test crud products select','L2 test crud products insert','L2 test crud products update',
  'L2 test crud product_diseases select','L2 test crud product_diseases insert','L2 test crud product_diseases update',
  'L2 test crud law_areas select','L2 test crud law_areas insert','L2 test crud law_areas update',
  'L2 test crud diseases select','L2 test crud diseases insert','L2 test crud diseases update','L2 test crud diseases delete',
  'L2 test crud indicators select','L2 test crud indicators insert','L2 test crud indicators update','L2 test crud indicators delete',
  'L2 test crud indicator_tokens insert','L2 test crud indicator_tokens update'
) order by tablename, cmd;
with expected(name) as (values
  ('L2 test crud leads select'),('L2 test crud leads insert'),('L2 test crud leads update'),
  ('L2 test crud products select'),('L2 test crud products insert'),('L2 test crud products update'),
  ('L2 test crud product_diseases select'),('L2 test crud product_diseases insert'),('L2 test crud product_diseases update'),
  ('L2 test crud law_areas select'),('L2 test crud law_areas insert'),('L2 test crud law_areas update'),
  ('L2 test crud diseases select'),('L2 test crud diseases insert'),('L2 test crud diseases update'),('L2 test crud diseases delete'),
  ('L2 test crud indicators select'),('L2 test crud indicators insert'),('L2 test crud indicators update'),('L2 test crud indicators delete'),
  ('L2 test crud indicator_tokens insert'),('L2 test crud indicator_tokens update')
), found as (select policyname, permissive, qual, with_check from pg_policies where schemaname='public' and policyname in (select name from expected))
select case when (select count(*) from found)=22 and (select count(*) from found where permissive='RESTRICTIVE')=22
  and (select count(*) from found where coalesce(qual,'') ilike '%environment%test%' or coalesce(with_check,'') ilike '%environment%test%')=22
  then 'OK' else 'INVESTIGAR' end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from public.backup_fase3d_lote2_piloto_rls_4a_test_20261202) as backup_rows;
