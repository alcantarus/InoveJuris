-- FASE 0 — Medição somente leitura para o módulo unificado (01/12/2026).
-- Rode no SQL Editor do Supabase e cole cada resultado (ou o JSON inteiro).
-- Nenhuma credencial, e-mail, senha ou dado de negocio e exibido: apenas contagens,
-- nomes de colunas/chaves e estrutura. Nada e alterado.

-- 1) Catalogo atual de permissoes (slugs que serao migrados)
select count(*) as total_permissoes,
       string_agg(slug, ', ' order by slug) as slugs
from public.permissions;

-- 2) Perfis (roles) e quantas permissoes cada um tem, por ambiente
select r.environment, r.name, count(rp.permission_id) as qtd_permissoes
from public.roles r
left join public.role_permissions rp on rp.role_id = r.id
group by r.environment, r.name
order by r.environment, r.name;

-- 3) Flags canAccess* existentes em users (nomes e tipos)
select column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and table_name = 'users'
  and column_name like 'canAccess%'
order by ordinal_position;

-- 4) Distribuicao das flags (somente contagens, sem usuarios)
select
  count(*) as total_usuarios,
  count(*) filter (where "canAccessDashboard") as dashboard,
  count(*) filter (where "canAccessClients") as clientes,
  count(*) filter (where "canAccessProcesses") as processos,
  count(*) filter (where "canAccessContracts") as contratos,
  count(*) filter (where "canAccessReceivables") as contas_a_receber,
  count(*) filter (where "canAccessCashFlow") as fluxo_de_caixa,
  count(*) filter (where "canAccessProducts") as produtos,
  count(*) filter (where "canAccessIndicators") as indicadores,
  count(*) filter (where "canAccessReports") as relatorios,
  count(*) filter (where "canAccessPrazos") as prazos,
  count(*) filter (where "canAccessCalendario") as calendario,
  count(*) filter (where "canAccessPublicacoes") as publicacoes,
  count(*) filter (where "canAccessDocuments") as documentos,
  count(*) filter (where "canAccessDocTemplates") as modelos,
  count(*) filter (where "canAccessDocGeneration") as geracao,
  count(*) filter (where "canAccessLawyers") as advogados,
  count(*) filter (where "canAccessLeads") as leads,
  count(*) filter (where "canAccessUsers") as usuarios,
  count(*) filter (where "canAccessSettings") as configuracoes,
  count(*) filter (where "canAccessAudit") as auditoria,
  count(*) filter (where "canAccessProdEnv") as ambiente_producao,
  count(*) filter (where "canAccessTestEnv") as ambiente_teste
from public.users;

-- 5) Vinculos atuais (role_id x role_key), sem user_id
select role_id, role_key, count(*) as qtd
from public.user_organizations
group by role_id, role_key
order by role_id nulls last, role_key;

-- 6) Distribuicao das 12 chaves da homologacao
select permission_key, count(*) as qtd_pessoas
from public.demo_permissions
group by permission_key
order by permission_key;

-- 7) Funcoes de aplicacao envolvidas (existencia e assinatura)
select p.proname, pg_get_function_arguments(p.oid) as argumentos
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and (p.proname like 'app_org_%' or p.proname like 'app_demo_%'
       or p.proname in ('app_admin_save_user','_rls_demo_allowed'))
order by p.proname;

-- 8) Inventario de policies restritivas por tabela (para nao reescrever P0)
select tablename,
       count(*) filter (where permissive = 'PERMISSIVE') as permissivas,
       count(*) filter (where permissive = 'RESTRICTIVE') as restritivas
from pg_policies
where schemaname = 'public'
  and tablename in ('user_organizations','audit_logs','users','roles',
                    'role_permissions','user_roles','permissions',
                    'demo_permissions','organizations')
group by tablename
order by tablename;

-- 9) Gate final (esperado OK)
select case
  when (select count(*) from public.permissions) > 0
   and (select count(*) from information_schema.columns
        where table_schema='public' and table_name='users'
          and column_name like 'canAccess%') >= 20
   and exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
               where n.nspname='public' and p.proname='_rls_demo_allowed')
  then 'OK' else 'FALHA'
end as situacao;
