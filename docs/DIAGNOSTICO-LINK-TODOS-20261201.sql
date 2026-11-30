-- Testa a RPC de vinculo para CADA usuario sem vinculo ativo na demo.
-- ROLLBACK no fim: nada e gravado. Mostra o resultado de cada tentativa.
begin;

do $test$
declare
  r record;
  v_session uuid := (select id from public.user_sessions where logout_at is null order by login_at desc limit 1);
  v_demo uuid := (select id from public.organizations where is_demo limit 1);
  v_res jsonb;
begin
  raise notice 'sessao=% demo=%', v_session, v_demo;

  for r in
    select u.id, u.name, u.email
      from public.users u
     where not exists (
       select 1 from public.user_organizations uo
        where uo.user_id=u.id and uo.organization_id=v_demo and uo.is_active
     )
     order by u.name
  loop
    v_res := public.app_unified_link_member(v_session, r.id, v_demo);
    raise notice '%, % => %', r.name, r.email, v_res::text;
  end loop;
end
$test$;

rollback;
