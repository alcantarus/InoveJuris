-- ROLLBACK — recalculo de ambiente apos revogacao.
-- Remove somente trigger, funcoes e backup novos. Nao altera flags atuais.
begin;
drop trigger if exists trg_recalc_environment on public.user_organizations;
drop function if exists public._trg_recalc_environment();
drop function if exists public._recalc_user_environment(bigint);
commit;
