-- FASE 1 LOTE 6 — ROLLBACK. Identidade, sistema e auditoria (parcial e conservador).
-- Restaura policies e grants do backup _fase1_backup_20261216 e remove os
-- triggers fase1. Colunas organization_id/environment e backfill FICAM
-- (apaga-los perderia o preenchimento; sao inofensivos para o codigo antigo).
-- ATENCAO: voltar reabre a RLS legada/permissiva; use so para desfazer
-- quebra de leitura legitima e reaplique o FORWARD corrigido em seguida.
begin;

do $$
begin
  if not exists (select 1 from public._fase1_backup_20261216 where fase='LOTE6') then
    raise exception 'Abortado: backup do LOTE6 nao encontrado (nada a desfazer).'; end if;
end $$;

-- ===== audit_logs =====
drop trigger if exists _fase1_fill_org_env_trg on public.audit_logs;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='audit_logs'
  loop execute format('drop policy %I on public.audit_logs', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:audit_logs:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.audit_logs for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.audit_logs from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:audit_logs'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.audit_logs to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== system_settings =====
drop trigger if exists _fase1_fill_org_env_trg on public.system_settings;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='system_settings'
  loop execute format('drop policy %I on public.system_settings', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:system_settings:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.system_settings for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.system_settings from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:system_settings'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.system_settings to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== backup_logs =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.backup_logs') is null then
    raise notice 'backup_logs: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.backup_logs;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='backup_logs'
  loop execute format('drop policy %I on public.backup_logs', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:backup_logs:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.backup_logs for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.backup_logs from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:backup_logs'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.backup_logs to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== login_attempts =====
drop trigger if exists _fase1_fill_org_env_trg on public.login_attempts;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='login_attempts'
  loop execute format('drop policy %I on public.login_attempts', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:login_attempts:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.login_attempts for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.login_attempts from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:login_attempts'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.login_attempts to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== trusted_devices =====
drop trigger if exists _fase1_fill_org_env_trg on public.trusted_devices;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='trusted_devices'
  loop execute format('drop policy %I on public.trusted_devices', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:trusted_devices:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.trusted_devices for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.trusted_devices from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:trusted_devices'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.trusted_devices to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== member_invites =====
drop trigger if exists _fase1_fill_org_env_trg on public.member_invites;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='member_invites'
  loop execute format('drop policy %I on public.member_invites', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:member_invites:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.member_invites for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.member_invites from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:member_invites'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.member_invites to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== user_organizations =====
drop trigger if exists _fase1_fill_org_env_trg on public.user_organizations;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='user_organizations'
  loop execute format('drop policy %I on public.user_organizations', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:user_organizations:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.user_organizations for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.user_organizations from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:user_organizations'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.user_organizations to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== organization_member_area_access =====
drop trigger if exists _fase1_fill_org_env_trg on public.organization_member_area_access;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='organization_member_area_access'
  loop execute format('drop policy %I on public.organization_member_area_access', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:organization_member_area_access:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.organization_member_area_access for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.organization_member_area_access from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:organization_member_area_access'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.organization_member_area_access to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== organization_member_area_grants =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.organization_member_area_grants') is null then
    raise notice 'organization_member_area_grants: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.organization_member_area_grants;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='organization_member_area_grants'
  loop execute format('drop policy %I on public.organization_member_area_grants', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:organization_member_area_grants:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.organization_member_area_grants for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.organization_member_area_grants from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:organization_member_area_grants'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.organization_member_area_grants to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== roles =====
drop trigger if exists _fase1_fill_org_env_trg on public.roles;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='roles'
  loop execute format('drop policy %I on public.roles', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:roles:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.roles for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.roles from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:roles'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.roles to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== role_permissions =====
drop trigger if exists _fase1_fill_org_env_trg on public.role_permissions;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='role_permissions'
  loop execute format('drop policy %I on public.role_permissions', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:role_permissions:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.role_permissions for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.role_permissions from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:role_permissions'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.role_permissions to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== user_roles =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.user_roles') is null then
    raise notice 'user_roles: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.user_roles;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='user_roles'
  loop execute format('drop policy %I on public.user_roles', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:user_roles:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.user_roles for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.user_roles from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:user_roles'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.user_roles to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== organizations =====
drop trigger if exists _fase1_fill_org_env_trg on public.organizations;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='organizations'
  loop execute format('drop policy %I on public.organizations', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:organizations:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.organizations for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.organizations from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:organizations'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.organizations to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== permissions =====
drop trigger if exists _fase1_fill_org_env_trg on public.permissions;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='permissions'
  loop execute format('drop policy %I on public.permissions', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:permissions:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.permissions for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.permissions from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:permissions'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.permissions to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== permission_aliases =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.permission_aliases') is null then
    raise notice 'permission_aliases: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.permission_aliases;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='permission_aliases'
  loop execute format('drop policy %I on public.permission_aliases', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:permission_aliases:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.permission_aliases for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.permission_aliases from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:permission_aliases'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.permission_aliases to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== geo_cache =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.geo_cache') is null then
    raise notice 'geo_cache: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.geo_cache;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='geo_cache'
  loop execute format('drop policy %I on public.geo_cache', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE6' and objeto like 'policy:geo_cache:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.geo_cache for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.geo_cache from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE6' and b.objeto='grants:geo_cache'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.geo_cache to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

delete from public._fase1_backup_20261216 where fase='LOTE6';
notify pgrst, 'reload schema';
commit;
