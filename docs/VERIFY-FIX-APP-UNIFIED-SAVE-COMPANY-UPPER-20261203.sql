-- VERIFY — Fix upper() em app_unified_save_company — 03/12/2026
select
  pg_get_functiondef(p.oid) like '%upper(btrim(coalesce(p_uf, ''''))), '''')%' as upper_fix_ok,
  pg_get_functiondef(p.oid) like '%upper(btrim(coalesce(p_uf, '''')), ''''), '''')%' as old_bug_present
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='app_unified_save_company'
  and pg_get_function_identity_arguments(p.oid) like '%p_slug%';