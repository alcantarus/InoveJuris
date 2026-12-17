-- ============================================================================
-- RELATÓRIOS — CORREÇÃO (ROLLBACK, 16/12/2026)
-- Restaura as definições das 4 RPCs guardadas pelo FORWARD em
-- _backup_report_functions_20261216. Se o backup não existir ou estiver
-- incompleto, aborta com mensagem legível e nada é alterado.
-- Não apaga dado nenhum: a tabela de backup fica (auditoria e novo
-- rollback), as tabelas de guias/despesas ficam, e o helper
-- _app_report_scope_error fica (as definições restauradas dependem dele).
-- Transação única.
-- ============================================================================
begin;

do $$
declare
  v_missing text;
  r record;
begin
  if to_regclass('public._backup_report_functions_20261216') is null then
    raise exception 'Abortado: backup _backup_report_functions_20261216 não existe. O FORWARD da correção dos relatórios ainda não rodou (ou o backup foi removido); nada foi alterado.';
  end if;

  select string_agg(nome, ', ') into v_missing
    from unnest(array['app_report_recebimentos', 'app_report_a_receber',
                      'app_report_comissoes', 'app_report_gps']) as nome
   where not exists (
     select 1 from public._backup_report_functions_20261216 b
      where b.function_name = nome);
  if v_missing is not null then
    raise exception 'Abortado: backup incompleto, sem definição de: %. Nada foi alterado.', v_missing;
  end if;

  -- Sai a versão atual das 4 RPCs (recebimentos bigint correta e a
  -- assinatura uuid errada, se existir), entra a definição do backup.
  drop function if exists public.app_report_recebimentos(text, uuid, date, date, uuid, text, int, int);
  drop function if exists public.app_report_recebimentos(text, uuid, date, date, bigint, text, int, int);
  drop function if exists public.app_report_a_receber(text, uuid, date, date, boolean, text, text, text, int, int);
  drop function if exists public.app_report_comissoes(text, uuid, int, int);
  drop function if exists public.app_report_gps(text, uuid, text, int, int);

  for r in
    select function_name, definition
      from public._backup_report_functions_20261216
     where function_name in ('app_report_recebimentos', 'app_report_a_receber',
                             'app_report_comissoes', 'app_report_gps')
     order by function_name, identity_arguments
  loop
    execute r.definition;
  end loop;

  -- Grants como antes: execute só para authenticated.
  for r in
    select p.oid::regprocedure as assinatura
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('app_report_recebimentos', 'app_report_a_receber',
                         'app_report_comissoes', 'app_report_gps')
  loop
    execute format('revoke all on function %s from public, anon', r.assinatura);
    execute format('grant execute on function %s to authenticated', r.assinatura);
  end loop;

  -- Confere que as 4 voltaram; se não, a transação inteira cai.
  select string_agg(nome, ', ') into v_missing
    from unnest(array['app_report_recebimentos', 'app_report_a_receber',
                      'app_report_comissoes', 'app_report_gps']) as nome
   where not exists (
     select 1 from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = nome);
  if v_missing is not null then
    raise exception 'Abortado: restauração não trouxe: %. Nada foi alterado.', v_missing;
  end if;
end $$;

commit;
