-- ============================================================================
-- SEGURANCA BANCO — FORWARD (16/12/2026)
-- Auditoria docs/auditoria-seguranca (A2, A3, A5, A7, M11, M12).
-- Pre-requisito: VERIFY deste pacote conferido (helpers, slug do menor,
-- policies anon de clients/client_onboarding_tokens, grants *_backup_*).
-- Transacao unica: qualquer guarda que falhar aborta TUDO, nada fica pela
-- metade. Backup de policies/grants/RLS/definicoes em
-- public._seguranca_banco_backup_20261216 ANTES de alterar (ROLLBACK usa).
-- Banco unico: production/test sao valores de environment; organization_id
-- explicito. service_role e dono das RPCs SECURITY DEFINER nao sao afetados
-- (bypass de RLS / current_user <> authenticated): escrita legitima segue
-- por RPC e rota server-side. O que fecha e a escrita DIRETA via PostgREST.
--
-- EXCECOES (tela conhecida escreve direto do navegador; mantidas com guarda
-- de coluna/trigger em vez de revoke total — fechar de vez exige RPC nova):
--   financial_transactions/financial_categories/bank_accounts: CRUD do
--     Fluxo de Caixa. Guarda: escopo imutavel; conta so edita name/type e
--     nasce com current_balance = initial_balance.
--   installments UPDATE: prorrogar/ajustar previsao (Contas a Receber).
--     Allowlist de colunas + status so pode virar 'Prorrogada'; parcela
--     Quitada/Cancelada nao muda direto. INSERT/DELETE revogados.
--   contracts UPDATE: commissionPaid (Parceiros) e gpsPaid/gps_payment_date/
--     gps_paid_value (Relatorios). Allowlist; INSERT/DELETE revogados
--     (criar/cancelar e via app_salvar_contrato_v2/app_cancelar_contrato_v2).
--   clients INSERT/UPDATE/DELETE: Leads/Parceiros/ficha. Guarda: escopo
--     imutavel, inssPassword nunca direto, isMinor nao muda direto
--     (correcao de nascimento que cruza 18 anos: via Parceiros server-side).
--   indicators/client_roles/partner_supplier_profiles/
--     partner_retention_config/shared_custody_waivers: fallback do navegador
--     do Parceiros. Guarda de escopo imutavel; DELETE revogado.
--   indicator_tokens INSERT/UPDATE: gerar/revogar link do portal no
--     navegador. Token em claro proibido (so token_hash); UPDATE so
--     is_active/last_accessed_at.
--   client_onboarding_tokens INSERT: ficha do cliente gera o link.
--     SELECT/UPDATE/DELETE de authenticated e TUDO de anon revogados (A5):
--     a pagina publica de onboarding, se lia como anon, PRECISA da rota
--     server-side com hash antes deste FORWARD (ver ordem no relatorio).
--   users UPDATE: perfil (tela fora do espelho). Denylist: is_superadmin,
--     expiration_date, senha/MFA e id nunca direto. INSERT/DELETE revogados.
--   organizations UPDATE: configuracao (tela fora do espelho), escopo/id
--     imutaveis. INSERT/DELETE revogados.
-- ============================================================================
begin;

-- ---------------------------------------------------------------- guardas
do $$
declare v_faltando text;
begin
  if to_regprocedure('public._tenant_claim_organization_id()') is null then
    raise exception 'Abortado: helper _tenant_claim_organization_id ausente.'; end if;
  if to_regprocedure('public._rls_environment()') is null then
    raise exception 'Abortado: helper _rls_environment ausente.'; end if;
  if to_regprocedure('public.user_can(text)') is null then
    raise exception 'Abortado: user_can(text) ausente.'; end if;
  if not exists (select 1 from public.permissions where slug = 'clients.minor.read') then
    raise exception 'Abortado: slug clients.minor.read ausente (rode o SQL Parceiros F6 antes).'; end if;
  select string_agg(t, ', ') into v_faltando
    from unnest(array['clients','contracts','installments','payments',
                      'commission_payments','financial_transactions',
                      'financial_categories','bank_accounts',
                      'client_onboarding_tokens']) t
   where to_regclass('public.' || t) is null;
  if v_faltando is not null then
    raise exception 'Abortado: tabelas centrais ausentes: %', v_faltando; end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='clients'
                   and column_name='isMinor' and data_type='boolean') then
    raise exception 'Abortado: clients."isMinor" boolean ausente (VERIFY divergiu).'; end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='clients'
                   and column_name='birthDate') then
    raise exception 'Abortado: clients."birthDate" ausente (VERIFY divergiu).'; end if;
  -- executa os helpers de verdade (erro de runtime nao aparece na criacao)
  perform public._tenant_claim_organization_id();
  perform public._rls_environment();
  perform public.user_can('clients.minor.read');
  if pg_get_functiondef(to_regprocedure('public.user_can(text)'))
       not ilike '%superadmin%' then
    raise notice 'ATENCAO A2: user_can nao cita superadmin; a regra do menor '
      'vai depender do slug clients.minor.read e da claim de usuario. '
      'Confira a secao 1 do VERIFY antes de seguir.';
  end if;
