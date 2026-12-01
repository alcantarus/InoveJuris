-- ============================================================================
-- FORWARD — system_settings: fechar a leitura do segredo para o navegador
-- Data: 01/12/2026
-- Ambiente declarado: production + test (banco unico; ambiente e coluna)
--
-- Problema: `system_settings` guarda `smtp_config` (senha) e
-- `email_oauth_*` (access/refresh tokens). Se `anon`/`authenticated` tem
-- SELECT, o navegador consegue ler o valor cru via PostgREST, mesmo com RLS.
--
-- O que muda:
--   1. revoga SELECT de PUBLIC, anon e authenticated;
--   2. mantem SELECT/INSERT/UPDATE/DELETE para service_role, usado pelas
--      rotas de servidor (/api/settings, /api/settings/update,
--      /api/settings/smtp/test, /api/auth/email/callback, backup);
--   3. liga RLS como segunda barreira (se ainda estiver desligada).
--
-- O que NAO muda: nenhuma linha, nenhum valor, nenhuma policy e nenhum dado.
-- Escrita de `authenticated` nao e alterada aqui: a aplicacao grava pelo
-- servidor, e a policy p10 do FORWARD-ENDURECIMENTO-ADMIN continua valendo.
--
-- Para desfazer: ROLLBACK-SYSTEM-SETTINGS-SECRETS-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.
-- ============================================================================

begin;

do $guard$
begin
  if to_regclass('public.system_settings') is null then
    raise exception 'Abortado: public.system_settings nao existe.';
  end if;
end
$guard$;

-- RLS como segunda barreira. Se ja estava ligada, e no-op.
alter table public.system_settings enable row level security;

-- Fecha a leitura direta. `public` cobre qualquer grant feito ao pseudo-papel
-- PUBLIC; anon/authenticated cobrem os grants padrao do Supabase.
revoke select on table public.system_settings from PUBLIC;
revoke select on table public.system_settings from anon;
revoke select on table public.system_settings from authenticated;

-- O servidor continua lendo e gravando com service_role (bypassa RLS).
grant select, insert, update, delete on table public.system_settings to service_role;

-- Atualiza o cache de schema do PostgREST sem derrubar conexoes.
notify pgrst, 'reload schema';

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as aplicado_em,
       has_table_privilege('anon', 'public.system_settings', 'SELECT') as anon_select,
       has_table_privilege('authenticated', 'public.system_settings', 'SELECT') as authenticated_select,
       has_table_privilege('service_role', 'public.system_settings', 'SELECT') as service_role_select,
       (select relrowsecurity from pg_class where oid = 'public.system_settings'::regclass) as rls_ligada,
       case
         when not has_table_privilege('anon', 'public.system_settings', 'SELECT')
          and not has_table_privilege('authenticated', 'public.system_settings', 'SELECT')
          and has_table_privilege('service_role', 'public.system_settings', 'SELECT')
           then 'OK'
         else 'CONFERIR'
       end as situacao;

commit;
