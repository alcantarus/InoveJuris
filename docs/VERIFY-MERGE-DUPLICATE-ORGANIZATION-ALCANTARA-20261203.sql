-- VERIFY — Merge/remover organização duplicada Alcântara Advocacia — 03/12/2026
-- Somente leitura.

select
  (select count(*) from public.organizations where id='1f60ab9f-0cf1-4799-9341-3384a1c3ffbe') as dup_org_existe,
  (select count(*) from public.organizations where id='eaf29983-1998-40a4-bd07-03ea09b4adfa') as canonica_existe,
  (select count(*) from public.user_organizations where organization_id='1f60ab9f-0cf1-4799-9341-3384a1c3ffbe') as dup_memberships,
  (select count(*) from public.audit_logs where organization_id='1f60ab9f-0cf1-4799-9341-3384a1c3ffbe') as dup_audit_logs,
  (select count(*) from public.user_organizations where organization_id='eaf29983-1998-40a4-bd07-03ea09b4adfa') as canonica_memberships,
  (select count(*) from public.backup_merge_duplicate_org_20261203) as backup_rows;

-- Esperado: dup_org_existe=0, canonica_existe=1, dup_memberships=0, dup_audit_logs=0, canonica_memberships=3, backup_rows>=3