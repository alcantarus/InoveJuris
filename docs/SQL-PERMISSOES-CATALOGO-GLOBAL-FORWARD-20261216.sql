-- ============================================================================
-- PERMISSÕES — CATÁLOGO GLOBAL: FORWARD (16/12/2026).
--
-- PRÉ-REQUISITO: rodar o VERIFY antes e conferir que o bloco 2 prevê os
-- slugs nomeados na divergência (cashflow.create/update, vault.*) como
-- "falharia" na organização de homologação. Se não prevê, NÃO rode isto.
--
-- Causa: permissions.slug é único GLOBAL (permissions_slug_key), mas
-- environment/organization_id da linha ficaram como "origem" de onde o
-- slug nasceu (seed em produção, seed em homologação, cofre normalizado
-- para nulo). As RPCs unified de gravação/leitura do acesso efetivo
-- filtram o catálogo por essa origem: slug cuja origem não é exatamente
-- o ambiente+organização alvo não grava/não aparece no efetivo, a
-- conferência slug a slug reprova e o acesso anterior é restaurado
-- (proteção correta, caminho errado).
--
-- Correção, sem conceder acesso a ninguém:
--  1. Backup da origem de TODOS os slugs e da definição viva das RPCs.
--  2. Origem nula no catálogo inteiro = catálogo global explícito.
--  3. Patch nas RPCs: remove SÓ o filtro de origem sobre o alias da
--     tabela permissions (alias.environment/organization_id = ... vira
--     true). Filtro de ambiente/organização das tabelas de CONCESSÃO
--     (roles, user_roles, exceções, membership) não é tocado: isolamento
--     continua pessoa x organização x ambiente onde ele mora.
--  4. Se sobrar qualquer referência alias.environment/organization_id
--     depois do patch, ABORTA tudo (transação única): nada fica pela
--     metade e a definição viva volta no VERIFY para ajuste manual.
-- Banco único: alcança production e test; concessão isolada por
-- environment + organization_id nas tabelas de vínculo não é tocada.
-- ROLLBACK restaura definições e origem do backup.
-- ============================================================================
begin;

create table if not exists public._permissoes_catalogo_backup_20261216 (
  slug text primary key,
  environment text,
  organization_id uuid,
  backed_up_at timestamptz not null default now()
);

insert into public._permissoes_catalogo_backup_20261216 (slug, environment, organization_id)
select slug, environment, organization_id
  from public.permissions
on conflict (slug) do nothing;

create table if not exists public._permissoes_funcoes_backup_20261216 (
  proname text not null,
  argumentos text not null,
  definicao text not null,
  backed_up_at timestamptz not null default now(),
  primary key (proname, argumentos)
);

insert into public._permissoes_funcoes_backup_20261216 (proname, argumentos, definicao)
select p.proname,
       pg_get_function_identity_arguments(p.oid),
       pg_get_functiondef(p.oid)
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_unified_set_access', 'app_unified_access',
                     'app_unified_replace_access', 'app_unified_preview',
                     'user_can_for', 'user_can')
on conflict (proname, argumentos) do nothing;

-- Patch alias-consciente: só o alias de `permissions` em cada função.
do $$
declare
  r record;
  v_def text;
  v_alias text;
  v_aliases text[];
  v_col text;
begin
  for r in
    select p.oid, p.proname, pg_get_functiondef(p.oid) as definicao
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('app_unified_set_access', 'app_unified_access',
                         'app_unified_replace_access', 'app_unified_preview',
                         'user_can_for', 'user_can')
  loop
    v_def := r.definicao;

    -- Aliases de permissions nesta definição (+ o próprio nome da tabela).
    select array_agg(distinct a) into v_aliases
      from (
        select (regexp_matches(v_def,
                  '(?:from|join)\s+(?:public\.)?permissions\s+(?:as\s+)?([a-z_][a-z0-9_]*)',
                  'gi'))[1] as a
        union select 'permissions'
      ) s
     where a not in ('where', 'on', 'join', 'left', 'right', 'inner',
                     'outer', 'cross', 'group', 'order', 'limit');

    foreach v_alias in array coalesce(v_aliases, array['permissions'])
    loop
      foreach v_col in array array['environment', 'organization_id']
      loop
        -- coalesce(alias.col[::text], '') = coalesce(expr, '')
        v_def := regexp_replace(v_def,
          'coalesce\(\s*' || v_alias || '\.' || v_col ||
          '(::text)?\s*,\s*''''\s*\)\s*=\s*coalesce\([^)]*\)',
          'true', 'gi');
        -- alias.col = expr  |  alias.col is not distinct from expr
        v_def := regexp_replace(v_def,
          '\m' || v_alias || '\.' || v_col ||
          '\s*(=|is\s+not\s+distinct\s+from)\s*([a-z_][a-z0-9_.]*(\([^)]*\))?|''[^'']*'')',
          'true', 'gi');
        -- expr = alias.col
        v_def := regexp_replace(v_def,
          '([a-z_][a-z0-9_.]*(\([^)]*\))?|''[^'']*'')\s*=\s*' ||
          v_alias || '\.' || v_col || '\M',
          'true', 'gi');
      end loop;

      -- Sobrou referência à origem do catálogo? Aborta: patch incompleto
      -- não pode ir para produção/homologação pela metade.
      if v_def ~* ('\m' || v_alias || '\.(environment|organization_id)\M') then
        raise exception
          'Abortado: % ainda referencia %.environment/organization_id após o patch. Nada foi aplicado; mande a definição do VERIFY bloco 4.',
          r.proname, v_alias;
      end if;
    end loop;

    if v_def <> r.definicao then
      execute v_def;
      raise notice 'Patch aplicado em %', r.proname;
    else
      raise notice 'Sem filtro de origem em % (nada a corrigir)', r.proname;
    end if;
  end loop;
end $$;

-- Catálogo inteiro global: origem nula em todos os slugs, não só vault.*.
update public.permissions
   set environment = null,
       organization_id = null
 where environment is not null
    or organization_id is not null;

commit;

-- Depois: rode o VERIFY de novo — bloco 1 com uma linha só (nulo/nulo) e
-- bloco 2 sem nenhuma linha "falharia". Aí libere o acesso em homologação
-- pela tela: tem de gravar e conferir igual, slug a slug.
