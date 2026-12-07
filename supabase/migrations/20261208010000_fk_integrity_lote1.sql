-- ============================================================================
-- Integridade referencial - lote 1 (07/12/2026)
--
-- Adiciona FKs em colunas de referência do núcleo que hoje não têm constraint.
-- Verificado antes: 0 registros órfãos na varredura completa (app_integrity_report).
-- Comportamento: ON DELETE SET NULL em coluna opcional; ON DELETE RESTRICT em
-- coluna obrigatória (nunca apaga o pai silenciosamente).
-- Se qualquer vínculo estiver inconsistente, a transação inteira é revertida.
-- ============================================================================

begin;

do $$
declare
  r record;
  v_nullable text;
  v_action text;
  v_constraint text;
begin
  for r in
    select * from (values
      ('financial_transactions', 'account_id',             'bank_accounts'),
      ('financial_transactions', 'category_id',            'financial_categories'),
      ('financial_transactions', 'destination_account_id', 'bank_accounts'),
      ('contracts',              'client_id',              'clients'),
      ('installments',           'parent_installment_id',  'installments'),
      ('notifications',          'user_id',                'users'),
      ('lawyers',                'user_id',                'users'),
      ('client_documents',       'client_id',              'clients')
    ) as t(child, col, parent)
  loop
    if not exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = r.child and column_name = r.col
    ) then
      raise notice 'coluna ausente: %.%', r.child, r.col;
      continue;
    end if;

    v_constraint := r.child || '_' || r.col || '_fkey';
    if exists (select 1 from pg_constraint where conname = v_constraint) then
      raise notice 'já existe: %', v_constraint;
      continue;
    end if;

    select is_nullable into v_nullable
      from information_schema.columns
     where table_schema = 'public' and table_name = r.child and column_name = r.col;

    v_action := case when v_nullable = 'YES' then 'on delete set null' else 'on delete restrict' end;

    execute format(
      'alter table public.%I add constraint %I foreign key (%I) references public.%I(id) %s',
      r.child, v_constraint, r.col, r.parent, v_action
    );
    raise notice 'criada: % (%s)', v_constraint, v_action;
  end loop;
end $$;

commit;
