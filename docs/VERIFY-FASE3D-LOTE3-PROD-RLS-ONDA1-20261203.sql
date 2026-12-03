-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 1 — 03/12/2026
-- Somente leitura.

-- 1) Backup
select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda1_20261203;

-- 2) Policies criadas
select tablename, policyname, permissive, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and policyname like 'L3 prod crud %'
order by tablename, cmd, policyname;

-- 3) Resumo/gate
with expected(name) as (
  values
    ('L3 prod crud clients select'),('L3 prod crud clients insert'),('L3 prod crud clients update'),('L3 prod crud clients delete'),
    ('L3 prod crud contracts select'),('L3 prod crud contracts insert'),('L3 prod crud contracts update'),('L3 prod crud contracts delete'),
    ('L3 prod crud processes select'),('L3 prod crud processes insert'),('L3 prod crud processes update'),('L3 prod crud processes delete')
),
found as (
  select policyname, tablename, permissive, cmd, qual, with_check
  from pg_policies
  where schemaname='public' and policyname like 'L3 prod crud %'
)
select
  case
    when (select count(*) from found) = 12
     and (select count(*) from found where permissive='RESTRICTIVE') = 12
     and (select count(*) from found f join expected e on e.name=f.policyname) = 12
     and (select count(*) from found where coalesce(qual,'') ilike '%environment%production%' or coalesce(with_check,'') ilike '%environment%production%') = 12
     and (select count(*) from public.backup_fase3d_lote3_prod_rls_onda1_20261203) >= 9
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where permissive='RESTRICTIVE') as restritivas,
  (select count(*) from found where coalesce(qual,'') ilike '%environment%production%' or coalesce(with_check,'') ilike '%environment%production%') as escopadas_prod,
  (select count(*) from public.backup_fase3d_lote3_prod_rls_onda1_20261203) as backup_rows;
