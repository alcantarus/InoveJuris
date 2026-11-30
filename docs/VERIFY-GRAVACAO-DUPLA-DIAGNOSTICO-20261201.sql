-- Diagnostico da gravacao dupla para TODOS os usuarios — somente leitura.
select 'total_usuarios' as criterio,
       (select count(*) from public.users) as valor
union all
select 'usuarios_com_overrides',
       (select count(distinct ov.user_id) from public.user_permission_overrides ov)
union all
select 'total_overrides_allow',
       (select count(*) from public.user_permission_overrides where allow)
union all
select 'usuarios_com_chaves_legadas',
       (select count(distinct dp.user_id) from public.demo_permissions dp)
union all
select 'total_chaves_legadas',
       (select count(*) from public.demo_permissions)
union all
select 'auditoria_overrides',
       (select count(*) from public.audit_logs where table_name='user_permission_overrides')
union all
select 'auditoria_demo_permissions',
       (select count(*) from public.audit_logs where table_name='demo_permissions')
order by criterio;

-- Resumo por usuario (nome, vinculos, overrides, chaves legadas)
select u.name, u.email,
       (select count(*) from public.user_permission_overrides ov
         where ov.user_id=u.id and ov.allow) as overrides_allow,
       (select count(*) from public.user_permission_overrides ov
         where ov.user_id=u.id and not ov.allow) as overrides_deny,
       (select count(*) from public.demo_permissions dp
         where dp.user_id=u.id) as chaves_legadas
from public.users u
order by u.name;
