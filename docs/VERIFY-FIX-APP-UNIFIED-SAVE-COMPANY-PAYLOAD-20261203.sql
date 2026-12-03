-- VERIFY — Fix _auth_company_payload ausente — 03/12/2026
select
  pg_get_functiondef(p.oid) like '%_auth_company_payload%' as still_uses_helper,
  pg_get_functiondef(p.oid) like '%jsonb_build_object(%' as has_jsonb
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='app_unified_save_company'
  and pg_get_function_identity_arguments(p.oid) like '%p_slug%';