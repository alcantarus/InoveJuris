-- FORWARD — Item 4 / endurecimento: helper de permissao demo
-- Data: 30/11/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: cria public._rls_demo_allowed(text). Ela SEMPRE devolve true
--   fora da homologacao, para links publicos e para superadmin. Dentro da
--   homologacao, consulta a permissao concedida ao usuario da sessao.
--   So isso: nenhuma policy e alterada por este arquivo.
-- O que NAO muda: comportamento de producao, policies existentes, dados.
-- Para desfazer: ROLLBACK-ENDURECIMENTO-HELPER-20261130.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create or replace function public._rls_demo_allowed(p_key text)
returns boolean
language sql stable security definer
set search_path = public, extensions
as $$
  select case
    -- Links publicos (onboarding/portal) nao usam a sessao do painel
    when public._rls_access_token() is not null then true
    -- Sem claim de organizacao: nao e sessao de tenant (ex.: anon)
    when public._rls_organization_id() is null then true
    -- Qualquer-organizacao que nao seja a demo: regra inalterada
    when public._rls_organization_id() <>
         (select id from public.organizations where is_demo = true limit 1) then true
    -- Superadmin global permanece irrestrito
    when public._rls_is_superadmin() then true
    else private.user_demo_permission(p_key)
  end;
$$;

revoke all on function public._rls_demo_allowed(text) from public;
grant execute on function public._rls_demo_allowed(text) to anon, authenticated;

commit;
