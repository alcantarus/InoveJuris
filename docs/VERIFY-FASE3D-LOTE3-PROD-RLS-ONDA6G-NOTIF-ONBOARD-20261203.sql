-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6G (Notifications/Onboarding tokens) — 03/12/2026
-- Somente leitura. 8 policies esperadas.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda6g_20261203;

select tablename, policyname, permissive, cmd
from pg_policies
where schemaname = 'public'
  and policyname in (
    'L3 prod crud notifications select','L3 prod crud notifications insert','L3 prod crud notifications update','L3 prod crud notifications delete',
    'L3 prod crud client_onboarding_tokens select','L3 prod crud client_onboarding_tokens insert','L3 prod crud client_onboarding_tokens update','L3 prod crud client_onboarding_tokens delete'
  )
order by tablename, cmd, policyname;

with expected(name) as (values
  ('L3 prod crud notifications select'),('L3 prod crud notifications insert'),('L3 prod crud notifications update'),('L3 prod crud notifications delete'),
  ('L3 prod crud client_onboarding_tokens select'),('L3 prod crud client_onboarding_tokens insert'),('L3 prod crud client_onboarding_tokens update'),('L3 prod crud client_onboarding_tokens delete')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname = 'public' and policyname in (select name from expected)
)
select case
         when (select count(*) from found) = 8
          and (select count(*) from found where permissive = 'RESTRICTIVE') = 8
          and (select count(*) from found
               where coalesce(qual, '') ilike '%environment%production%'
                  or coalesce(with_check, '') ilike '%environment%production%') = 8
          and exists (select 1 from found where policyname='L3 prod crud notifications select' and coalesce(qual,'') ilike '%_rls_user_id%')
          and exists (select 1 from found where policyname='L3 prod crud client_onboarding_tokens select' and coalesce(qual,'') ilike '%_rls_access_token%')
         then 'OK' else 'INVESTIGAR'
       end as situacao,
       (select count(*) from found) as policies_encontradas,
       (select count(*) from found where permissive = 'RESTRICTIVE') as restritivas,
       (select count(*) from public.backup_fase3d_lote3_prod_rls_onda6g_20261203) as backup_rows;
