-- Captura o erro exato da RPC de vinculo com sessao real. ROLLBACK no fim.
-- Substitua SESSION_ID pelo id da sua sessao (aparece no cookie do navegador).
begin;

select public.app_unified_link_member(
  'COLOQUE_SESSION_ID_AQUI'::uuid,
  (select id from public.users where lower(email) like '%julia%' limit 1),
  (select id from public.organizations where is_demo limit 1)
) as resultado;

rollback;
