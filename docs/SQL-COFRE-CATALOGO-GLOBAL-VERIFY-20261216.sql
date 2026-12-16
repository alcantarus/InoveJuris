-- ============================================================================
-- COFRE — CATÁLOGO GLOBAL: VERIFY (somente leitura).
-- Rode ANTES e DEPOIS do FORWARD.
-- Esperado antes: slugs vault.* com origem production/organização de
-- produção (foi assim que o SQL do cofre os criou, replicando clients.read).
-- Esperado depois: environment e organization_id nulos nos vault.* —
-- catálogo global, como manda a unicidade permissions_slug_key. A concessão
-- continua por pessoa × organização × ambiente nas tabelas de vínculo.
-- ============================================================================

select environment, organization_id, count(*) as slugs_cofre
  from public.permissions
 where slug like 'vault.%'
 group by environment, organization_id
 order by environment nulls first, organization_id nulls first;

select column_name, is_nullable, data_type
  from information_schema.columns
 where table_schema = 'public' and table_name = 'permissions'
   and column_name in ('slug', 'environment', 'organization_id')
 order by column_name;

select count(*) as vault_total,
       count(*) filter (where environment is null and organization_id is null) as vault_global,
       count(*) filter (where environment is not null or organization_id is not null) as vault_com_origem
  from public.permissions
 where slug like 'vault.%';
