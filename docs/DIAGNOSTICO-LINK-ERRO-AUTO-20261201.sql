-- Captura o erro exato da RPC usando a sessao ativa mais recente.
-- ROLLBACK no fim: nada e gravado.
begin;

select public.app_unified_link_member(
  (select id from public.user_sessions where logout_at is null order by login_at desc limit 1),
  (select id from public.users where lower(name) like '%heitor%' limit 1),
  (select id from public.organizations where is_demo limit 1)
) as resultado;

rollback;
