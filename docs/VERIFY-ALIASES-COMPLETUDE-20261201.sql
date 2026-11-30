-- Somente leitura — cobertura do mapa p1..p12 -> CRUD
select a.legacy_slug, count(*) as qtd_crud,
       string_agg(a.new_slug, ', ' order by a.new_slug) as chaves
from public.permission_aliases a
where a.legacy_slug like 'p%'
group by a.legacy_slug
order by substring(a.legacy_slug from 2)::int;

-- Chaves CRUD que NAO tem origem em nenhuma chave legada
select p.slug
from public.permissions p
where (p.slug like '%.read' or p.slug like '%.create'
       or p.slug like '%.update' or p.slug like '%.delete')
  and not exists (select 1 from public.permission_aliases a where a.new_slug=p.slug)
order by p.slug;
