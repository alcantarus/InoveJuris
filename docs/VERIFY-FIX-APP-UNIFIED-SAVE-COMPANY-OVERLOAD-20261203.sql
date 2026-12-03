-- VERIFY — Remove overload ambíguo de app_unified_save_company — 03/12/2026
select p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'app_unified_save_company'
order by args;