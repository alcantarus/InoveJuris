-- FASE 1 LOTE 5 — ROLLBACK. Documentos, arquivos e comunicacao.
-- Restaura policies e grants do backup _fase1_backup_20261216 e remove os
-- triggers fase1. Colunas organization_id/environment e backfill FICAM
-- (apaga-los perderia o preenchimento; sao inofensivos para o codigo antigo).
-- ATENCAO: voltar reabre a RLS legada/permissiva; use so para desfazer
-- quebra de leitura legitima e reaplique o FORWARD corrigido em seguida.
begin;

do $$
begin
  if not exists (select 1 from public._fase1_backup_20261216 where fase='LOTE5') then
    raise exception 'Abortado: backup do LOTE5 nao encontrado (nada a desfazer).'; end if;
end $$;

-- ===== document_templates =====
drop trigger if exists _fase1_fill_org_env_trg on public.document_templates;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='document_templates'
  loop execute format('drop policy %I on public.document_templates', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:document_templates:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.document_templates for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.document_templates from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:document_templates'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.document_templates to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== template_variables =====
drop trigger if exists _fase1_fill_org_env_trg on public.template_variables;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='template_variables'
  loop execute format('drop policy %I on public.template_variables', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:template_variables:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.template_variables for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.template_variables from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:template_variables'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.template_variables to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== document_template_versions =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.document_template_versions') is null then
    raise notice 'document_template_versions: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.document_template_versions;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='document_template_versions'
  loop execute format('drop policy %I on public.document_template_versions', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:document_template_versions:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.document_template_versions for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.document_template_versions from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:document_template_versions'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.document_template_versions to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== template_variable_bindings =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.template_variable_bindings') is null then
    raise notice 'template_variable_bindings: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.template_variable_bindings;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='template_variable_bindings'
  loop execute format('drop policy %I on public.template_variable_bindings', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:template_variable_bindings:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.template_variable_bindings for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.template_variable_bindings from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:template_variable_bindings'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.template_variable_bindings to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== generated_documents =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.generated_documents') is null then
    raise notice 'generated_documents: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.generated_documents;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='generated_documents'
  loop execute format('drop policy %I on public.generated_documents', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:generated_documents:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.generated_documents for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.generated_documents from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:generated_documents'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.generated_documents to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== files =====
drop trigger if exists _fase1_fill_org_env_trg on public.files;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='files'
  loop execute format('drop policy %I on public.files', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:files:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.files for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.files from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:files'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.files to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== notifications =====
drop trigger if exists _fase1_fill_org_env_trg on public.notifications;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='notifications'
  loop execute format('drop policy %I on public.notifications', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:notifications:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.notifications for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.notifications from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:notifications'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.notifications to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== birthday_templates =====
drop trigger if exists _fase1_fill_org_env_trg on public.birthday_templates;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='birthday_templates'
  loop execute format('drop policy %I on public.birthday_templates', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:birthday_templates:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.birthday_templates for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.birthday_templates from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:birthday_templates'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.birthday_templates to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== birthday_messages =====
drop trigger if exists _fase1_fill_org_env_trg on public.birthday_messages;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='birthday_messages'
  loop execute format('drop policy %I on public.birthday_messages', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:birthday_messages:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.birthday_messages for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.birthday_messages from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:birthday_messages'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.birthday_messages to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== marketing_logs =====
drop trigger if exists _fase1_fill_org_env_trg on public.marketing_logs;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='marketing_logs'
  loop execute format('drop policy %I on public.marketing_logs', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:marketing_logs:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.marketing_logs for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.marketing_logs from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:marketing_logs'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.marketing_logs to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== legal_contracts =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.legal_contracts') is null then
    raise notice 'legal_contracts: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.legal_contracts;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='legal_contracts'
  loop execute format('drop policy %I on public.legal_contracts', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:legal_contracts:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.legal_contracts for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.legal_contracts from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:legal_contracts'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.legal_contracts to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== legal_contract_workflow =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.legal_contract_workflow') is null then
    raise notice 'legal_contract_workflow: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.legal_contract_workflow;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='legal_contract_workflow'
  loop execute format('drop policy %I on public.legal_contract_workflow', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:legal_contract_workflow:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.legal_contract_workflow for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.legal_contract_workflow from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:legal_contract_workflow'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.legal_contract_workflow to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== legal_area_catalog =====
drop trigger if exists _fase1_fill_org_env_trg on public.legal_area_catalog;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='legal_area_catalog'
  loop execute format('drop policy %I on public.legal_area_catalog', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE5' and objeto like 'policy:legal_area_catalog:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.legal_area_catalog for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.legal_area_catalog from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE5' and b.objeto='grants:legal_area_catalog'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.legal_area_catalog to %I', r.privilege, r.grantee);
  end loop;
end $$;

delete from public._fase1_backup_20261216 where fase='LOTE5';
notify pgrst, 'reload schema';
commit;
