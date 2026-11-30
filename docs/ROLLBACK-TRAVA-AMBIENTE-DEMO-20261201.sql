-- ROLLBACK — trava de ambiente demo. Remove somente trigger e helper novos.
begin;
drop trigger if exists trg_enforce_demo_environment on public.users;
drop function if exists public._enforce_demo_environment();
commit;
