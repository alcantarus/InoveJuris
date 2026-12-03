-- VERIFY — Hotfix Fase 3D Lote 3: RLS indicators select portal produção — 03/12/2026
-- Somente leitura.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_hotfix_indicators_portal_20261203;

select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename = 'indicators'
  and policyname = 'L3 prod crud indicators select';

with found as (
  select policyname, permissive, cmd, qual, with_check
  from pg_policies
  where schemaname = 'public'
    and tablename = 'indicators'
    and policyname = 'L3 prod crud indicators select'
)
select
  case
    when (select count(*) from found) = 1
     and (select count(*) from found where permissive = 'RESTRICTIVE' and cmd = 'SELECT') = 1
     and (select count(*) from found where coalesce(qual,'') ilike '%user_can%indicators.read%') = 1
     and (select count(*) from found where coalesce(qual,'') ilike '%_rls_portal_indicator_id%') = 1
     and (select count(*) from found where coalesce(qual,'') ilike '%environment%production%') = 1
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where coalesce(qual,'') ilike '%_rls_portal_indicator_id%') as tem_bypass_portal,
  (select count(*) from found where coalesce(qual,'') ilike '%user_can%indicators.read%') as tem_user_can;
