-- ============================================================================
-- GOOGLE PASTAS CACHE — VERIFY (somente leitura, 17/12/2026).
--
-- Cache persistente de IDs de pasta do Drive por escopo: tabela
-- tenant_google_folders (PK organization_id + environment + path_key,
-- RLS fechada — navegador nunca lê; só o servidor, service_role).
-- Existe porque subpasta legada criada por outro cliente OAuth é
-- invisível ao escopo drive.file da conexão do escritório: resolver só
-- por busca por nome criava pasta duplicada (ex.: duas 'Produção').
-- Com o ID gravado, a resolução vai direto à pasta certa.
--
-- Ritual da casa: rode ANTES do FORWARD e mande a saída completa; rode
-- de novo DEPOIS. A ÚLTIMA linha (bloco 7) é a decisiva:
--   PRONTO_PARA_FORWARD       -> pode rodar o FORWARD;
--   APLICADO_OK               -> cache aplicado e íntegro;
--   NAO_PRONTO_MANDE_ESTA_LINHA -> NÃO rode nada; mande a saída inteira
--                                para diagnóstico.
-- Só catálogo (information_schema/pg_catalog): roda igual antes e
-- depois, sem selecionar linha da tabela nova nem ID de pasta.
-- Banco único: production/test são valores de environment.
-- ============================================================================

-- Bloco 1: pré-requisitos (esperado: organizations presente;
-- tenant_google_connections presente é o contexto esperado, mas não é
-- pré-requisito desta tabela; tenant_google_folders só depois).
select table_name
  from information_schema.tables
 where table_schema = 'public'
   and table_name in ('organizations', 'tenant_google_connections',
                      'tenant_google_folders')
 order by table_name;

-- Bloco 2: organizations.id tem de ser uuid (é a FK do escopo).
select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'organizations'
   and column_name = 'id';

-- Bloco 3: forma da tabela nova, se já existir (antes: 0 linhas;
-- depois: as 9 colunas do desenho, organization_id + environment +
-- path_key obrigatórios, parent_folder_id/folder_name/
-- google_account_fingerprint anuláveis).
select column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'tenant_google_folders'
 order by ordinal_position;

-- Bloco 4: restrições da tabela nova (depois: PK
-- (organization_id, environment, path_key), FK para organizations,
-- check de environment production/test).
select con.conname, con.contype,
       pg_get_constraintdef(con.oid) as definicao
  from pg_constraint con
  join pg_class t on t.oid = con.conrelid
  join pg_namespace n on n.oid = t.relnamespace
 where n.nspname = 'public'
   and t.relname = 'tenant_google_folders'
 order by con.conname;

-- Bloco 5: RLS, políticas e grants (depois do FORWARD:
-- rls_ativada = true, politicas = 0, grants_navegador = 0,
-- grants_service_role = 4 [select/insert/update/delete]).
select c.relrowsecurity as rls_ativada,
       (select count(*) from pg_policies pol
         where pol.schemaname = 'public'
           and pol.tablename = 'tenant_google_folders') as politicas,
       (select count(*) from information_schema.role_table_grants g
         where g.table_schema = 'public'
           and g.table_name = 'tenant_google_folders'
           and g.grantee in ('anon', 'authenticated', 'PUBLIC'))
         as grants_navegador,
       (select count(distinct g.privilege_type)
          from information_schema.role_table_grants g
         where g.table_schema = 'public'
           and g.table_name = 'tenant_google_folders'
           and g.grantee = 'service_role'
           and g.privilege_type in ('SELECT', 'INSERT', 'UPDATE',
                                    'DELETE'))
         as grants_service_role
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relname = 'tenant_google_folders';

-- Bloco 6: trigger/função de updated_at (depois: 1 linha,
-- tenant_google_folders_touch -> _tenant_google_folders_touch).
select tr.tgname as trigger_nome, f.proname as funcao_nome
  from pg_trigger tr
  join pg_class t on t.oid = tr.tgrelid
  join pg_namespace n on n.oid = t.relnamespace
  join pg_proc f on f.oid = tr.tgfoid
 where n.nspname = 'public'
   and t.relname = 'tenant_google_folders'
   and not tr.tgisinternal
 order by tr.tgname;

