-- VERIFY — Fase 3D Lote 2 Piloto RLS restritiva (TEST) — 02/12/2026
-- Somente leitura.

-- 1) Backup
select count(*) as backup_rows
from public.backup_fase3d_lote2_piloto_rls_20261202;

-- 2) Policies criadas
select tablename, policyname, permissive, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and policyname like 'L2 test crud %'
order by tablename, cmd, policyname;

-- 3) Resumo/gate
with expected(name) as (
  values
    ('L2 test crud clients select'),('L2 test crud clients insert'),('L2 test crud clients update'),('L2 test crud clients delete'),
    ('L2 test crud contracts select'),('L2 test crud contracts insert'),('L2 test crud contracts update'),('L2 test crud contracts delete'),
    ('L2 test crud processes select'),('L2 test crud processes insert'),('L2 test crud processes update'),('L2 test crud processes delete')
),
found as (
  select policyname, tablename, permissive, cmd, qual, with_check
  from pg_policies
  where schemaname='public' and policyname like 'L2 test crud %'
)
select
  case
    when (select count(*) from found) = 12
     and (select count(*) from found where permissive='RESTRICTIVE') = 12
     and (select count(*) from found f join expected e on e.name=f.policyname) = 12
     and (select count(*) from found where coalesce(qual,'') ilike '%environment%test%' or coalesce(with_check,'') ilike '%environment%test%') = 12
     and (select count(*) from public.backup_fase3d_lote2_piloto_rls_20261202) >= 9
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where permissive='RESTRICTIVE') as restritivas,
  (select count(*) from found where coalesce(qual,'') ilike '%environment%test%' or coalesce(with_check,'') ilike '%environment%test%') as escopadas_test,
  (select count(*) from public.backup_fase3d_lote2_piloto_rls_20261202) as backup_rows;