-- VERIFY somente leitura: tipo extrajudicial nas despesas financiadas.
-- Última linha é a decisiva.
select
  (select pg_get_constraintdef(oid) from pg_constraint
    where conrelid = 'public.contract_expenses'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%autenticacao%') as check_tipo,
  (select pg_get_functiondef(oid) like '%extrajudicial%' from pg_proc
    where proname = 'app_lancar_despesa_financiada'
      and pronamespace = 'public'::regnamespace limit 1) as rpc_aceita_extrajudicial;
