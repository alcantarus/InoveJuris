-- Diagnostico do FALHA da Fase 1 — somente leitura.
-- Rode e cole o resultado: cada linha diz qual criterio passou ou falhou.

select 'crud_permissoes_>=40' as criterio,
       (select count(*) from public.permissions
         where slug like '%.read' or slug like '%.create'
            or slug like '%.update' or slug like '%.delete') as valor,
       ((select count(*) from public.permissions
          where slug like '%.read' or slug like '%.create'
             or slug like '%.update' or slug like '%.delete') >= 40) as passou
union all
select 'aliases_>=40',
       (select count(*) from public.permission_aliases),
       ((select count(*) from public.permission_aliases) >= 40)
union all
select 'helper_existe',
       case when to_regprocedure('public.user_can(text)') is not null then 1 else 0 end,
       to_regprocedure('public.user_can(text)') is not null
union all
select 'flags_=22',
       (select count(*) from information_schema.columns
         where table_schema='public' and table_name='users'
           and column_name like 'canAccess%'),
       ((select count(*) from information_schema.columns
          where table_schema='public' and table_name='users'
            and column_name like 'canAccess%') = 22)
union all
select 'backup_>=1',
       (select count(*) from public.backup_modulo_unificado_fase1_20261201),
       ((select count(*) from public.backup_modulo_unificado_fase1_20261201) >= 1)
union all
select 'overrides_tabela_existe',
       case when to_regclass('public.user_permission_overrides') is not null then 1 else 0 end,
       to_regclass('public.user_permission_overrides') is not null
order by criterio;
