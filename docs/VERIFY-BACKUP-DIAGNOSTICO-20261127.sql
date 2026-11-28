-- VERIFY - diagnostico do log de backup (somente leitura)
-- 27/11/2026
--
-- Ambiente declarado: production + test (banco unico).
-- Nao imprime tokens, emails nem IDs de usuario: apenas mapeamento de org,
-- status extraido e contagens. Termina em ROLLBACK.

begin;

select jsonb_pretty(jsonb_build_object(
  'ambiente_declarado', 'production + test',
  'verificado_em', now(),
  'backup_status_linhas', (
    select jsonb_agg(jsonb_build_object(
      'environment', environment,
      'org', case
        when organization_id is null then 'nula'
        when organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid then 'production'
        when organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid then 'test/demo'
        else 'outra'
      end,
      'status_extraido', value ->> 'status',
      'last_backup_date', value ->> 'last_backup_date',
      'tamanho_valor', length(value::text),
      'updated_at', updated_at
    ) order by environment, updated_at)
    from public.system_settings
    where key = 'backup_status'
  ),
  'backup_logs', (
    select jsonb_build_object(
      'total', count(*),
      'ultimo', (
        select jsonb_build_object(
          'created_at', created_at,
          'status', status,
          'file_name', file_name
        )
        from public.backup_logs
        order by created_at desc
        limit 1
      )
    )
    from public.backup_logs
  ),
  'audit_generate_recentes', (
    select jsonb_agg(jsonb_build_object(
      'environment', environment,
      'performed_at', performed_at,
      'filename', new_data ->> 'filename'
    ) order by performed_at desc)
    from (
      select environment, performed_at, new_data
      from public.audit_logs
      where table_name = 'backups' and action = 'generate'
      order by performed_at desc
      limit 5
    ) g
  ),
  'system_settings_constraints', (
    select jsonb_agg(conname order by conname)
    from pg_constraint
    where conrelid = 'public.system_settings'::regclass
  )
)) as resumo;

rollback;
