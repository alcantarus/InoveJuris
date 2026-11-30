-- ROLLBACK — Item 4 / Fase D: permissoes granulares da homologacao
-- Remove tabela, helper, policy e RPCs criados pelo FORWARD.
-- ATENCAO: ao dropar a tabela, as permissoes concedidas ate entao sao
-- descartadas. Isso e esperado ao desfazer a funcionalidade.
-- Nao altera user_organizations, audit_logs nem outras tabelas.

begin;

drop function if exists public.app_set_demo_permissions(uuid, bigint, text[]);
drop function if exists public.app_my_demo_permissions(uuid);
drop function if exists public.app_demo_targets(uuid);
drop function if exists private.user_demo_permission(text);

drop policy if exists "usuarios leem suas permissoes demo" on public.demo_permissions;
drop table if exists public.demo_permissions;

commit;
