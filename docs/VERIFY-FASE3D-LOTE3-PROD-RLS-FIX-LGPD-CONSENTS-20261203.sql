-- VERIFY — Fix conflito RLS lgpd_consents — 03/12/2026
-- Somente leitura.
with found as (
  select policyname, permissive, cmd, qual, with_check
  from pg_policies
  where schemaname='public' and tablename='lgpd_consents'
)
select
  case
    when not exists (select 1 from found where policyname in ('lgpd_consents delete none','lgpd_consents insert none','lgpd_consents update none'))
     and exists (select 1 from found where policyname='lgpd_consents select tenant')
     and (select count(*) from found where policyname like 'L3 prod crud lgpd_consents %') = 4
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from found) as policies_total,
  (select count(*) from found where policyname like '%none%') as none_policies,
  (select count(*) from public.backup_fase3d_lote3_prod_rls_fix_lgpd_20261203) as backup_rows;