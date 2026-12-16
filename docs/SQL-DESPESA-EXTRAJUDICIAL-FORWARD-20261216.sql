-- FORWARD: aceita tipo 'extrajudicial' em contract_expenses e na RPC
-- app_lancar_despesa_financiada. Transação única, idempotente; aborta se
-- a definição viva não casar com o esperado. Nada de dado é alterado.
begin;
do $$
declare
  v_con text; v_def text; v_new text;
begin
  if to_regclass('public.contract_expenses') is null then
    raise exception 'Abortado: contract_expenses não existe. Rode antes o FORWARD das despesas financiadas.';
  end if;
  select conname into v_con from pg_constraint
   where conrelid = 'public.contract_expenses'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%autenticacao%';
  if v_con is null then
    raise exception 'Abortado: check do tipo da despesa não encontrado.';
  end if;
  if (select pg_get_constraintdef(oid) from pg_constraint
       where conrelid = 'public.contract_expenses'::regclass and conname = v_con)
     not like '%extrajudicial%' then
    execute format('alter table public.contract_expenses drop constraint %I', v_con);
    execute format(
      'alter table public.contract_expenses add constraint %I '
      || 'check (type in (''gps'',''autenticacao'',''xerox'',''deslocamento'','
      || '''combustivel'',''extrajudicial'',''outra''))', v_con);
  end if;

  select pg_get_functiondef(oid) into v_def from pg_proc
   where proname = 'app_lancar_despesa_financiada'
     and pronamespace = 'public'::regnamespace limit 1;
  if v_def is null then
    raise exception 'Abortado: app_lancar_despesa_financiada não existe.';
  end if;
  if v_def not like '%extrajudicial%' then
    v_new := replace(v_def,
      '''gps'',''autenticacao'',''xerox'',''deslocamento'',''combustivel'',''outra''',
      '''gps'',''autenticacao'',''xerox'',''deslocamento'',''combustivel'',''extrajudicial'',''outra''');
    if v_new = v_def then
      raise exception 'Abortado: lista de tipos da RPC não casou. Nada foi alterado.';
    end if;
    execute v_new;
  end if;
end $$;
commit;
