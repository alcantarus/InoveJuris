-- VERIFY/DESCOBERTA — Fase 3D Lote 3: policies em tabelas sensíveis pendentes — 03/12/2026
-- Somente leitura. Executar no SQL Editor.

select tablename, policyname, permissive, cmd, roles,
       qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'notifications',
    'client_onboarding_tokens',
    'legal_contracts',
    'legal_contract_workflow',
    'permissions',
    'roles',
    'role_permissions',
    'user_roles',
    'user_sessions',
    'trusted_devices',
    'login_attempts',
    'break_glass_audits',
    'lgpd_consents'
  )
order by tablename, permissive, cmd, policyname;