end $$;

-- ----------------------------------------------------------------- backup
create table if not exists public._seguranca_banco_backup_20261216 (
  id bigint generated by default as identity primary key,
  fase text not null, objeto text not null, definicao text not null,
  criado_em timestamptz not null default now(), unique (fase, objeto));
alter table public._seguranca_banco_backup_20261216 enable row level security;
revoke all on table public._seguranca_banco_backup_20261216
  from public, anon, authenticated;
grant select, insert, update, delete
  on table public._seguranca_banco_backup_20261216 to service_role;

do $$
begin
  if exists (select 1 from public._seguranca_banco_backup_20261216
             where fase = 'SEGURANCA_BANCO') then
    raise exception 'Abortado: pacote ja aplicado (backup existe). Rode o ROLLBACK antes de reaplicar.';
  end if;
end $$;

-- Tabelas afetadas = lista do pacote + toda *_backup_*/*_bkp_* existente (A7).
-- Backup de uma aplicacao anterior ja desfeita (sem marker) e substituido.
delete from public._seguranca_banco_backup_20261216
where fase = 'SEGURANCA_BANCO';
insert into public._seguranca_banco_backup_20261216 (fase, objeto, definicao)
select 'SEGURANCA_BANCO', 'policy:' || p.tablename || ':' || p.policyname,
  jsonb_build_object('table', p.tablename, 'name', p.policyname,
    'cmd', p.cmd, 'permissive', p.permissive, 'roles', p.roles,
    'qual', p.qual, 'with_check', p.with_check)::text
from pg_policies p
where p.schemaname = 'public'
  and (p.tablename in ('clients','client_onboarding_tokens','contracts',
        'installments','payments','commission_payments','installment_history',
        'financial_transactions','financial_categories','bank_accounts',
        'indicators','indicator_tokens','users','user_organizations',
        'organizations','member_invites','user_sessions','login_attempts',
        'trusted_devices','audit_logs','backup_logs','system_settings',
        'roles','permissions','permission_aliases','legal_area_catalog',
        'client_relationships','client_roles','partner_supplier_profiles',
        'partner_payables','partner_migration_conflicts',
        'shared_custody_waivers','partner_alerts','partner_access_audit',
        'partner_retention_config','partner_area_field_defs',
        'partner_area_values','partner_vault_audit','contract_gps_guides',
        'contract_gps_movements','contract_gps_events','app_idempotency_keys')
       or p.tablename ~ '(^|_)(backup|bkp)(_|$)')
union all
select 'SEGURANCA_BANCO', 'grants:' || g.table_name,
  jsonb_agg(jsonb_build_object('grantee', g.grantee,
                               'privilege', g.privilege_type))::text
from information_schema.role_table_grants g
where g.table_schema = 'public'
  and g.grantee in ('anon', 'authenticated', 'PUBLIC', 'service_role')
  and (g.table_name in ('clients','client_onboarding_tokens','contracts',
        'installments','payments','commission_payments','installment_history',
        'financial_transactions','financial_categories','bank_accounts',
        'indicators','indicator_tokens','users','user_organizations',
        'organizations','member_invites','user_sessions','login_attempts',
        'trusted_devices','audit_logs','backup_logs','system_settings',
        'roles','permissions','permission_aliases','legal_area_catalog',
        'client_relationships','client_roles','partner_supplier_profiles',
        'partner_payables','partner_migration_conflicts',
        'shared_custody_waivers','partner_alerts','partner_access_audit',
        'partner_retention_config','partner_area_field_defs',
        'partner_area_values','partner_vault_audit','contract_gps_guides',
        'contract_gps_movements','contract_gps_events','app_idempotency_keys')
       or g.table_name ~ '(^|_)(backup|bkp)(_|$)')
group by g.table_name
union all
select 'SEGURANCA_BANCO', 'colgrants:' || cp.table_name,
  jsonb_agg(jsonb_build_object('column', cp.column_name,
    'grantee', cp.grantee, 'privilege', cp.privilege_type))::text
from information_schema.column_privileges cp
where cp.table_schema = 'public'
  and cp.grantee in ('anon', 'authenticated', 'PUBLIC')
group by cp.table_name
union all
select 'SEGURANCA_BANCO', 'rls:' || c.relname, c.relrowsecurity::text
from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
where ns.nspname = 'public' and c.relkind in ('r', 'p')
  and (c.relname in ('clients','client_onboarding_tokens','contracts',
        'installments','payments','commission_payments','installment_history',
        'financial_transactions','financial_categories','bank_accounts',
        'indicators','indicator_tokens','users','user_organizations',
        'organizations','member_invites','user_sessions','login_attempts',
        'trusted_devices','audit_logs','backup_logs','system_settings',
        'roles','permissions','permission_aliases','legal_area_catalog',
        'client_relationships','client_roles','partner_supplier_profiles',
        'partner_payables','partner_migration_conflicts',
        'shared_custody_waivers','partner_alerts','partner_access_audit',
        'partner_retention_config','partner_area_field_defs',
        'partner_area_values','partner_vault_audit','contract_gps_guides',
        'contract_gps_movements','contract_gps_events','app_idempotency_keys')
       or c.relname ~ '(^|_)(backup|bkp)(_|$)')
union all
select 'SEGURANCA_BANCO', 'view:' || c.relname,
  jsonb_build_object('reloptions', c.reloptions,
                     'acl', c.relacl::text[])::text
from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
where ns.nspname = 'public' and c.relkind in ('v', 'm')
  and c.relname in ('vw_indicator_commission_status',
                    'vw_portal_commission_details', 'v_client_guardians')
union all
select 'SEGURANCA_BANCO', 'funcao:' || p.proname || '(' ||
       pg_get_function_identity_arguments(p.oid) || ')',
  pg_get_functiondef(p.oid)
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('app_receber_parcela_v2', 'app_estornar_pagamento_v2',
                    'app_salvar_contrato_v2', 'app_lancar_gps_v1',
                    'app_pagar_guia_gps_v1');

insert into public._seguranca_banco_backup_20261216 (fase, objeto, definicao)
values ('SEGURANCA_BANCO', 'marker', 'A2+A3+A5+A7+M11+M12 aplicado em ' || now()::text);

-- ------------------------------------------------------- helpers de guarda
-- Ator da sessao (claim numerica do JWT, qualquer chave conhecida) como texto.
create or replace function public._seg_actor_id() returns text
language plpgsql stable security definer set search_path to 'public'
as $fn$
declare v_claims jsonb; v text;
begin
  begin
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then v_claims := null; end;
  if v_claims is null then return ''; end if;
  foreach v in array array['app_user_id','user_id','uid','sub'] loop
    if coalesce(v_claims ->> v, '') ~ '^\d+$' then return v_claims ->> v; end if;
  end loop;
  return '';
end $fn$;
revoke all on function public._seg_actor_id() from public, anon, authenticated;

-- A2: menor = isMinor OU nascimento ha menos de 18 anos (isMinor pode estar
-- desatualizado). Data ilegivel nao vira menor por acidente nem libera: cai
-- no isMinor gravado.
create or replace function public._seg_client_is_minor(p_is_minor boolean,
                                                      p_birth text)
returns boolean language plpgsql immutable
as $fn$
begin
  if coalesce(p_is_minor, false) then return true; end if;
  if coalesce(p_birth, '') ~ '^\d{4}-\d{2}-\d{2}' then
    begin
      return left(p_birth, 10)::date > current_date - interval '18 years';
    exception when others then return false; end;
  end if;
  return false;
end $fn$;
revoke all on function public._seg_client_is_minor(boolean, text)
  from public, anon;
grant execute on function public._seg_client_is_minor(boolean, text)
  to authenticated, service_role;

-- A2: quem pode ver menor = slug clients.minor.read OU superadmin.
-- SECURITY DEFINER: le users/permissoes sem recursao na RLS de clients.
-- Erro em qualquer checagem = negar (fail-closed, corrige o fail-open A2).
create or replace function public._seg_can_read_minor() returns boolean
language plpgsql stable security definer set search_path to 'public'
as $fn$
declare v_actor text;
begin
  begin
    if coalesce(public.user_can('clients.minor.read'), false) then
      return true; end if;
  exception when others then null; end;
  v_actor := public._seg_actor_id();
  if v_actor <> '' then
    begin
      return exists (select 1 from public.users u
                     where u.id = v_actor::bigint
                       and u.is_superadmin = true);
    exception when others then return false; end;
  end if;
  return false;
end $fn$;
revoke all on function public._seg_can_read_minor() from public, anon;
grant execute on function public._seg_can_read_minor()
  to authenticated, service_role;

-- A3: guarda generica de UPDATE direto (authenticated/anon via PostgREST).
-- TG_ARGV[0] = 'allow' (so as colunas listadas podem mudar) ou 'deny'
-- (as listadas nunca mudam direto). RPC SECURITY DEFINER e service_role
-- passam (current_user diferente) — e exatamente a escrita legitima.
create or replace function public._seg_guard_update() returns trigger
language plpgsql set search_path to 'public'
as $fn$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_changed text[];
  v_bad text[];
  v_list text[] := tg_argv[1:array_upper(tg_argv, 1)];
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  select array_agg(k order by k) into v_changed
    from jsonb_object_keys(v_new) k
   where v_new -> k is distinct from v_old -> k
     and k not in ('updated_at', 'updated_by');
  if v_changed is null then return new; end if;
  if tg_argv[0] = 'allow' then
    select array_agg(c) into v_bad from unnest(v_changed) c
     where not (c = any (v_list));
  else
    select array_agg(c) into v_bad from unnest(v_changed) c
     where c = any (v_list);
  end if;
  if v_bad is not null then
    raise exception 'SEGURANCA_BANCO: alteracao direta nao permitida em %.% (colunas: %). Use a tela/RPC propria.',
      tg_table_schema, tg_table_name, array_to_string(v_bad, ', ')
      using errcode = '42501';
  end if;
  return new;
end $fn$;
revoke all on function public._seg_guard_update() from public, anon, authenticated;

-- A3: guardas de valor que a allowlist sozinha nao cobre.
create or replace function public._seg_specific_guard() returns trigger
language plpgsql set search_path to 'public'
as $fn$
declare v_new jsonb := to_jsonb(new);
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_table_name = 'installments' and tg_op = 'UPDATE' then
    if coalesce(old.status, '') in ('Quitado', 'Cancelado', 'Cancelada') then
      raise exception 'SEGURANCA_BANCO: parcela % nao muda direto; use estorno/RPC.', old.status
        using errcode = '42501';
    end if;
    if new.status is distinct from old.status
       and coalesce(new.status, '') <> 'Prorrogada' then
      raise exception 'SEGURANCA_BANCO: status de parcela so muda via RPC (receber/estornar).'
        using errcode = '42501';
    end if;
  elsif tg_table_name = 'contracts' and tg_op = 'UPDATE' then
    if (v_new ->> 'gpsPaid') is distinct from (to_jsonb(old) ->> 'gpsPaid')
       and coalesce(v_new ->> 'gpsPaid', '') <> 'true' then
      raise exception 'SEGURANCA_BANCO: GPS pago nao volta direto; use a RPC.'
        using errcode = '42501';
    end if;
    if coalesce((v_new ->> 'gps_paid_value')::numeric, 0) < 0 then
      raise exception 'SEGURANCA_BANCO: valor GPS negativo.' using errcode = '42501';
    end if;
  elsif tg_table_name = 'bank_accounts' and tg_op = 'INSERT' then
    -- conta nasce com saldo = saldo inicial; saldo depois so por movimentacao
    if v_new ? 'current_balance' and v_new ? 'initial_balance' then
      new.current_balance := new.initial_balance;
    end if;
  elsif tg_table_name = 'clients' then
    if coalesce(v_new ->> 'inssPassword', '') <> ''
       and (tg_op = 'INSERT'
            or (v_new ->> 'inssPassword') is distinct from
               (to_jsonb(old) ->> 'inssPassword')) then
      raise exception 'SEGURANCA_BANCO: senha do Meu INSS so pelo cofre.'
        using errcode = '42501';
    end if;
  elsif tg_table_name = 'indicator_tokens' and tg_op = 'INSERT' then
    if coalesce(v_new ->> 'token', '') <> '' then
      raise exception 'SEGURANCA_BANCO: token do portal so com hash (token_hash).'
        using errcode = '42501';
    end if;
  end if;
  return new;
end $fn$;
revoke all on function public._seg_specific_guard() from public, anon, authenticated;

-- ------------------------------------------------- A3/A5/A7/M12: grants
-- Padrao M12: revoke ALL de public/anon/authenticated ANTES do grant minimo
-- (mata TRUNCATE/REFERENCES herdados de default privileges). Tabela que nao
-- existe neste banco e pulada com aviso, nao aborta o pacote.
do $$
declare r record;
begin
  for r in
    select * from (values
      -- financeira/sensivel: escrita so via RPC/service (A3)
      ('payments',                  'select'),
      ('commission_payments',       'select'),
      ('installment_history',       'select'),
      ('contract_gps_guides',       'select'),
      ('contract_gps_movements',    'select'),
      ('contract_gps_events',       'select'),
      ('partner_area_field_defs',   'select'),
      ('partner_migration_conflicts','select'),
      ('partner_payables',          'select'),
      ('partner_access_audit',      'select'),
      ('client_relationships',      'select'),
      ('user_organizations',        'select'),
      ('roles',                     'select'),
      ('permissions',               'select'),
      ('permission_aliases',        'select'),
      ('legal_area_catalog',        'select'),
      -- sem nenhum acesso direto (so server/RPC)
      ('partner_area_values',       null),
      ('partner_vault_audit',       null),
      ('app_idempotency_keys',      null),
      ('member_invites',            null),
      ('user_sessions',             null),
      ('login_attempts',            null),
      ('trusted_devices',           null),
      ('audit_logs',                null),
      ('backup_logs',               null),
      ('system_settings',           null),
      -- excecoes documentadas no cabecalho
      ('installments',              'select, update'),
      ('contracts',                 'select, update'),
      ('partner_alerts',            'select, update'),
      ('users',                     'select, update'),
      ('organizations',             'select, update'),
      ('shared_custody_waivers',    'select, insert'),
      ('client_onboarding_tokens',  'insert'),
      ('client_roles',              'select, insert, update'),
      ('partner_supplier_profiles', 'select, insert, update'),
      ('partner_retention_config',  'select, insert, update'),
      ('indicators',                'select, insert, update'),
      ('indicator_tokens',          'select, insert, update'),
      ('financial_transactions',    'select, insert, update, delete'),
      ('financial_categories',      'select, insert, update, delete'),
      ('bank_accounts',             'select, insert, update, delete'),
      ('clients',                   'select, insert, update, delete')
    ) as t(tabela, grant_auth)
  loop
    if to_regclass('public.' || r.tabela) is null then
      raise notice 'SEGURANCA_BANCO: tabela % ausente, pulada.', r.tabela;
      continue;
    end if;
    -- Ligar RLS sem nenhuma policy authenticated fecharia a tela que usa o
    -- grant minimo (ex.: users/organizations fora da Fase 1). Nesse caso
    -- mantem como esta e avisa: o grant ja restringe, a policy e do pacote
    -- seguinte com o VERIFY na mao. Tabela sem grant nenhum liga sempre.
    if r.grant_auth is null
       or exists (select 1 from pg_policies p
                  where p.schemaname = 'public' and p.tablename = r.tabela)
       or (select c.relrowsecurity from pg_class c
           join pg_namespace ns on ns.oid = c.relnamespace
           where ns.nspname = 'public' and c.relname = r.tabela) then
      execute format('alter table public.%I enable row level security', r.tabela);
    else
      raise notice 'SEGURANCA_BANCO: % sem policy e com RLS desligada; '
        'RLS NAO ligada para nao quebrar tela conhecida (grant minimo aplicado).',
        r.tabela;
    end if;
    execute format('revoke all on table public.%I from public, anon, authenticated',
                   r.tabela);
    if r.grant_auth is not null then
      execute format('grant %s on table public.%I to authenticated',
                     r.grant_auth, r.tabela);
    end if;
    execute format('grant select, insert, update, delete on table public.%I to service_role',
                   r.tabela);
  end loop;

  -- A7: toda tabela de backup existente (inclusive as dos SQLs antigos e a
  -- deste pacote): sem public/anon/authenticated, com RLS ligada.
  for r in
    select c.relname as tabela
    from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public' and c.relkind in ('r', 'p')
      and c.relname ~ '(^|_)(backup|bkp)(_|$)'
  loop
    execute format('alter table public.%I enable row level security', r.tabela);
    execute format('revoke all on table public.%I from public, anon, authenticated',
                   r.tabela);
    raise notice 'SEGURANCA_BANCO: backup % fechado (revoke + RLS).', r.tabela;
  end loop;
end $$;

-- A5: policies anon de clients/client_onboarding_tokens caem (o qual legado
-- nao sabe qual token foi apresentado). Policies authenticated ficam.
do $$
declare r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('clients', 'client_onboarding_tokens')
      and ('anon' = any (roles) or 'public' = any (roles))
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    raise notice 'SEGURANCA_BANCO: policy anon/public % em % removida.',
      r.policyname, r.tablename;
  end loop;
end $$;

-- Views do portal/responsaveis: sem anon/public; security_invoker para a
-- RLS das tabelas valer (view do dono pulava a regra do menor e o escopo).
do $$
declare r record;
begin
  for r in
    select * from (values
      ('vw_indicator_commission_status', 'select'),
      ('vw_portal_commission_details',   'select'),
      ('v_client_guardians',             'select')
    ) as t(view_name, grant_auth)
  loop
    if to_regclass('public.' || r.view_name) is null then
      raise notice 'SEGURANCA_BANCO: view % ausente, pulada.', r.view_name;
      continue;
    end if;
    execute format('revoke all on table public.%I from public, anon', r.view_name);
    execute format('grant %s on table public.%I to authenticated, service_role',
                   r.grant_auth, r.view_name);
    begin
      execute format('alter view public.%I set (security_invoker = true)',
                     r.view_name);
    exception when others then
      raise notice 'SEGURANCA_BANCO: security_invoker nao aplicado em % (%).',
        r.view_name, sqlerrm;
    end;
  end loop;
end $$;

-- ------------------------------------------------------- A3: triggers
do $$
declare r record;
begin
  for r in
    select * from (values
      ('installments', 'allow',
       array['dueDate','status','original_due_date','due_date_adjusted_at',
             'due_date_adjusted_by','due_date_reason']),
      ('contracts', 'allow',
       array['commissionPaid','gpsPaid','gps_payment_date','gps_paid_value']),
      ('bank_accounts', 'allow', array['name','type']),
      ('indicator_tokens', 'allow', array['is_active','last_accessed_at']),
      ('clients', 'deny',
       array['id','organization_id','environment','inssPassword','isMinor']),
      ('financial_transactions', 'deny',
       array['id','organization_id','environment']),
      ('financial_categories', 'deny',
       array['id','organization_id','environment']),
      ('indicators', 'deny',
       array['id','organization_id','environment','token','token_hash',
             'portal_token','portal_token_hash']),
      ('client_roles', 'deny', array['id','organization_id','environment']),
      ('partner_supplier_profiles', 'deny',
       array['id','organization_id','environment']),
      ('partner_retention_config', 'deny',
       array['id','organization_id','environment']),
      ('users', 'deny',
       array['id','is_superadmin','expiration_date','password',
             'password_hash','mfa_secret','totp_secret','mfa_enabled']),
      ('organizations', 'deny', array['id','created_at'])
    ) as t(tabela, modo, colunas)
  loop
    if to_regclass('public.' || r.tabela) is null then continue; end if;
    execute format('drop trigger if exists _seg_guard_update_trg on public.%I',
                   r.tabela);
    execute format(
      'create trigger _seg_guard_update_trg before update on public.%I '
      'for each row execute function public._seg_guard_update(%L%s)',
      r.tabela, r.modo,
      (select coalesce(string_agg(', ' || quote_literal(c), ''), '')
         from unnest(r.colunas) c));
  end loop;

  for r in select unnest(array['installments','contracts','clients',
                               'indicator_tokens']) as tabela
  loop
    execute format('drop trigger if exists _seg_specific_guard_trg on public.%I',
                   r.tabela);
    execute format(
      'create trigger _seg_specific_guard_trg before insert or update '
      'on public.%I for each row execute function public._seg_specific_guard()',
      r.tabela);
  end loop;
  if to_regclass('public.bank_accounts') is not null then
    drop trigger if exists _seg_specific_guard_trg on public.bank_accounts;
    create trigger _seg_specific_guard_trg before insert
      on public.bank_accounts
      for each row execute function public._seg_specific_guard();
  end if;
end $$;

-- ------------------------------------------------------------ A2: menor
-- Restritiva (soma com as permissivas da Fase 1, nao substitui): linha de
-- menor so aparece/muda/apaga para clients.minor.read ou superadmin.
-- INSERT fica fora de proposito: cadastrar menor continua possivel; ver e
-- que exige a permissao. service_role/RPC definer nao passam por RLS: a
-- checagem equivalente em Documentos/Cofre server-side e do pacote de
-- codigo (o banco nao cobre quem usa service_role).
drop policy if exists "seg clients menor select" on public.clients;
create policy "seg clients menor select" on public.clients
  as restrictive for select to authenticated
  using (not public._seg_client_is_minor("isMinor", "birthDate"::text)
         or (select public._seg_can_read_minor()));
drop policy if exists "seg clients menor update" on public.clients;
create policy "seg clients menor update" on public.clients
  as restrictive for update to authenticated
  using (not public._seg_client_is_minor("isMinor", "birthDate"::text)
         or (select public._seg_can_read_minor()))
  with check (not public._seg_client_is_minor("isMinor", "birthDate"::text)
              or (select public._seg_can_read_minor()));
drop policy if exists "seg clients menor delete" on public.clients;
create policy "seg clients menor delete" on public.clients
  as restrictive for delete to authenticated
  using (not public._seg_client_is_minor("isMinor", "birthDate"::text)
         or (select public._seg_can_read_minor()));

-- ------------------------------------------------------------ M11
-- SHA-256 no lugar de md5 nas funcoes versionadas + ator na entrada do hash
-- + TTL de 30 dias nas chaves. A reescrita usa a definicao VIVA (backup
-- acima) e so troca o trecho conhecido; funcao ausente (ex.: GPS ainda nao
-- aplicado) e pulada com aviso — reaplicar o pacote depois dela, ou o
-- FORWARD do GPS ja nasce com md5 e precisa do mesmo tratamento.
do $$
declare
  v_digest_schema text;
  r record;
  v_def text;
  v_new text;
begin
  select n.nspname into v_digest_schema
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.proname = 'digest' and n.nspname in ('extensions', 'public')
  order by case n.nspname when 'extensions' then 0 else 1 end
  limit 1;
  if v_digest_schema is null then
    raise exception 'Abortado: pgcrypto digest() ausente (extensions/public).';
  end if;
  execute format(
    'create or replace function public._seg_sha256_hex(p_text text) '
    'returns text language sql immutable set search_path to %L, ''public'' '
    'as $f$ select encode(%I.digest(convert_to(coalesce(p_text, ''''), '
    '''UTF8''), ''sha256''), ''hex'') $f$',
    v_digest_schema, v_digest_schema);
  execute 'revoke all on function public._seg_sha256_hex(text) '
          'from public, anon, authenticated';
  -- hash canonico para uso futuro das RPCs (jsonb ja ordena as chaves)
  execute 'create or replace function public._seg_idempotency_hash(p jsonb) '
          'returns text language sql immutable set search_path to ''public'' '
          'as $f$ select public._seg_sha256_hex(coalesce(p, ''{}''::jsonb)::text) $f$';
  execute 'revoke all on function public._seg_idempotency_hash(jsonb) '
          'from public, anon, authenticated';
  -- executa de verdade
  if public._seg_sha256_hex('teste') <>
     '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08' then
    raise exception 'Abortado: _seg_sha256_hex nao confere com SHA-256 conhecido.';
  end if;

  for r in
    select p.oid, p.proname
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('app_receber_parcela_v2', 'app_estornar_pagamento_v2',
                        'app_salvar_contrato_v2', 'app_lancar_gps_v1',
                        'app_pagar_guia_gps_v1')
  loop
    v_def := pg_get_functiondef(r.oid);
    if position('md5(' in v_def) = 0 then
      raise notice 'SEGURANCA_BANCO M11: % sem md5(, nada a trocar.', r.proname;
      continue;
    end if;
    -- pg_get_functiondef deparsa com casts ('|'::text, (p_contract)::text):
    -- padroes tolerantes; o que nao casar cai na troca simples md5->SHA-256.
    v_new := regexp_replace(v_def,
      'md5\(concat_ws\(''\|''(::text)?,',
      'public._seg_sha256_hex(concat_ws(''|'', public._seg_actor_id(),', 'g');
    v_new := regexp_replace(v_new,
      'md5\(\(?p_contract\)?::text',
      'public._seg_sha256_hex(public._seg_actor_id() || ''|'' || p_contract::text',
      'g');
    v_new := replace(v_new, 'md5(', 'public._seg_sha256_hex(');
    if position('md5(' in v_new) > 0 then
      raise exception 'Abortado: sobrou md5( em % apos a troca.', r.proname;
    end if;
    execute v_new;
    raise notice 'SEGURANCA_BANCO M11: % agora usa SHA-256 (ator incluido onde o padrao casou).', r.proname;
  end loop;
end $$;

-- TTL + ator nas chaves (colunas novas; quem grava e a RPC definer).
do $$
begin
  if to_regclass('public.app_idempotency_keys') is null then
    raise notice 'SEGURANCA_BANCO M11: app_idempotency_keys ausente '
      '(Fase 2 lote 2 nao aplicado); TTL/ator pulados.';
    return;
  end if;
  alter table public.app_idempotency_keys
    add column if not exists expires_at timestamptz,
    add column if not exists actor_user_id bigint;
  update public.app_idempotency_keys
     set expires_at = created_at + interval '30 days'
   where expires_at is null;
  create index if not exists idx_seg_idempotency_expires
    on public.app_idempotency_keys (expires_at);
end $$;

create or replace function public._seg_idempotency_stamp() returns trigger
language plpgsql set search_path to 'public'
as $fn$
declare v_actor text := public._seg_actor_id();
begin
  new.expires_at := coalesce(new.expires_at, now() + interval '30 days');
  if new.actor_user_id is null and v_actor ~ '^\d+$' then
    new.actor_user_id := v_actor::bigint;
  end if;
  return new;
end $fn$;
revoke all on function public._seg_idempotency_stamp()
  from public, anon, authenticated;

do $$
begin
  if to_regclass('public.app_idempotency_keys') is not null then
    drop trigger if exists _seg_idempotency_stamp_trg
      on public.app_idempotency_keys;
    create trigger _seg_idempotency_stamp_trg
      before insert on public.app_idempotency_keys
      for each row execute function public._seg_idempotency_stamp();
  end if;
end $$;

create or replace function public._seg_idempotency_cleanup()
returns bigint language plpgsql security definer set search_path to 'public'
as $fn$
declare v_n bigint;
begin
  delete from public.app_idempotency_keys
   where expires_at is not null and expires_at < now();
  get diagnostics v_n = row_count;
  return v_n;
end $fn$;
revoke all on function public._seg_idempotency_cleanup()
  from public, anon, authenticated;
grant execute on function public._seg_idempotency_cleanup() to service_role;

-- Agenda a limpeza se pg_cron existir; sem ele, chamar a funcao no cron
-- existente do backup (documentado no relatorio). Falha aqui nao aborta.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.schedule('seg-idempotency-cleanup', '17 3 * * *',
        'select public._seg_idempotency_cleanup()');
      raise notice 'SEGURANCA_BANCO M11: limpeza diaria agendada no pg_cron.';
    exception when others then
      raise notice 'SEGURANCA_BANCO M11: pg_cron presente mas agendar falhou (%).',
        sqlerrm;
    end;
  else
    raise notice 'SEGURANCA_BANCO M11: sem pg_cron; agendar '
      '_seg_idempotency_cleanup() no cron existente.';
  end if;
end $$;

-- ------------------------------------------------------- conferencia final
do $$
declare v_abertos text;
begin
  select string_agg(distinct g.table_name || ':' || g.grantee || ':' ||
                    g.privilege_type, ', ')
    into v_abertos
  from information_schema.role_table_grants g
  where g.table_schema = 'public'
    and g.grantee in ('anon', 'PUBLIC')
    and (g.table_name in ('clients','client_onboarding_tokens','contracts',
          'installments','payments','commission_payments','bank_accounts',
          'financial_transactions','financial_categories','users',
          'member_invites','partner_area_values','partner_vault_audit',
          'app_idempotency_keys')
         or g.table_name ~ '(^|_)(backup|bkp)(_|$)');
  if v_abertos is not null then
    raise exception 'Abortado: sobrou grant anon/PUBLIC: %', v_abertos;
  end if;
  if exists (select 1 from information_schema.role_table_grants
             where table_schema = 'public' and grantee = 'authenticated'
               and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
               and table_name in ('payments', 'commission_payments',
                                  'installment_history', 'contract_gps_guides',
                                  'contract_gps_movements',
                                  'contract_gps_events', 'partner_payables',
                                  'partner_area_values', 'partner_vault_audit',
                                  'app_idempotency_keys', 'member_invites',
                                  'user_organizations')) then
    raise exception 'Abortado: sobrou escrita direta authenticated em tabela fechada.';
  end if;
  raise notice 'SEGURANCA_BANCO: FORWARD conferido (A2/A3/A5/A7/M11/M12).';
end $$;

commit;
