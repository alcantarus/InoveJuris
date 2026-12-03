-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6G v2 (Notifications) — 03/12/2026
-- Somente leitura.
with found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname = 'public'
    and tablename = 'notifications'
    and policyname like 'L3 prod crud notifications %'
)
select case
         when (select count(*) from found) = 4
          and (select count(*) from found where permissive='RESTRICTIVE') = 4
          and (select count(*) from found where coalesce(qual,'') ilike '%_rls_claims()%>%>''sub''%' or coalesce(with_check,'') ilike '%_rls_claims()%>%>''sub''%') = 4
          and (select count(*) from found where coalesce(qual,'') ilike '%_rls_user_id%' or coalesce(with_check,'') ilike '%_rls_user_id%') = 0
          and (select count(*) from found where coalesce(qual,'') ilike '%user_can%' or coalesce(with_check,'') ilike '%user_can%') = 0
         then 'OK' else 'INVESTIGAR'
       end as situacao,
       (select count(*) from found) as policies_encontradas;
