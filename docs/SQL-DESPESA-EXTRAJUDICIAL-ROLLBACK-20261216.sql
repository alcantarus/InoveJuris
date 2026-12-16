-- ROLLBACK: volta a recusar 'extrajudicial'. Aborta se já houver despesa
-- extrajudicial lançada (não apaga dado).
begin;
do $$
declare v_con text; v_def text;
begin
  if exists (select 1 from public.contract_expenses where type = 'extrajudicial') then
    raise exception 'Abortado: já há despesa extrajudicial lançada.';
  end if;
  select conname into v_con from pg_constraint
   where conrelid = 'public.contract_expenses'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%extrajudicial%';
  if v_con is not null then
    execute format('alter table public.contract_expenses drop constraint %I', v_con);
    execute format(
      'alter table public.contract_expenses add constraint %I '
      || 'check (type in (''gps'',''autenticacao'',''xerox'',''deslocamento'','
      || '''combustivel'',''outra''))', v_con);
  end if;
  select pg_get_functiondef(oid) into v_def from pg_proc
   where proname = 'app_lancar_despesa_financiada'
     and pronamespace = 'public'::regnamespace limit 1;
  if v_def like '%extrajudicial%' then
    execute replace(v_def, '''combustivel'',''extrajudicial'',''outra''',
      '''combustivel'',''outra''');
  end if;
end $$;
commit;
