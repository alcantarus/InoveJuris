-- VERIFY — Fase 1 do modulo unificado (somente leitura)

-- 1) Catalogo CRUD completo
select count(*) filter (where slug like '%.read' or slug like '%.create'
                        or slug like '%.update' or slug like '%.delete'
                        or slug in ('members.manage','backup.create')) as total_crud,
       count(*) as total_permissoes
from public.permissions;

-- 2) Aliases (esperado >= 40)
select count(*) as total_aliases,
       count(*) filter (where legacy_slug = 'p2') as aliases_p2
from public.permission_aliases;

-- 3) Tabela de overrides
select count(*) as colunas
from information_schema.columns
where table_schema='public' and table_name='user_permission_overrides';

-- 4) Perfis com permissoes CRUD
select r.name, r.environment, count(rp.permission_id) as qtd
from public.roles r
left join public.role_permissions rp on rp.role_id=r.id
group by r.name, r.environment
order by r.environment, r.name;

-- 5) Helper criado e com grants
select
  to_regprocedure('public.user_can(text)') is not null as existe,
  has_function_privilege('authenticated','public.user_can(text)','EXECUTE') as auth_executa,
  has_function_privilege('anon','public.user_can(text)','EXECUTE') as anon_executa;

-- 6) NENHUMA policy alterada (esperado: contagens identicas as da Fase 0)
select tablename,
       count(*) filter (where permissive='PERMISSIVE') as permissivas,
       count(*) filter (where permissive='RESTRICTIVE') as restritivas
from pg_policies
where schemaname='public'
  and tablename in ('user_organizations','users','roles','role_permissions',
                    'user_roles','permissions','demo_permissions','organizations')
group by tablename order by tablename;

-- 7) Flags intactas (medido 24 em 01/12 — o VERIFY anterior assumia 22)
select count(*) as flags
from information_schema.columns
where table_schema='public' and table_name='users' and column_name like 'canAccess%';

-- 8) Backup preservado
select count(*) as backup_linhas
from public.backup_modulo_unificado_fase1_20261201;

-- 9) Situacao final
select case
  when (select count(*) from public.permissions
        where slug like '%.read' or slug like '%.create'
           or slug like '%.update' or slug like '%.delete') >= 40
   and (select count(*) from public.permission_aliases) >= 40
   and to_regprocedure('public.user_can(text)') is not null
   and (select count(*) from information_schema.columns
        where table_schema='public' and table_name='users'
          and column_name like 'canAccess%') = 24
   and (select count(*) from public.backup_modulo_unificado_fase1_20261201) >= 1
  then 'OK' else 'FALHA'
end as situacao;
