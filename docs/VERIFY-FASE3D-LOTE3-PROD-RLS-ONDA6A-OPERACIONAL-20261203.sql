-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6A (Operacional) — 03/12/2026
-- Somente leitura. 16 policies esperadas.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda6a_20261203;

select tablename, policyname, permissive, cmd
from pg_policies
where schemaname = 'public'
  and policyname like 'L3 prod crud lawyers %'
   or (schemaname='public' and policyname like 'L3 prod crud tasks %')
   or (schemaname='public' and policyname like 'L3 prod crud kanban_boards %')
   or (schemaname='public' and policyname like 'L3 prod crud kanban_columns %')
order by tablename, cmd, policyname;

with expected(name) as (values
  ('L3 prod crud lawyers select'),('L3 prod crud lawyers insert'),('L3 prod crud lawyers update'),('L3 prod crud lawyers delete'),
  ('L3 prod crud tasks select'),('L3 prod crud tasks insert'),('L3 prod crud tasks update'),('L3 prod crud tasks delete'),
  ('L3 prod crud kanban_boards select'),('L3 prod crud kanban_boards insert'),('L3 prod crud kanban_boards update'),('L3 prod crud kanban_boards delete'),
  ('L3 prod crud kanban_columns select'),('L3 prod crud kanban_columns insert'),('L3 prod crud kanban_columns update'),('L3 prod crud kanban_columns delete')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname = 'public' and policyname in (select name from expected)
)
select case
         when (select count(*) from found) = 16
          and (select count(*) from found where permissive = 'RESTRICTIVE') = 16
          and (select count(*) from found
               where coalesce(qual, '') ilike '%environment%production%'
                  or coalesce(with_check, '') ilike '%environment%production%') = 16
         then 'OK' else 'INVESTIGAR'
       end as situacao,
       (select count(*) from found) as policies_encontradas,
       (select count(*) from found where permissive = 'RESTRICTIVE') as restritivas,
       (select count(*) from public.backup_fase3d_lote3_prod_rls_onda6a_20261203) as backup_rows;
