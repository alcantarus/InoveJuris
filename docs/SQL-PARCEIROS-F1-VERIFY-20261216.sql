-- PARCEIROS F1 — VERIFY (somente leitura).
-- ANTES do FORWARD: duplicados de documento (resolver D7), colunas NOT NULL
-- de clients (insert da migração de indicadores), contratos client_id.
-- DEPOIS: papéis por tipo, indicadores ligados/conflitos, KPI idêntico.

-- Duplicados que abortam o índice único:
select organization_id, environment,
       regexp_replace(document, '\D', '', 'g') as document_normalized,
       count(*) as qtd, array_agg(id) as client_ids, array_agg(name) as nomes
  from public.clients
 where document is not null
   and length(regexp_replace(document, '\D', '', 'g')) in (11, 14)
 group by 1, 2, 3
having count(*) > 1
 order by qtd desc;

-- Candidatos a "só responsável" p/ reclassificação manual (D3):
select c.id, c.name, c.document, c.environment
  from public.clients c
 where exists (select 1 from public.client_relationships r
                where r.related_client_id = c.id
                  and (r.valid_until is null or r.valid_until >= current_date))
   and not exists (select 1 from public.contracts co where co.client_id = c.id)
   and not exists (select 1 from public.processes pr where pr.client_id = c.id)
 order by c.name;

select column_name, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public' and table_name in ('clients', 'contracts', 'indicators')
   and (is_nullable = 'NO' or column_name in ('client_id', 'clientId', 'indicator_id'))
 order by table_name, ordinal_position;

-- Depois do FORWARD (erro esperado antes dele):
select role, environment, count(*) as pessoas
  from public.client_roles where valid_until is null
 group by role, environment order by environment, role;

select count(*) filter (where client_id is not null) as indicadores_ligados,
       count(*) filter (where client_id is null) as indicadores_em_conflito
  from public.indicators;

select * from public.partner_migration_conflicts where resolved_at is null order by id;

select 'kpi_clientes' as check_name, count(distinct client_id)::text as valor
  from public.client_roles where role = 'cliente' and valid_until is null;
