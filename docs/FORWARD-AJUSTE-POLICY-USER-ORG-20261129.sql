-- FORWARD — Ajuste pontual: remover policy P0 generica de user_organizations
-- Data: 29/11/2026
-- Motivo: o VERIFY-MEMBERSHIP-FUNDACAO retornou policies_ok=false porque
--   existe a policy legada "P0 somente leitura" (SELECT, anon+authenticated,
--   using _rls_can_access(NULL)). Sendo PERMISSIVE, ela faz OR com a nova
--   policy e permite que qualquer sessao valida leia TODOS os vinculos —
--   o que viola o isolamento por membership.
-- O que muda: remove somente essa policy. As 4 policies do FORWARD de Fase 1
--   permanecem e passam a ser as unicas de SELECT/INSERT/UPDATE/DELETE.
-- O que NAO muda: nenhuma linha de dados, nenhuma outra tabela/policy.
-- Antes: 5 policies (1 legada + 4 novas). Depois: 4 policies.
-- Para desfazer: ROLLBACK-AJUSTE-POLICY-USER-ORG-20261129.sql
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- PREPARADO, NAO EXECUTADO.

begin;

do $guard$
declare
  v_total integer;
  v_legada integer;
begin
  select count(*) into v_total
    from pg_policy
   where polrelid = 'public.user_organizations'::regclass;

  select count(*) into v_legada
    from pg_policy
   where polrelid = 'public.user_organizations'::regclass
     and polname = 'P0 somente leitura';

  if v_legada <> 1 then
    raise exception 'Abortado: esperada 1 policy "P0 somente leitura", encontradas %', v_legada;
  end if;

  if v_total <> 5 then
    raise exception 'Abortado: esperadas 5 policies antes do ajuste, encontradas %', v_total;
  end if;
end
$guard$;

drop policy if exists "P0 somente leitura" on public.user_organizations;

commit;
