-- ============================================================================
-- SEGURANCA BANCO — ROLLBACK (16/12/2026)
-- Restaura policies, grants (tabela e coluna), flag de RLS, views e as
-- definicoes das funcoes de idempotencia exatamente como estavam no backup
-- _seguranca_banco_backup_20261216, e remove triggers/helpers/politicas
-- _seg_* e as colunas de TTL/ator.
-- ATENCAO: voltar REABRE a escrita direta financeira, o anon de
-- clients/onboarding, as tabelas *_backup_* e a leitura de menor sem
-- clients.minor.read. Use so para desfazer quebra legitima e reaplique o
-- FORWARD corrigido em seguida. Chaves de idempotencia gravadas com
-- SHA-256 durante a janela voltam a nao casar com md5: retry antigo falha
-- fechado ("dados diferentes"), nao duplica.
-- A tabela de backup FICA (historico); apaga-la e decisao manual posterior.
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public._seguranca_banco_backup_20261216') is null
     or not exists (select 1 from public._seguranca_banco_backup_20261216
                    where fase = 'SEGURANCA_BANCO' and objeto = 'marker') then
    raise exception 'Abortado: backup do pacote nao encontrado (nada a desfazer).';
  end if;
end $$;

-- 1) Remove o que o FORWARD criou (triggers, policies do menor, cron).
do $$
declare r record;
begin
  for r in
    select c.relname as tabela
    from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    execute format('drop trigger if exists _seg_guard_update_trg on public.%I',
                   r.tabela);
    execute format('drop trigger if exists _seg_specific_guard_trg on public.%I',
                   r.tabela);
    execute format('drop trigger if exists _seg_idempotency_stamp_trg on public.%I',
                   r.tabela);
  end loop;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('seg-idempotency-cleanup');
    exception when others then null;
    end;
  end if;
end $$;

drop policy if exists "seg clients menor select" on public.clients;
drop policy if exists "seg clients menor update" on public.clients;
drop policy if exists "seg clients menor delete" on public.clients;

-- 2) Restaura policies originais das tabelas afetadas (apaga as atuais
--    dessas tabelas e recria as do backup, inclusive restritivas/anon).
do $$
declare r record; v_cmd text; v_roles text; v_perm text;
begin
  for r in
    select distinct split_part(objeto, ':', 2) as tabela
    from public._seguranca_banco_backup_20261216
    where fase = 'SEGURANCA_BANCO' and objeto like 'policy:%'
  loop
    if to_regclass('public.' || r.tabela) is null then continue; end if;
    for v_cmd in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = r.tabela
    loop
      execute format('drop policy %I on public.%I', v_cmd, r.tabela);
    end loop;
  end loop;

  for r in
    select definicao::jsonb as d
    from public._seguranca_banco_backup_20261216
    where fase = 'SEGURANCA_BANCO' and objeto like 'policy:%'
  loop
    if to_regclass('public.' || (r.d ->> 'table')) is null then continue; end if;
    v_cmd := case r.d ->> 'cmd' when 'ALL' then 'all'
             else lower(r.d ->> 'cmd') end;
    v_perm := case when r.d ->> 'permissive' = 'RESTRICTIVE'
                   then 'as restrictive' else 'as permissive' end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d -> 'roles') x;
    execute format('create policy %I on public.%I %s for %s to %s %s %s',
      r.d ->> 'name', r.d ->> 'table', v_perm, v_cmd,
      coalesce(v_roles, 'public'),
      case when r.d ->> 'qual' is not null
           then 'using (' || (r.d ->> 'qual') || ')' else '' end,
      case when r.d ->> 'with_check' is not null
           then 'with check (' || (r.d ->> 'with_check') || ')' else '' end);
  end loop;
end $$;

