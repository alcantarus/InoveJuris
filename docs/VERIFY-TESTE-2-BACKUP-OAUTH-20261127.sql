-- VERIFY - Teste 2: backup e OAuth (somente leitura)
-- 27/11/2026
--
-- Ambiente declarado: production + test (banco unico; a linha OAuth e global).
-- Nao imprime tokens, emails nem valores de configuracao: apenas presenca,
-- tamanho e contagens.
-- Termina em ROLLBACK.

begin;

select jsonb_pretty(jsonb_build_object(
  'ambiente_declarado', 'production + test',
  'verificado_em', now(),
  'system_settings', (
    select jsonb_agg(jsonb_build_object(
      'key', key,
      'environment', environment,
      'org_nula', organization_id is null,
      'tem_email', value::text like '%email%',
      'tem_refresh_token', value::text like '%refresh_token%',
      'tamanho_valor', length(value::text),
      'updated_at', updated_at
    ) order by key, environment)
    from public.system_settings
    where key in ('backup_status', 'email_oauth_google', 'email_oauth_outlook')
  ),
  'email_oauth_no_teste', (
    select count(*)
    from public.system_settings
    where key like 'email_oauth_%' and environment = 'test'
  ),
  'backup_logs_ultima_hora', (
    -- backup_logs nao tem coluna environment: contagem global.
    select count(*) from public.backup_logs where created_at > now() - interval '1 hour'
  ),
  'audit_generate_ultima_hora', (
    select jsonb_object_agg(environment, qtd order by environment)
    from (
      select environment, count(*) as qtd
      from public.audit_logs
      where table_name = 'backups'
        and action = 'generate'
        and performed_at > now() - interval '1 hour'
      group by environment
    ) g
  )
)) as resumo;

rollback;
