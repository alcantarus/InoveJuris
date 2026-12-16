-- ============================================================================
-- SEGURANCA BANCO — VERIFY (16/12/2026) — SOMENTE LEITURA
-- Auditoria: A2 (menor), A3 (escrita direta financeira), A5 (anon onboarding),
-- A7/M12 (tabelas *_backup_* e grants das tabelas novas), A8 (dump das 21 RPCs
-- sem definicao versionada + views do portal), M11 (idempotencia md5/TTL).
-- Nao grava nada: so SELECT. Rode ANTES do FORWARD e guarde a saida inteira
-- (em especial as secoes 8 e 9: definicoes vivas para versionar no repo).
-- Banco unico: production/test sao valores de environment; organization_id
-- explicito. Nenhuma secao devolve dado de cliente: so estrutura e contagens.
-- ============================================================================

-- 1) Helpers de claim/RBAC existem? user_can da bypass para superadmin?
--    (a regra do menor A2 depende disso; o FORWARD tambem tenta a claim de
--    usuario, mas a definicao viva e a fonte da verdade)
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer, p.proconfig as config,
       pg_get_functiondef(p.oid) as definicao
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('_tenant_claim_organization_id', '_rls_environment',
                    '_rls_can_access', 'user_can', 'user_can_for',
                    'set_app_environment')
order by p.proname;

-- 2) Slug do menor existe? (sem ele o FORWARD aborta)
select slug from public.permissions
where slug in ('clients.minor.read', 'clients.read', 'clients.update',
               'receivables.update', 'cashflow.update', 'contracts.update')
order by slug;

-- 3) Colunas-chave de clients (tipo de isMinor/birthDate e colunas sensiveis)
select column_name, data_type, udt_name
from information_schema.columns
where table_schema = 'public' and table_name = 'clients'
  and column_name in ('id', 'isMinor', 'birthDate', 'inssPassword',
                      'organization_id', 'environment')
order by column_name;

-- 4) Menores por escopo (so contagem; isMinor ou nascimento < 18 anos)
select environment, organization_id, count(*) as menores
from public.clients
where coalesce("isMinor", false) = true
   or ("birthDate"::text ~ '^\d{4}-\d{2}-\d{2}'
       and left("birthDate"::text, 10)::date > current_date - interval '18 years')
group by environment, organization_id
order by environment, organization_id;

-- 5) Policies vivas das tabelas do pacote (A2/A3/A5) — conferir qual anon
--    de clients/client_onboarding_tokens antes de revogar
select tablename, policyname, cmd, permissive, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('clients', 'client_onboarding_tokens', 'contracts',
                    'installments', 'payments', 'commission_payments',
                    'installment_history', 'financial_transactions',
                    'financial_categories', 'bank_accounts', 'indicators',
                    'indicator_tokens', 'users', 'user_organizations',
                    'member_invites', 'partner_area_values',
                    'partner_vault_audit', 'app_idempotency_keys')
order by tablename, policyname;

