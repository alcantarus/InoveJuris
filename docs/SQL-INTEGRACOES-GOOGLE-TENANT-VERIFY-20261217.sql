-- ============================================================================
-- INTEGRAÇÕES GOOGLE TENANT — VERIFY (somente leitura, 17/12/2026).
--
-- Fundação dormente do OAuth Google por escritório: tabela
-- tenant_google_connections (única por organization_id + environment,
-- refresh token cifrado AES-256-GCM no servidor, RLS fechada — navegador
-- nunca lê) + slugs integrations.google.read/.connect no catálogo global,
-- SEM concessão automática a ninguém.
--
-- Ritual da casa: rode ANTES do FORWARD e mande a saída completa; rode de
-- novo DEPOIS. A ÚLTIMA linha (bloco 7) é a decisiva:
--   PRONTO_PARA_FORWARD -> pode rodar o FORWARD;
--   APLICADO_OK         -> fundação aplicada e íntegra;
--   DIVERGENCIA         -> NÃO rode nada; mande a saída para diagnóstico.
-- Nunca seleciona token/texto cifrado, só existência, forma e contagens.
-- Banco único: production/test são valores de environment.
-- ============================================================================

-- Bloco 1: pré-requisitos (esperado: organizations, users, permissions,
-- audit_logs e role_permissions presentes).
select table_name
  from information_schema.tables
 where table_schema = 'public'
   and table_name in ('organizations', 'users', 'permissions',
                      'audit_logs', 'role_permissions',
                      'tenant_google_connections')
 order by table_name;

-- Bloco 2: forma do catálogo global e dos vínculos (slug único global é
-- pré-requisito do FORWARD; origem nula/nula = catálogo global).
select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'permissions'
         and column_name in ('id', 'slug', 'description',
                             'environment', 'organization_id'))
        or (table_name = 'organizations' and column_name = 'id')
        or (table_name = 'users' and column_name = 'id'))
 order by table_name, ordinal_position;

select conname, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conrelid = 'public.permissions'::regclass
 order by conname;

-- Bloco 2b: origem temporária dos slugs globais e trigger que a exige
-- (esperado: organização de produção presente; trigger pode existir —
-- o FORWARD nasce production+organização e zera a origem na transação).
select exists (
         select 1 from public.organizations
          where id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid) as organizacao_producao_presente,
       exists (
         select 1 from pg_trigger tr
           join pg_class t on t.oid = tr.tgrelid
           join pg_namespace n on n.oid = t.relnamespace
           join pg_proc f on f.oid = tr.tgfoid
          where n.nspname = 'public' and t.relname = 'permissions'
            and f.proname = 'fn_fill_organization_id_on_insert'
            and not tr.tgisinternal) as trigger_origem_permissions;

-- Bloco 3: slugs da integração (antes: 0 linhas; depois: 2 linhas com
-- environment e organization_id NULOS = catálogo global).
select slug, description, environment, organization_id
  from public.permissions
 where slug in ('integrations.google.read', 'integrations.google.connect')
 order by slug;

-- Bloco 4: concessões em papéis (esperado após o FORWARD: 0 — ninguém
-- ganha a integração sozinho; concessão é pela tela de Acessos).
select count(*) as concessoes_em_papeis
  from public.role_permissions rp
  join public.permissions p on p.id = rp.permission_id
 where p.slug in ('integrations.google.read', 'integrations.google.connect');

-- Bloco 5: forma da tabela nova, se já existir (antes: 0 linhas; depois:
-- todas as colunas do desenho, com organization_id + environment).
select column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'tenant_google_connections'
 order by ordinal_position;

-- Bloco 6: RLS, políticas e grants da tabela nova (depois do FORWARD:
-- rls_ativada = true, politicas = 0, nenhum grant para anon/authenticated;
-- só service_role acessa, pelo servidor).
select c.relrowsecurity as rls_ativada,
       (select count(*) from pg_policies pol
         where pol.schemaname = 'public'
           and pol.tablename = 'tenant_google_connections') as politicas,
       (select count(*) from information_schema.role_table_grants g
         where g.table_schema = 'public'
           and g.table_name = 'tenant_google_connections'
           and g.grantee in ('anon', 'authenticated', 'PUBLIC'))
         as grants_navegador
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relname = 'tenant_google_connections';

-- Bloco 7 (ÚLTIMA LINHA, DECISIVA): um veredito só.
select
  case
    when not exists (
           select 1 from information_schema.tables
            where table_schema = 'public'
              and table_name = 'tenant_google_connections')
         and not exists (
           select 1 from public.permissions
            where slug in ('integrations.google.read',
                           'integrations.google.connect'))
         and exists (
           select 1 from public.organizations
            where id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid)
         and exists (
           select 1 from pg_index i
             join pg_class t on t.oid = i.indrelid
             join pg_namespace n on n.oid = t.relnamespace
            where n.nspname = 'public' and t.relname = 'permissions'
              and i.indisunique
              and pg_get_indexdef(i.indexrelid) like '%(slug)%')
      then 'PRONTO_PARA_FORWARD'
    when exists (
           select 1 from pg_class c
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public'
              and c.relname = 'tenant_google_connections'
              and c.relrowsecurity)
         and not exists (
           select 1 from pg_policies pol
            where pol.schemaname = 'public'
              and pol.tablename = 'tenant_google_connections')
         and not exists (
           select 1 from information_schema.role_table_grants g
            where g.table_schema = 'public'
              and g.table_name = 'tenant_google_connections'
              and g.grantee in ('anon', 'authenticated', 'PUBLIC'))
         and (select count(*) from public.permissions
               where slug in ('integrations.google.read',
                              'integrations.google.connect')
                 and environment is null
                 and organization_id is null) = 2
         and exists (
           select 1 from pg_index i
             join pg_class t on t.oid = i.indrelid
             join pg_namespace n on n.oid = t.relnamespace
            where n.nspname = 'public'
              and t.relname = 'tenant_google_connections'
              and i.indisunique
              and pg_get_indexdef(i.indexrelid)
                    like '%(organization_id, environment)%')
         and (select count(*) from information_schema.columns
               where table_schema = 'public'
                 and table_name = 'tenant_google_connections'
                 and column_name in (
                   'organization_id', 'environment',
                   'google_account_email', 'google_account_sub', 'scopes',
                   'refresh_token_ciphertext', 'refresh_token_iv',
                   'refresh_token_tag', 'acervo_folder_id',
                   'backup_folder_id', 'status', 'connected_by',
                   'connected_at', 'last_test_at', 'last_error')) = 15
      then 'APLICADO_OK'
    else 'DIVERGENCIA_NAO_APLICAR'
  end as decisao;
