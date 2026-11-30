-- Mostra exatamente QUAL chave legada nao tem o override CRUD correspondente.
-- Somente leitura.
select u.name, u.email, m.permission_key as legado,
       count(a.new_slug) as esperadas,
       count(ov.permission_slug) filter (where ov.allow) as gravadas,
       string_agg(a.new_slug, ', ' order by a.new_slug) as chaves_esperadas,
       string_agg(ov.permission_slug, ', ' order by ov.permission_slug) filter (where ov.allow) as chaves_gravadas
from public.demo_permissions m
join public.users u on u.id=m.user_id
left join public.permission_aliases a on a.legacy_slug=m.permission_key
left join public.user_permission_overrides ov
       on ov.permission_slug=a.new_slug and ov.user_id=m.user_id and ov.allow
group by u.id, u.name, u.email, m.permission_key
having count(a.new_slug) > 0 and count(ov.permission_slug) filter (where ov.allow) = 0
order by u.name, m.permission_key;

-- Tambem mostra usuarios com chave legada que nao tem ALIAS (esperadas=0)
select u.name, m.permission_key as legado
from public.demo_permissions m
join public.users u on u.id=m.user_id
where not exists (select 1 from public.permission_aliases a where a.legacy_slug=m.permission_key)
order by u.name, m.permission_key;
