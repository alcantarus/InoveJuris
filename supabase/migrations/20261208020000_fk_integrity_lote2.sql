-- ============================================================================
-- Integridade referencial - lote 2 (07/12/2026)
--
-- FKs reais ausentes (verificadas com pg_constraint). Cada vínculo só é criado
-- se: coluna existir, não tiver FK, o tipo casar com o id do pai e NÃO houver
-- órfãos. Caso contrário é pulado com aviso. Transação única.
-- ============================================================================

begin;

do $$
declare
  r record;
  v_nullable text;
  v_action text;
  v_constraint text;
  v_orphans bigint;
  v_child_type text;
  v_parent_type text;
begin
  for r in
    select * from (values
      ('legal_contracts',            'client_id',        'clients'),
      ('legal_contracts',            'indicator_id',     'indicators'),
      ('process_deadline_history',   'deadline_id',      'process_deadlines'),
      ('process_deadline_history',   'process_id',       'processes'),
      ('process_sync_log',           'process_id',       'processes'),
      ('user_permission_overrides',  'organization_id',  'organizations'),
      ('user_permission_overrides',  'user_id',          'users'),
      ('tasks',                      'user_id',          'users')
    ) as t(child, col, parent)
  loop
    if not exists (select 1 from information_schema.columns where table_schema='public' and table_name=r.child and column_name=r.col) then
      raise notice 'pulado: coluna ausente %.%', r.child, r.col;
      continue;
    end if;

    v_constraint := r.child || '_' || r.col || '_fkey';
    if exists (select 1 from pg_constraint where conname = v_constraint) then
      raise notice 'pulado: já existe %', v_constraint;
      continue;
    end if;

    select data_type into v_child_type from information_schema.columns
     where table_schema='public' and table_name=r.child and column_name=r.col;
    select data_type into v_parent_type from information_schema.columns
     where table_schema='public' and table_name=r.parent and column_name='id';
    if v_child_type <> v_parent_type then
      raise notice 'pulado: tipo % x % em %.%', v_child_type, v_parent_type, r.child, r.col;
      continue;
    end if;

    select is_nullable into v_nullable from information_schema.columns
     where table_schema='public' and table_name=r.child and column_name=r.col;
    v_action := case when v_nullable='YES' then 'on delete set null' else 'on delete restrict' end;

    execute format(
      'select count(*) from public.%I c where c.%I is not null and not exists (select 1 from public.%I p where p.id = c.%I)',
      r.child, r.col, r.parent, r.col
    ) into v_orphans;

    if v_orphans > 0 then
      raise notice 'pulado: % órfão(s) em %.%', v_orphans, r.child, r.col;
      continue;
    end if;

    execute format(
      'alter table public.%I add constraint %I foreign key (%I) references public.%I(id) %s',
      r.child, v_constraint, r.col, r.parent, v_action
    );
    raise notice 'criada: % (%s)', v_constraint, v_action;
  end loop;
end $$;

commit;
