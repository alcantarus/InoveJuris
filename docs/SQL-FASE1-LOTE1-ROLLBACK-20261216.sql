-- FASE 1 LOTE 1 — ROLLBACK. Permissivas USING(true) e grants amplos a anon.
-- Restaura policies e grants do backup _fase1_backup_20261216 e remove os
-- triggers fase1. Colunas organization_id/environment e backfill FICAM
-- (apaga-los perderia o preenchimento; sao inofensivos para o codigo antigo).
-- ATENCAO: voltar reabre a RLS legada/permissiva; use so para desfazer
-- quebra de leitura legitima e reaplique o FORWARD corrigido em seguida.
begin;

do $$
begin
  if not exists (select 1 from public._fase1_backup_20261216 where fase='LOTE1') then
    raise exception 'Abortado: backup do LOTE1 nao encontrado (nada a desfazer).'; end if;
end $$;

-- ===== publications =====
drop trigger if exists _fase1_fill_org_env_trg on public.publications;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='publications'
  loop execute format('drop policy %I on public.publications', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE1' and objeto like 'policy:publications:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.publications for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.publications from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE1' and b.objeto='grants:publications'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.publications to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== publication_sync_log =====
drop trigger if exists _fase1_fill_org_env_trg on public.publication_sync_log;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='publication_sync_log'
  loop execute format('drop policy %I on public.publication_sync_log', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE1' and objeto like 'policy:publication_sync_log:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.publication_sync_log for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.publication_sync_log from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE1' and b.objeto='grants:publication_sync_log'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.publication_sync_log to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== process_sync_log =====
drop trigger if exists _fase1_fill_org_env_trg on public.process_sync_log;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='process_sync_log'
  loop execute format('drop policy %I on public.process_sync_log', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE1' and objeto like 'policy:process_sync_log:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.process_sync_log for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.process_sync_log from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE1' and b.objeto='grants:process_sync_log'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.process_sync_log to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== process_deadline_history =====
drop trigger if exists _fase1_fill_org_env_trg on public.process_deadline_history;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='process_deadline_history'
  loop execute format('drop policy %I on public.process_deadline_history', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE1' and objeto like 'policy:process_deadline_history:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.process_deadline_history for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.process_deadline_history from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE1' and b.objeto='grants:process_deadline_history'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.process_deadline_history to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== client_legal_guardians =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.client_legal_guardians') is null then
    raise notice 'client_legal_guardians: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.client_legal_guardians;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='client_legal_guardians'
  loop execute format('drop policy %I on public.client_legal_guardians', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE1' and objeto like 'policy:client_legal_guardians:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.client_legal_guardians for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.client_legal_guardians from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE1' and b.objeto='grants:client_legal_guardians'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.client_legal_guardians to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

delete from public._fase1_backup_20261216 where fase='LOTE1';
notify pgrst, 'reload schema';
commit;
