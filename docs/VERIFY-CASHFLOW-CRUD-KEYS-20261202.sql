-- VERIFY — Cashflow CRUD keys (20261202)
-- Somente leitura.

select slug, description
from public.permissions
where slug in ('cashflow.read','cashflow.create','cashflow.update','cashflow.delete')
order by slug;

select legacy_slug, new_slug
from public.permission_aliases
where new_slug in ('cashflow.create','cashflow.update','cashflow.delete')
order by legacy_slug, new_slug;

select
  case
    when (select count(*) from public.permissions where slug in ('cashflow.create','cashflow.update','cashflow.delete')) = 3
     and (select count(*) from public.permission_aliases where legacy_slug='p6' and new_slug in ('cashflow.create','cashflow.update','cashflow.delete')) = 3
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from public.permissions where slug in ('cashflow.create','cashflow.update','cashflow.delete')) as perms,
  (select count(*) from public.permission_aliases where legacy_slug='p6' and new_slug in ('cashflow.create','cashflow.update','cashflow.delete')) as aliases_p6;
