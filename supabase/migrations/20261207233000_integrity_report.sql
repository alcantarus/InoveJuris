-- ============================================================================
-- Relatório de integridade do banco (varredura completa) - 07/12/2026
--
-- Substitui a checagem antiga (13 tabelas fixas no navegador + 8 regras de órfãos
-- via check_database_orphans) por uma varredura no servidor, em etapas:
--   tables · policies · functions · orphans · links · size
--
-- Somente leitura. SECURITY DEFINER para enxergar o schema completo mesmo com
-- RLS ativa (dono da função ignora RLS).
-- ============================================================================

create or replace function public.app_integrity_report(p_stage text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_stage text := lower(btrim(coalesce(p_stage, '')));
  v_tables jsonb;
  v_policies jsonb;
  v_functions jsonb;
  v_orphans jsonb := '[]'::jsonb;
  v_links jsonb;
  v_size jsonb;
  r record;
  v_count bigint;
begin
  if v_stage not in ('', 'tables', 'policies', 'functions', 'orphans', 'links', 'size') then
    return jsonb_build_object('success', false, 'error', 'Etapa inválida.');
  end if;

  -- 1) Tabelas e cobertura de RLS
  if v_stage in ('', 'tables') then
    select jsonb_build_object(
             'tables_total', count(*),
             'tables_without_rls', count(*) filter (where not c.relrowsecurity)
           )
      into v_tables
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r';
    if v_stage = 'tables' then
      return jsonb_build_object('success', true, 'stage', 'tables', 'data', v_tables);
    end if;
  end if;

  -- 2) Policies e permissivas
  if v_stage in ('', 'policies') then
    select jsonb_build_object(
             'policies_total', count(*),
             'permissive', count(*) filter (where qual = 'true' or with_check = 'true')
           )
      into v_policies
      from pg_policies
     where schemaname = 'public';
    if v_stage = 'policies' then
      return jsonb_build_object('success', true, 'stage', 'policies', 'data', v_policies);
    end if;
  end if;

  -- 3) Funções SECURITY DEFINER
  if v_stage in ('', 'functions') then
    select jsonb_build_object('definer_functions', count(*))
      into v_functions
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef;
    if v_stage = 'functions' then
      return jsonb_build_object('success', true, 'stage', 'functions', 'data', v_functions);
    end if;
  end if;

  -- 4) Órfãos em TODAS as chaves estrangeiras de coluna única do schema public
  if v_stage in ('', 'orphans') then
    for r in
      select con.conname,
             con.conrelid::regclass::text as child,
             con.confrelid::regclass::text as parent,
             a.attname as child_col,
             pa.attname as parent_col
        from pg_constraint con
        join pg_namespace n on n.oid = con.connamespace
        join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
        join pg_attribute pa on pa.attrelid = con.confrelid and pa.attnum = con.confkey[1]
       where con.contype = 'f'
         and n.nspname = 'public'
         and array_length(con.conkey, 1) = 1
       order by 2, 4
       limit 300
    loop
      execute format(
        'select count(*) from %s c left join %s p on c.%I = p.%I where c.%I is not null and p.%I is null',
        r.child, r.parent, r.child_col, r.parent_col, r.child_col, r.parent_col
      ) into v_count;

      if v_count > 0 then
        v_orphans := v_orphans || jsonb_build_object(
          'table', r.child,
          'foreign_key', r.child_col,
          'parent', r.parent,
          'orphans', v_count
        );
      end if;
    end loop;

    if v_stage = 'orphans' then
      return jsonb_build_object('success', true, 'stage', 'orphans', 'data', jsonb_build_object('orphans', v_orphans));
    end if;
  end if;

  -- 5) Links públicos ativos
  if v_stage in ('', 'links') then
    select jsonb_build_object(
             'onboarding', (select count(*) from public.client_onboarding_tokens),
             'indicator', (select count(*) from public.indicator_tokens),
             'invites', (select count(*) from public.member_invites)
           )
      into v_links;
    if v_stage = 'links' then
      return jsonb_build_object('success', true, 'stage', 'links', 'data', v_links);
    end if;
  end if;

  -- 6) Tamanho do banco
  if v_stage in ('', 'size') then
    v_size := jsonb_build_object('database_bytes', pg_database_size(current_database()));
    if v_stage = 'size' then
      return jsonb_build_object('success', true, 'stage', 'size', 'data', v_size);
    end if;
  end if;

  return jsonb_build_object(
    'success', true,
    'stage', 'all',
    'data', jsonb_build_object(
      'tables', v_tables,
      'policies', v_policies,
      'functions', v_functions,
      'orphans', v_orphans,
      'links', v_links,
      'size', v_size
    )
  );
end;
$function$;

revoke all on function public.app_integrity_report(text) from public;
grant execute on function public.app_integrity_report(text) to authenticated, service_role;
revoke execute on function public.app_integrity_report(text) from anon;