-- 6) Grants de tabela (anon/authenticated/PUBLIC) nas tabelas do pacote e
--    em TODA tabela *_backup_*/*_bkp_* existente (A7) + flag de RLS
select c.relname as tabela, c.relrowsecurity as rls_ligada,
       coalesce(string_agg(g.grantee || ':' || g.privilege_type, ', '
                           order by g.grantee, g.privilege_type), '(sem grants)') as grants
from pg_class c
join pg_namespace ns on ns.oid = c.relnamespace and ns.nspname = 'public'
left join information_schema.role_table_grants g
  on g.table_schema = 'public' and g.table_name = c.relname
 and g.grantee in ('anon', 'authenticated', 'PUBLIC')
where c.relkind in ('r', 'p')
  and (c.relname in ('clients', 'client_onboarding_tokens', 'contracts',
                     'installments', 'payments', 'commission_payments',
                     'installment_history', 'financial_transactions',
                     'financial_categories', 'bank_accounts', 'indicators',
                     'indicator_tokens', 'users', 'user_organizations',
                     'organizations', 'member_invites', 'user_sessions',
                     'login_attempts', 'trusted_devices', 'audit_logs',
                     'backup_logs', 'system_settings', 'roles', 'permissions',
                     'permission_aliases', 'legal_area_catalog',
                     'client_relationships', 'client_roles',
                     'partner_supplier_profiles', 'partner_payables',
                     'partner_migration_conflicts', 'shared_custody_waivers',
                     'partner_alerts', 'partner_access_audit',
                     'partner_retention_config', 'partner_area_field_defs',
                     'partner_area_values', 'partner_vault_audit',
                     'contract_gps_guides', 'contract_gps_movements',
                     'contract_gps_events', 'app_idempotency_keys')
       or c.relname ~ '(^|_)(backup|bkp)(_|$)')
group by c.relname, c.relrowsecurity
order by c.relname;

-- 7) Grants de COLUNA e default privileges (M12: TRUNCATE/REFERENCES nao
--    passam por RLS; default privilege reabre tabela nova se nao revogar)
select table_name, column_name, grantee, privilege_type
from information_schema.column_privileges
where table_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC')
order by table_name, column_name, grantee;

select pg_get_userbyid(d.defaclrole) as dono, d.defaclnamespace::regnamespace as schema,
       d.defaclobjtype as tipo, d.defaclacl as acl
from pg_default_acl d
order by 1, 2, 3;

-- 8) A8 — DUMP das 21 RPCs sem definicao no repo + grants de EXECUTE.
--    Guardar a saida e versionar. Conferir: escopo environment+organization,
--    permissao do ator, teto de concessao, token de convite na lista.
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer, p.proconfig as config,
       coalesce(array_to_string(p.proacl, ', '), '(acl padrao)') as acl,
       pg_get_functiondef(p.oid) as definicao
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('app_create_member_invite', 'app_list_member_invites',
                    'app_resend_member_invite', 'app_org_invite_member',
                    'app_org_members', 'app_org_remove_member',
                    'app_org_update_member_role', 'app_multiarea_catalog_create',
                    'app_multiarea_catalog_deactivate',
                    'app_multiarea_catalog_update',
                    'app_multiarea_member_access_replace',
                    'app_multiarea_org_area_disable',
                    'app_multiarea_org_area_enable',
                    'app_register_commission_payment', 'app_validate_session',
                    'confirm_process_deadline', 'create_process_deadline',
                    'delete_process_deadline', 'update_process_deadline',
                    'grant_client_role', 'end_client_role')
order by p.proname;

-- 8b) Quais das 21 NAO existem no banco vivo (nome divergente = investigar)
select nome as rpc_ausente_no_banco
from unnest(array['app_create_member_invite', 'app_list_member_invites',
                  'app_resend_member_invite', 'app_org_invite_member',
                  'app_org_members', 'app_org_remove_member',
                  'app_org_update_member_role', 'app_multiarea_catalog_create',
                  'app_multiarea_catalog_deactivate',
                  'app_multiarea_catalog_update',
                  'app_multiarea_member_access_replace',
                  'app_multiarea_org_area_disable',
                  'app_multiarea_org_area_enable',
                  'app_register_commission_payment', 'app_validate_session',
                  'confirm_process_deadline', 'create_process_deadline',
                  'delete_process_deadline', 'update_process_deadline',
                  'grant_client_role', 'end_client_role']) as nome
where not exists (select 1 from pg_proc p
                  where p.pronamespace = 'public'::regnamespace
                    and p.proname = nome)
order by nome;

-- 9) A8 — Views do portal e de responsaveis: definicao, security_invoker,
--    grants (view sem invoker le com privilegio do dono e pula a RLS)
select c.relname as view, c.reloptions,
       coalesce(array_to_string(c.relacl, ', '), '(acl padrao)') as acl,
       pg_get_viewdef(c.oid, true) as definicao
from pg_class c
join pg_namespace ns on ns.oid = c.relnamespace and ns.nspname = 'public'
where c.relkind in ('v', 'm')
  and c.relname in ('vw_indicator_commission_status',
                    'vw_portal_commission_details', 'v_client_guardians',
                    'vw_cash_flow_forecast', 'vw_process_velocity',
                    'vw_area_efficiency', 'contract_receivables_summary')
order by c.relname;

-- 10) M11 — Idempotencia: colunas, tamanho do hash (32 = md5), idade das
--     (se app_idempotency_keys nao existir, Fase 2 lote 2 nao foi aplicado)
--     chaves (sem payload/result: so contagem por operacao/ambiente)
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'app_idempotency_keys'
order by ordinal_position;

select environment, operation, length(payload_hash) as tamanho_hash,
       count(*) as chaves,
       min(created_at) as mais_antiga, max(created_at) as mais_nova
from public.app_idempotency_keys
group by environment, operation, length(payload_hash)
order by environment, operation;

-- 10b) Funcoes versionadas que ainda usam md5( no corpo vivo
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       (length(pg_get_functiondef(p.oid))
        - length(replace(pg_get_functiondef(p.oid), 'md5(', ''))) / 4 as usos_md5
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('app_receber_parcela_v2', 'app_estornar_pagamento_v2',
                    'app_salvar_contrato_v2', 'app_lancar_gps_v1',
                    'app_pagar_guia_gps_v1')
order by p.proname;

-- 11) A5 — Onboarding: tokens em claro x hash (so contagem, sem o token).
--     Se a coluna token nao existir, o erro desta secao e a resposta: anotar.
select environment, count(*) as tokens,
       count(*) filter (where token is not null) as com_token_em_claro
from public.client_onboarding_tokens
group by environment
order by environment;

-- 12) Triggers vivos nas tabelas financeiras/sensiveis (o FORWARD adiciona
--     os _seg_*; conferir se ja existe guarda equivalente)
select event_object_table as tabela, trigger_name, action_timing,
       event_manipulation
from information_schema.triggers
where trigger_schema = 'public'
  and event_object_table in ('clients', 'contracts', 'installments',
                             'payments', 'bank_accounts',
                             'financial_transactions', 'users',
                             'indicator_tokens', 'app_idempotency_keys')
order by tabela, trigger_name, event_manipulation;

-- 13) Sequences: anon/authenticated com USAGE/UPDATE em sequence de tabela
--     financeira tambem e escrita indireta (nextval/setval)
select sequence_name
from information_schema.sequences
where sequence_schema = 'public'
  and (has_sequence_privilege('anon', 'public.' || quote_ident(sequence_name), 'USAGE,UPDATE')
       or has_sequence_privilege('authenticated', 'public.' || quote_ident(sequence_name), 'UPDATE'))
order by sequence_name;