-- 3) Restaura grants de tabela (anon/authenticated/PUBLIC) e flag de RLS.
--    service_role fica como esta (o FORWARD so garantiu CRUD, inofensivo).
do $$
declare r record; x record;
begin
  for r in
    select split_part(objeto, ':', 2) as tabela, definicao
    from public._seguranca_banco_backup_20261216
    where fase = 'SEGURANCA_BANCO' and objeto like 'grants:%'
  loop
    if to_regclass('public.' || r.tabela) is null then continue; end if;
    execute format('revoke all on table public.%I from public, anon, authenticated',
                   r.tabela);
    for x in
      select e ->> 'grantee' as grantee, e ->> 'privilege' as privilege
      from jsonb_array_elements(r.definicao::jsonb) e
      where e ->> 'grantee' in ('anon', 'authenticated', 'PUBLIC')
    loop
      execute format('grant %s on table public.%I to %s',
                     x.privilege, r.tabela,
                     case when x.grantee = 'PUBLIC' then 'public'
                          else quote_ident(x.grantee) end);
    end loop;
  end loop;

  -- tabelas do pacote sem grant salvo = nao tinham grant: revoga o minimo
  -- que o FORWARD concedeu (so nas que tem registro de RLS no backup).
  for r in
    select split_part(objeto, ':', 2) as tabela, definicao
    from public._seguranca_banco_backup_20261216
    where fase = 'SEGURANCA_BANCO' and objeto like 'rls:%'
  loop
    if to_regclass('public.' || r.tabela) is null then continue; end if;
    if not exists (select 1 from public._seguranca_banco_backup_20261216 b
                   where b.fase = 'SEGURANCA_BANCO'
                     and b.objeto = 'grants:' || r.tabela) then
      execute format('revoke all on table public.%I from public, anon, authenticated',
                     r.tabela);
    end if;
    if r.definicao = 'false' then
      execute format('alter table public.%I disable row level security',
                     r.tabela);
    else
      execute format('alter table public.%I enable row level security',
                     r.tabela);
    end if;
  end loop;

  -- grants de coluna originais
  for r in
    select split_part(objeto, ':', 2) as tabela, definicao
    from public._seguranca_banco_backup_20261216
    where fase = 'SEGURANCA_BANCO' and objeto like 'colgrants:%'
  loop
    if to_regclass('public.' || r.tabela) is null then continue; end if;
    for x in
      select e ->> 'column' as coluna, e ->> 'grantee' as grantee,
             e ->> 'privilege' as privilege
      from jsonb_array_elements(r.definicao::jsonb) e
    loop
      execute format('grant %s (%I) on table public.%I to %s',
                     x.privilege, x.coluna, r.tabela,
                     case when x.grantee = 'PUBLIC' then 'public'
                          else quote_ident(x.grantee) end);
    end loop;
  end loop;
end $$;

-- 4) Views: volta security_invoker ao estado salvo e restaura a ACL salva
--    quando ela existia (sem ACL salva, mantem o grant minimo do FORWARD).
do $$
declare r record; v_invoker boolean;
begin
  for r in
    select split_part(objeto, ':', 2) as view_name, definicao::jsonb as d
    from public._seguranca_banco_backup_20261216
    where fase = 'SEGURANCA_BANCO' and objeto like 'view:%'
  loop
    if to_regclass('public.' || r.view_name) is null then continue; end if;
    select coalesce(bool_or(o like 'security_invoker=true'), false)
      into v_invoker
      from jsonb_array_elements_text(
             coalesce(r.d -> 'reloptions', '[]'::jsonb)) o;
    begin
      execute format('alter view public.%I set (security_invoker = %s)',
                     r.view_name, v_invoker);
    exception when others then
      raise notice 'ROLLBACK: security_invoker de % nao restaurado (%).',
        r.view_name, sqlerrm;
    end;
  end loop;
end $$;

-- 5) Funcoes de idempotencia: definicao original (md5) de volta.
do $$
declare r record;
begin
  for r in
    select definicao
    from public._seguranca_banco_backup_20261216
    where fase = 'SEGURANCA_BANCO' and objeto like 'funcao:%'
  loop
    execute r.definicao;
  end loop;
end $$;

-- 6) TTL/ator e helpers _seg_* saem.
do $$
begin
  if to_regclass('public.app_idempotency_keys') is not null then
    alter table public.app_idempotency_keys
      drop column if exists expires_at,
      drop column if exists actor_user_id;
  end if;
end $$;

drop function if exists public._seg_idempotency_cleanup();
drop function if exists public._seg_idempotency_stamp();
drop function if exists public._seg_idempotency_hash(jsonb);
drop function if exists public._seg_sha256_hex(text);
drop function if exists public._seg_specific_guard();
drop function if exists public._seg_guard_update();
drop function if exists public._seg_can_read_minor();
drop function if exists public._seg_client_is_minor(boolean, text);
drop function if exists public._seg_actor_id();

-- Marker sai para permitir reaplicar o FORWARD (que substitui o backup
-- antigo por um fresco, na mesma transacao).
delete from public._seguranca_banco_backup_20261216
where fase = 'SEGURANCA_BANCO' and objeto = 'marker';

commit;
