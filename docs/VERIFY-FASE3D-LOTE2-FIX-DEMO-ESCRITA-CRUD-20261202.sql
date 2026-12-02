-- VERIFY — Fase 3D Lote 2 Fix: D demo escrita aceita CRUD novo (20261202)
-- Somente leitura.

-- 1) Backup
select count(*) as backup_rows
from public.backup_fase3d_lote2_fix_demo_escrita_20261202;

-- 2) Policies alvo
select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and policyname in (
    'D demo escrita clientes insert',
    'D demo escrita clientes update',
    'D demo escrita clientes delete',
    'D demo escrita contratos insert',
    'D demo escrita contratos update',
    'D demo escrita contratos delete'
  )
order by tablename, cmd, policyname;

-- 3) Gate
with expected(name) as (
  values
    ('D demo escrita clientes insert'),
    ('D demo escrita clientes update'),
    ('D demo escrita clientes delete'),
    ('D demo escrita contratos insert'),
    ('D demo escrita contratos update'),
    ('D demo escrita contratos delete')
),
found as (
  select policyname, permissive, cmd, qual, with_check
  from pg_policies
  where schemaname='public'
    and policyname in (select name from expected)
)
select
  case
    when (select count(*) from found) = 6
     and (select count(*) from found where permissive='RESTRICTIVE') = 6
     and (select count(*) from found f join expected e on e.name=f.policyname) = 6
     and (select count(*) from found
          where coalesce(qual,'') ilike '%_rls_demo_allowed%'
            and coalesce(qual,'') ilike '%user_can%'
            or (coalesce(with_check,'') ilike '%_rls_demo_allowed%' and coalesce(with_check,'') ilike '%user_can%')
         ) >= 6
     and (select count(*) from public.backup_fase3d_lote2_fix_demo_escrita_20261202) >= 6
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where permissive='RESTRICTIVE') as restritivas,
  (select count(*) from found
    where (coalesce(qual,'') ilike '%user_can%' or coalesce(with_check,'') ilike '%user_can%')
  ) as com_user_can,
  (select count(*) from public.backup_fase3d_lote2_fix_demo_escrita_20261202) as backup_rows;
