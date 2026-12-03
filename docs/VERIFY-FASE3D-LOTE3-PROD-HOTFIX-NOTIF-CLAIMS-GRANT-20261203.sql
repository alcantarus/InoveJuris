-- VERIFY — Hotfix grant _rls_claims — 03/12/2026
select proname, has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname='public'
  and proname in ('_rls_claims','_rls_is_superadmin','_rls_user_id','_rls_session_id','_rls_environment')
order by proname;
