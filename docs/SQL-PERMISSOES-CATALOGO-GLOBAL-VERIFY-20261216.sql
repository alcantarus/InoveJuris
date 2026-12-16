-- ============================================================================
-- PERMISSÕES — CATÁLOGO GLOBAL: VERIFY (somente leitura, 16/12/2026).
--
-- Contexto: liberar acesso em homologação gravou, a conferência relida
-- divergiu nomeando cashflow.create, cashflow.update e vault.* (6 áreas),
-- e o acesso anterior foi restaurado. Os vault.* já estavam com origem
-- nula (SQL-COFRE-CATALOGO-GLOBAL aplicado, vault_global=40) e mesmo assim
-- não gravaram — ou seja, normalizar só o cofre não bastou: alguma leitura/
-- gravação das RPCs unified ainda trata a origem da linha do catálogo
-- (permissions.environment/organization_id) como escopo, e slug cuja
-- origem não é exatamente o ambiente+organização alvo some do efetivo.
-- permissions.slug é único GLOBAL (permissions_slug_key): origem é só
-- registro de onde a linha nasceu, nunca escopo de concessão.
--
-- Rode ANTES do FORWARD e mande a saída completa. O bloco 2 prevê quais
-- slugs falhariam em cada organização se o filtro for estrito por origem:
-- os nomeados na divergência (cashflow.create/update, vault.*) têm de
-- aparecer como "falharia" na organização de homologação. Se NÃO
-- aparecerem, NÃO rode o FORWARD: a causa é outra e a definição das
-- funções (bloco 4) é o que decide o próximo passo.
-- ============================================================================

-- Bloco 1: censo de origem do catálogo inteiro.
select environment, organization_id, count(*) as slugs
  from public.permissions
 group by environment, organization_id
 order by environment nulls first, organization_id nulls first;

-- Bloco 2: previsão por organização — slug cuja origem não bate
-- exatamente com ambiente+organização alvo falharia numa gravação/leitura
-- que filtre o catálogo por origem (origem nula incluída: foi o caso dos
-- vault.* depois da normalização parcial).
select o.name as organizacao,
       case when o.is_demo then 'test' else 'production' end as ambiente_alvo,
       p.slug,
       p.environment as origem_environment,
       p.organization_id as origem_organization_id,
       'falharia' as previsao
  from public.organizations o
 cross join public.permissions p
 where p.environment is distinct from (case when o.is_demo then 'test' else 'production' end)
    or p.organization_id is distinct from o.id
 order by organizacao, p.slug;

-- Bloco 3: origem dos slugs nomeados na divergência de 16/12/2026.
select slug, environment, organization_id
  from public.permissions
 where slug in ('cashflow.create', 'cashflow.update', 'cashflow.read',
                'receivables.create', 'receivables.update', 'clients.read')
    or slug like 'vault.%'
 order by slug;

-- Bloco 4: definição viva das RPCs envolvidas (não estão no repo).
-- É aqui que se confirma onde o catálogo é filtrado por origem.
select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos,
       p.prosecdef as security_definer,
       pg_get_functiondef(p.oid) as definicao
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_unified_set_access', 'app_unified_access',
                     'app_unified_replace_access', 'app_unified_preview',
                     'user_can_for', 'user_can')
 order by p.proname, argumentos;

-- Bloco 5: forma das tabelas de concessão (onde mora o isolamento de
-- verdade: pessoa x organização x ambiente).
select table_name, column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public'
   and (table_name like '%permission%' or table_name like '%override%'
        or table_name in ('roles', 'role_permissions', 'user_roles',
                          'user_organizations'))
 order by table_name, ordinal_position;

-- Bloco 6: constraints do catálogo (unicidade global do slug).
select conname, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conrelid = 'public.permissions'::regclass
 order by conname;
