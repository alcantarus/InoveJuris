-- FASE 1 LOTE 3 — ROLLBACK. Nucleo juridico/PII com organization_id mas RLS legada sem org/slug.
-- Restaura policies e grants do backup _fase1_backup_20261216 e remove os
-- triggers fase1. Colunas organization_id/environment e backfill FICAM
-- (apaga-los perderia o preenchimento; sao inofensivos para o codigo antigo).
-- ATENCAO: voltar reabre a RLS legada/permissiva; use so para desfazer
-- quebra de leitura legitima e reaplique o FORWARD corrigido em seguida.
begin;

do $$
begin
  if not exists (select 1 from public._fase1_backup_20261216 where fase='LOTE3') then
    raise exception 'Abortado: backup do LOTE3 nao encontrado (nada a desfazer).'; end if;
end $$;

-- ===== clients =====
drop trigger if exists _fase1_fill_org_env_trg on public.clients;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='clients'
  loop execute format('drop policy %I on public.clients', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE3' and objeto like 'policy:clients:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.clients for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.clients from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE3' and b.objeto='grants:clients'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.clients to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== contracts =====
drop trigger if exists _fase1_fill_org_env_trg on public.contracts;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='contracts'
  loop execute format('drop policy %I on public.contracts', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE3' and objeto like 'policy:contracts:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.contracts for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.contracts from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE3' and b.objeto='grants:contracts'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.contracts to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== processes =====
drop trigger if exists _fase1_fill_org_env_trg on public.processes;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='processes'
  loop execute format('drop policy %I on public.processes', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE3' and objeto like 'policy:processes:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.processes for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.processes from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE3' and b.objeto='grants:processes'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.processes to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== process_deadlines =====
drop trigger if exists _fase1_fill_org_env_trg on public.process_deadlines;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='process_deadlines'
  loop execute format('drop policy %I on public.process_deadlines', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE3' and objeto like 'policy:process_deadlines:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.process_deadlines for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.process_deadlines from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE3' and b.objeto='grants:process_deadlines'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.process_deadlines to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== indicators =====
drop trigger if exists _fase1_fill_org_env_trg on public.indicators;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='indicators'
  loop execute format('drop policy %I on public.indicators', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE3' and objeto like 'policy:indicators:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.indicators for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.indicators from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE3' and b.objeto='grants:indicators'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.indicators to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== client_documents =====
drop trigger if exists _fase1_fill_org_env_trg on public.client_documents;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='client_documents'
  loop execute format('drop policy %I on public.client_documents', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE3' and objeto like 'policy:client_documents:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.client_documents for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.client_documents from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE3' and b.objeto='grants:client_documents'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.client_documents to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== client_interactions =====
drop trigger if exists _fase1_fill_org_env_trg on public.client_interactions;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='client_interactions'
  loop execute format('drop policy %I on public.client_interactions', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE3' and objeto like 'policy:client_interactions:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.client_interactions for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.client_interactions from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE3' and b.objeto='grants:client_interactions'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.client_interactions to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== client_tags =====
drop trigger if exists _fase1_fill_org_env_trg on public.client_tags;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='client_tags'
  loop execute format('drop policy %I on public.client_tags', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE3' and objeto like 'policy:client_tags:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.client_tags for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.client_tags from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE3' and b.objeto='grants:client_tags'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.client_tags to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== lawyers =====
drop trigger if exists _fase1_fill_org_env_trg on public.lawyers;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='lawyers'
  loop execute format('drop policy %I on public.lawyers', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE3' and objeto like 'policy:lawyers:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.lawyers for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.lawyers from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE3' and b.objeto='grants:lawyers'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.lawyers to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== law_areas =====
drop trigger if exists _fase1_fill_org_env_trg on public.law_areas;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='law_areas'
  loop execute format('drop policy %I on public.law_areas', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE3' and objeto like 'policy:law_areas:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.law_areas for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.law_areas from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE3' and b.objeto='grants:law_areas'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.law_areas to %I', r.privilege, r.grantee);
  end loop;
end $$;

delete from public._fase1_backup_20261216 where fase='LOTE3';
notify pgrst, 'reload schema';
commit;
