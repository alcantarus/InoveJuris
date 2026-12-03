-- VERIFY — Hardening grants break_glass_audits — 03/12/2026
select grantee, privilege_type
from information_schema.role_table_grants
where table_schema='public' and table_name='break_glass_audits'
  and grantee in ('anon','authenticated')
order by grantee, privilege_type;