select p.proname
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname = '_tenant_google_folders_touch';

-- Bloco 7 (ÚLTIMA LINHA, DECISIVA): um veredito só.
select
  case
    when not exists (
           select 1 from information_schema.tables
            where table_schema = 'public'
              and table_name = 'tenant_google_folders')
         and not exists (
           select 1 from pg_proc p
             join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and p.proname = '_tenant_google_folders_touch')
         and exists (
           select 1 from information_schema.columns
            where table_schema = 'public'
              and table_name = 'organizations'
              and column_name = 'id'
              and data_type = 'uuid')
      then 'PRONTO_PARA_FORWARD'
    when exists (
           select 1 from pg_class c
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public'
              and c.relname = 'tenant_google_folders'
              and c.relrowsecurity)
         and not exists (
           select 1 from pg_policies pol
            where pol.schemaname = 'public'
              and pol.tablename = 'tenant_google_folders')
         and not exists (
           select 1 from information_schema.role_table_grants g
            where g.table_schema = 'public'
              and g.table_name = 'tenant_google_folders'
              and g.grantee in ('anon', 'authenticated', 'PUBLIC'))
         and (select count(distinct g.privilege_type)
                from information_schema.role_table_grants g
               where g.table_schema = 'public'
                 and g.table_name = 'tenant_google_folders'
                 and g.grantee = 'service_role'
                 and g.privilege_type in ('SELECT', 'INSERT', 'UPDATE',
                                          'DELETE')) = 4
         and (select count(*) from information_schema.columns
               where table_schema = 'public'
                 and table_name = 'tenant_google_folders') = 9
         and (select count(*) from information_schema.columns
               where table_schema = 'public'
                 and table_name = 'tenant_google_folders'
                 and ((column_name = 'organization_id'
                       and data_type = 'uuid' and is_nullable = 'NO')
                   or (column_name in ('environment', 'path_key',
                                       'folder_id')
                       and data_type = 'text' and is_nullable = 'NO')
                   or (column_name in ('parent_folder_id', 'folder_name',
                                       'google_account_fingerprint')
                       and data_type = 'text' and is_nullable = 'YES')
                   or (column_name in ('created_at', 'updated_at')
                       and data_type = 'timestamp with time zone'
                       and is_nullable = 'NO'))) = 9
         and exists (
           select 1 from pg_index i
             join pg_class t on t.oid = i.indrelid
             join pg_namespace n on n.oid = t.relnamespace
            where n.nspname = 'public'
              and t.relname = 'tenant_google_folders'
              and i.indisprimary
              and pg_get_indexdef(i.indexrelid)
                    like '%(organization_id, environment, path_key)%')
         and exists (
           select 1 from pg_constraint con
             join pg_class t on t.oid = con.conrelid
             join pg_namespace n on n.oid = t.relnamespace
             join pg_class ref on ref.oid = con.confrelid
             join pg_namespace rn on rn.oid = ref.relnamespace
            where n.nspname = 'public'
              and t.relname = 'tenant_google_folders'
              and con.contype = 'f'
              and rn.nspname = 'public'
              and ref.relname = 'organizations')
         and exists (
           select 1 from pg_trigger tr
             join pg_class t on t.oid = tr.tgrelid
             join pg_namespace n on n.oid = t.relnamespace
             join pg_proc f on f.oid = tr.tgfoid
            where n.nspname = 'public'
              and t.relname = 'tenant_google_folders'
              and tr.tgname = 'tenant_google_folders_touch'
              and f.proname = '_tenant_google_folders_touch'
              and not tr.tgisinternal)
      then 'APLICADO_OK'
    else 'NAO_PRONTO_MANDE_ESTA_LINHA'
  end as decisao;
