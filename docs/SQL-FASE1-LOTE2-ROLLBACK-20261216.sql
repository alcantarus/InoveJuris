-- FASE 1 LOTE 2 — ROLLBACK. Leads sem organization_id + tarefas/kanban (policy auth.uid desalinhada).
-- Restaura policies e grants do backup _fase1_backup_20261216 e remove os
-- triggers fase1. Colunas organization_id/environment e backfill FICAM
-- (apaga-los perderia o preenchimento; sao inofensivos para o codigo antigo).
-- ATENCAO: voltar reabre a RLS legada/permissiva; use so para desfazer
-- quebra de leitura legitima e reaplique o FORWARD corrigido em seguida.
begin;

do $$
begin
  if not exists (select 1 from public._fase1_backup_20261216 where fase='LOTE2') then
    raise exception 'Abortado: backup do LOTE2 nao encontrado (nada a desfazer).'; end if;
end $$;

-- ===== leads =====
drop trigger if exists _fase1_fill_org_env_trg on public.leads;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='leads'
  loop execute format('drop policy %I on public.leads', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE2' and objeto like 'policy:leads:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.leads for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.leads from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE2' and b.objeto='grants:leads'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.leads to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== tasks =====
drop trigger if exists _fase1_fill_org_env_trg on public.tasks;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='tasks'
  loop execute format('drop policy %I on public.tasks', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE2' and objeto like 'policy:tasks:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.tasks for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.tasks from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE2' and b.objeto='grants:tasks'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.tasks to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== task_history =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.task_history') is null then
    raise notice 'task_history: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.task_history;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='task_history'
  loop execute format('drop policy %I on public.task_history', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE2' and objeto like 'policy:task_history:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.task_history for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.task_history from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE2' and b.objeto='grants:task_history'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.task_history to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== kanban_boards =====
drop trigger if exists _fase1_fill_org_env_trg on public.kanban_boards;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='kanban_boards'
  loop execute format('drop policy %I on public.kanban_boards', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE2' and objeto like 'policy:kanban_boards:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.kanban_boards for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.kanban_boards from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE2' and b.objeto='grants:kanban_boards'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.kanban_boards to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== kanban_columns =====
drop trigger if exists _fase1_fill_org_env_trg on public.kanban_columns;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='kanban_columns'
  loop execute format('drop policy %I on public.kanban_columns', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE2' and objeto like 'policy:kanban_columns:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.kanban_columns for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.kanban_columns from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE2' and b.objeto='grants:kanban_columns'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.kanban_columns to %I', r.privilege, r.grantee);
  end loop;
end $$;

delete from public._fase1_backup_20261216 where fase='LOTE2';
notify pgrst, 'reload schema';
commit;
