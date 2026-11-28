-- ============================================================================
-- VERIFY — estado da chave tenant_test_scope (somente leitura)
-- 27/11/2026
--
-- Mostra apenas contagens e o modo da configuração, sem linhas completas.
-- Banco único; production/test são rótulos de environment.
-- ============================================================================

begin;

select current_database() as database,
       'linhas tenant_test_scope' as bloco,
       count(*) as encontrado,
       count(*) filter (where environment = 'production') as em_production,
       count(*) filter (where organization_id is null) as sem_organization_id,
       string_agg(distinct coalesce(value->>'mode', 'sem modo'), ', ' order by coalesce(value->>'mode', 'sem modo')) as modos,
       -- organization_id pode vir preenchido pelo trigger de tenant; o helper
       -- não filtra por ele, então o critério é environment + mode.
       case when count(*) = 1
                 and count(*) filter (where environment = 'production') = 1
                 and bool_and(coalesce(value->>'mode', '') = 'shared')
            then 'OK — canonica' else 'CONFERIR' end as situacao
  from public.system_settings
 where key = 'tenant_test_scope'

union all

select current_database(), 'helper _rls_test_shared',
       case when public._rls_test_shared() then 1 else 0 end,
       null,
       null,
       null,
       case when public._rls_test_shared() then 'OK — true' else 'CONFERIR — false' end

order by 2;

rollback;
