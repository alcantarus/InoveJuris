-- ============================================================================
-- CORREÇÃO 16/12/2026 — views do dashboard gerando 400
-- vw_cash_flow_forecast / vw_process_velocity / vw_area_efficiency não
-- expõem environment+organization_id, mas os cards filtram os dois escopos.
-- Recria as três views escopadas a partir das tabelas-fonte, com
-- security_invoker (RLS das tabelas vale) e colunas que os cards já leem.
-- Guardas abortam nomeando coluna-fonte ausente. Rode inteiro de uma vez.
-- ============================================================================
begin;

do $$
declare
  v_missing text;
begin
  select string_agg(t || '.' || c, ', ') into v_missing
    from (values
      ('installments','id'), ('installments','contract_id'),
      ('installments','dueDate'), ('installments','amount'),
      ('installments','amountPaid'), ('installments','status'),
      ('installments','environment'), ('installments','organization_id'),
      ('installments','is_excess'),
      ('contracts','id'), ('contracts','status'),
      ('contracts','contractValue'), ('contracts','product_id'),
      ('contracts','environment'), ('contracts','organization_id'),
      ('processes','last_update'), ('processes','environment'),
      ('processes','organization_id'),
      ('products','id'), ('products','law_area_id'),
      ('law_areas','id'), ('law_areas','name')
    ) as req(t, c)
   where not exists (
     select 1 from information_schema.columns
      where table_schema = 'public' and table_name = req.t
        and column_name = req.c);
  if v_missing is not null then
    raise exception 'Abortado: colunas-fonte ausentes: %. Avise antes de aplicar.', v_missing;
  end if;
end $$;

create or replace view public.vw_cash_flow_forecast
with (security_invoker = true) as
select
  i.id as installment_id,
  i.contract_id,
  i."dueDate" as due_date,
  i.amount,
  coalesce(i."amountPaid", 0) as paid_amount,
  i.status,
  greatest(i.amount - coalesce(i."amountPaid", 0), 0) as expected_amount,
  i.environment,
  i.organization_id
from public.installments i
join public.contracts c
  on c.id = i.contract_id
 and c.environment = i.environment
 and c.organization_id = i.organization_id
where i.status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Estornado')
  and c.status is distinct from 'Cancelado'
  and coalesce(i.is_excess, false) = false;

create or replace view public.vw_process_velocity
with (security_invoker = true) as
select
  p.id as process_id,
  greatest(current_date - p.last_update::date, 0) as days_since_last_movement,
  p.environment,
  p.organization_id
from public.processes p
where p.last_update is not null;

create or replace view public.vw_area_efficiency
with (security_invoker = true) as
select
  la.name as law_area,
  avg(coalesce(c."contractValue", 0)) as average_ticket,
  count(*) as contracts_count,
  c.environment,
  c.organization_id
from public.contracts c
join public.products pr on pr.id = c.product_id
join public.law_areas la on la.id = pr.law_area_id
where c.status is distinct from 'Cancelado'
group by la.name, c.environment, c.organization_id;

grant select on public.vw_cash_flow_forecast to authenticated;
grant select on public.vw_process_velocity to authenticated;
grant select on public.vw_area_efficiency to authenticated;

commit;

-- Verificação final: as três views com environment e organization_id.
select table_name, column_name
  from information_schema.columns
 where table_schema = 'public'
   and table_name in ('vw_cash_flow_forecast', 'vw_process_velocity', 'vw_area_efficiency')
   and column_name in ('environment', 'organization_id')
 order by table_name, column_name;
