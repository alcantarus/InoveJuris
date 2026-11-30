-- DIAGNOSTICO — FASE 3 (somente leitura) — 01/12/2026
-- UMA unica instrucao SELECT: devolve uma linha so, com o objeto "diagnostico".
-- Nao cria tabela, nao altera nada, nao abre transacao.
--
-- Cada chave corresponde a uma condicao do gate da secao 8 do VERIFY-FASE3.
-- Leitura:
--   user_can_for .. replace_access  -> true = a funcao existe (HELPERS aplicado)
--   auth_* / cliente_nao_le_outros  -> true = grants corretos
--                                     (null = funcao ausente)
--   backup_overrides / backup_rls   -> numero = tabela existe com conteudo;
--                                     null = tabela ausente (passo nao rodou)
--   backfill_overrides              -> linhas com reason 'backfill fase 3%'
--   membros_divergentes             -> deve ser 0
--   helper_usa_crud                 -> deve ser true (RLS-DEMO aplicado)
--   policies_com_helper             -> comparar com a secao 5 da medicao
--   backfill_fora_demo              -> deve ser 0 (producao intacta)
--
-- Truque: counts e divergencia rodam via query_to_xml, que executa o SQL em
-- tempo de execucao. Assim a consulta nao quebra quando uma tabela/funcao do
-- passo seguinte ainda nao existe (devolve null naquela chave).

select jsonb_build_object(
  'user_can_for',
    to_regprocedure('public.user_can_for(bigint,uuid,text)') is not null,
  'user_can_any_for',
    to_regprocedure('public.user_can_any_for(bigint,uuid,text[])') is not null,
  'user_permissions_for',
    to_regprocedure('public.user_permissions_for(bigint,uuid)') is not null,
  'user_alias_slugs',
    to_regprocedure('public.user_alias_slugs(text)') is not null,
  'app_my_permissions',
    to_regprocedure('public.app_my_permissions(uuid)') is not null,
  'replace_access',
    to_regprocedure('public.app_unified_replace_access(uuid,bigint,uuid,text[])') is not null,

  -- CASE evita chamar has_function_privilege quando a funcao ainda nao existe
  -- (null nas chaves = funcao ausente).
  'auth_le_my_permissions',
    case
      when to_regprocedure('public.app_my_permissions(uuid)') is null then null
      else has_function_privilege(
        'authenticated',
        to_regprocedure('public.app_my_permissions(uuid)'),
        'EXECUTE')
    end,
  'auth_grava_acesso',
    case
      when to_regprocedure('public.app_unified_replace_access(uuid,bigint,uuid,text[])') is null
        then null
      else has_function_privilege(
        'authenticated',
        to_regprocedure('public.app_unified_replace_access(uuid,bigint,uuid,text[])'),
        'EXECUTE')
    end,
  'cliente_nao_le_outros',
    case
      when to_regprocedure('public.user_can_for(bigint,uuid,text)') is null then null
      else not has_function_privilege(
        'authenticated',
        to_regprocedure('public.user_can_for(bigint,uuid,text)'),
        'EXECUTE')
    end,

  'backup_overrides',
    case
      when to_regclass('public.backup_fase3_overrides_20261201') is null then null
      else (xpath('/row/c/text()', query_to_xml(
        $bq$select count(*) as c from public.backup_fase3_overrides_20261201$bq$,
        false, true, '')))[1]::text::bigint
    end,
  'backup_rls',
    case
      when to_regclass('public.backup_fase3_rls_20261201') is null then null
      else (xpath('/row/c/text()', query_to_xml(
        $rq$select count(*) as c from public.backup_fase3_rls_20261201$rq$,
        false, true, '')))[1]::text::bigint
    end,
  'backfill_overrides',
    case
      when to_regclass('public.user_permission_overrides') is null then null
      else (xpath('/row/c/text()', query_to_xml(
        $fq$select count(*) as c from public.user_permission_overrides
             where reason like 'backfill fase 3%'$fq$,
        false, true, '')))[1]::text::bigint
    end,
  'backfill_fora_demo',
    case
      when to_regclass('public.user_permission_overrides') is null then null
      else (xpath('/row/c/text()', query_to_xml(
        $pq$select count(*) as c
              from public.user_permission_overrides o
              join public.organizations org on org.id = o.organization_id
             where o.reason like 'backfill fase 3%' and not org.is_demo$pq$,
        false, true, '')))[1]::text::bigint
    end,

  'membros_divergentes',
    case
      when to_regprocedure('public.user_permissions_for(bigint,uuid)') is null
        then null
      else (xpath('/row/c/text()', query_to_xml(
        $dq$
        with demo as (
          select id from public.organizations where is_demo order by created_at limit 1
        ),
        membros as (
          select distinct u.id
            from public.users u
            join public.user_organizations uo
              on uo.user_id = u.id
             and uo.organization_id = (select id from demo)
             and uo.is_active
        ),
        comparado as (
          select m.id,
            coalesce((
              select array_agg(distinct a.new_slug order by a.new_slug)
                from public.demo_permissions dp
                join public.permission_aliases a on a.legacy_slug = dp.permission_key
               where dp.user_id = m.id
                 and dp.organization_id = (select id from demo)
            ), '{}'::text[]) as desejado,
            public.user_permissions_for(m.id, (select id from demo)) as efetivo
          from membros m
        )
        select count(*) as c from comparado where desejado is distinct from efetivo
        $dq$, false, true, '')))[1]::text::bigint
    end,
  'membros_demo',
    case
      when to_regprocedure('public.user_permissions_for(bigint,uuid)') is null
        then null
      else (xpath('/row/c/text()', query_to_xml(
        $mq$select count(distinct u.id) as c
              from public.users u
              join public.user_organizations uo
                on uo.user_id = u.id and uo.is_active
              join public.organizations o
                on o.id = uo.organization_id and o.is_demo$mq$,
        false, true, '')))[1]::text::bigint
    end,

  'helper_usa_crud',
    case
      when to_regprocedure('public._rls_demo_allowed(text)') is null then null
      else pg_get_functiondef('public._rls_demo_allowed(text)'::regprocedure)
           like '%permission_aliases%'
    end,
  'policies_com_helper',
    (select count(*)
       from pg_policy p
      where pg_get_expr(p.polqual, p.polrelid) like '%_rls_demo_allowed%'
         or pg_get_expr(p.polwithcheck, p.polrelid) like '%_rls_demo_allowed%')
) as diagnostico;
