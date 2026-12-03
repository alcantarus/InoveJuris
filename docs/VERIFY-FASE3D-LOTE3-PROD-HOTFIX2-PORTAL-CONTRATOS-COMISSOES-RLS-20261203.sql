-- VERIFY — Hotfix2 Fase 3D Lote 3: portal indicador contracts/commission_payments — 03/12/2026
-- Somente leitura.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_hotfix2_portal_ctr_cp_20261203;

select tablename, policyname, permissive, cmd, qual
from pg_policies
where schemaname = 'public'
  and tablename in ('contracts', 'commission_payments')
  and policyname = 'P0 portal indicador'
order by tablename;

with found as (
  select tablename, policyname, permissive, cmd, qual
  from pg_policies
  where schemaname = 'public'
    and tablename in ('contracts', 'commission_payments')
    and policyname = 'P0 portal indicador'
    and cmd = 'SELECT'
)
select
  case
    when (select count(*) from found) = 2
     and (select count(*) from found where permissive = 'PERMISSIVE') = 2
     and (select count(*) from found where coalesce(qual,'') ilike '%_rls_portal_indicator_id%') = 2
     and (select count(*) from found where coalesce(qual,'') ilike '%indicator_id%') = 2
     and (select count(*) from found where coalesce(qual,'') ilike '%_rls_can_access%') = 0
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where coalesce(qual,'') ilike '%_rls_portal_indicator_id%') as com_portal_scope,
  (select count(*) from found where coalesce(qual,'') ilike '%_rls_can_access%') as com_rls_can_access;
