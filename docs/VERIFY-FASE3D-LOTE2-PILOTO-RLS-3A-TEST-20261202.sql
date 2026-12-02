-- VERIFY — Fase 3D Lote 2 Piloto RLS 3A (TEST) — 02/12/2026
select count(*) as backup_rows from public.backup_fase3d_lote2_piloto_rls_3a_20261202;
select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies where schemaname='public' and policyname in (
  'L2 test crud deadlines select','L2 test crud deadlines insert','L2 test crud deadlines update',
  'L2 test crud publications select','L2 test crud publications insert','L2 test crud publications update'
) order by tablename, cmd;
with expected(name) as (values
  ('L2 test crud deadlines select'),('L2 test crud deadlines insert'),('L2 test crud deadlines update'),
  ('L2 test crud publications select'),('L2 test crud publications insert'),('L2 test crud publications update')
), found as (select policyname, permissive, qual, with_check from pg_policies where schemaname='public' and policyname in (select name from expected))
select case when (select count(*) from found)=6 and (select count(*) from found where permissive='RESTRICTIVE')=6
  and (select count(*) from found where coalesce(qual,'') ilike '%environment%test%' or coalesce(with_check,'') ilike '%environment%test%')=6
  then 'OK' else 'INVESTIGAR' end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from public.backup_fase3d_lote2_piloto_rls_3a_20261202) as backup_rows;
