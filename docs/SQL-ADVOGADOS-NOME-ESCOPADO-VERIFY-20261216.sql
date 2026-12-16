-- ADVOGADOS — NOME ESCOPADO: VERIFY (somente leitura, 16/12/2026).
-- Vazamento relatado: editar advogado em homologação mudou o nome em
-- produção, porque o nome do vinculado morava em public.users.name
-- (identidade global, sem environment). A correção grava o nome em
-- lawyers.name (organization+environment). Este VERIFY conta, por
-- environment+organization, quantos registros ainda estão sem nome
-- próprio e seriam preenchidos pelo backfill a partir de users.name.
-- Rode ANTES e DEPOIS do FORWARD. Esperado depois: sem_nome_proprio = 0
-- nos dois ambientes (exceto vinculado cujo users.name também é nulo).

select l.environment, l.organization_id,
       count(*) as advogados,
       count(*) filter (where l.name is null or btrim(l.name) = '') as sem_nome_proprio,
       count(*) filter (where (l.name is null or btrim(l.name) = '')
                          and l.user_id is not null
                          and u.name is not null and btrim(u.name) <> '') as backfill_possivel
  from public.lawyers l
  left join public.users u on u.id = l.user_id
 group by l.environment, l.organization_id
 order by l.environment, l.organization_id;
