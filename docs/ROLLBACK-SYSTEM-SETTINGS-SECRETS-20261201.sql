-- ============================================================================
-- ROLLBACK — system_settings: reabrir a leitura para o navegador
-- Data: 01/12/2026
-- Ambiente declarado: production + test (banco unico)
--
-- ATENCAO: este rollback volta a permitir que a chave anon/authenticated leia
-- `system_settings`, incluindo `smtp_config` e tokens `email_oauth_*`.
-- Use somente se o FORWARD quebrar algo e o servidor nao puder ser corrigido.
-- A aplicacao atual le tudo por /api/settings com service_role; nao precisa
-- deste grant para funcionar.
--
-- Nao desliga RLS: o estado anterior ja tinha policies de leitura em
-- system_settings. Se a instancia estiver com RLS desligada por algum motivo,
-- religue manualmente conforme o estado documentado.
-- ============================================================================

begin;

do $guard$
begin
  if to_regclass('public.system_settings') is null then
    raise exception 'Abortado: public.system_settings nao existe.';
  end if;
end
$guard$;

grant select on table public.system_settings to anon;
grant select on table public.system_settings to authenticated;

notify pgrst, 'reload schema';

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as revertido_em,
       has_table_privilege('anon', 'public.system_settings', 'SELECT') as anon_select,
       has_table_privilege('authenticated', 'public.system_settings', 'SELECT') as authenticated_select,
       has_table_privilege('service_role', 'public.system_settings', 'SELECT') as service_role_select;

commit;
