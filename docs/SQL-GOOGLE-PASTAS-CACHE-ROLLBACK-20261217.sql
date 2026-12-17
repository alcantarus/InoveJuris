-- ============================================================================
-- GOOGLE PASTAS CACHE — ROLLBACK (17/12/2026).
--
-- Desfaz só o cache: remove tenant_google_folders (com o trigger/função
-- de updated_at). Não toca em tenant_google_connections, não concede
-- nem retira permissão de ninguém e NÃO apaga pasta nenhuma no Drive.
--
-- Efeito prático: as linhas são cache descartável; sem elas, a próxima
-- resolução de subpasta volta a depender da busca por nome (com o
-- risco conhecido de duplicar pasta legada invisível ao drive.file).
-- O código falha suave sem a tabela, então o rollback não quebra
-- rotina nenhuma — só perde os IDs já aprendidos.
--
-- Guardas (divergiu, aborta tudo, nada é removido):
-- - Se a tabela existir com forma diferente do desenho (colunas ou PK),
--   ABORTA: tabela homônima de outro desenho não é removida por aqui.
-- - Se _tenant_google_folders_touch for usada por trigger de outra
--   tabela, ou existir com forma que não é a função de trigger deste
--   desenho, ABORTA.
-- Idempotente: rodar de novo, já removido, não quebra.
-- ============================================================================
begin;

do $$
declare
  v_colunas text[];
  v_pk text;
begin
  if to_regclass('public.tenant_google_folders') is not null then
    select array_agg(column_name order by column_name) into v_colunas
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'tenant_google_folders';
    if v_colunas is distinct from array[
      'created_at', 'environment', 'folder_id', 'folder_name',
      'google_account_fingerprint', 'organization_id', 'parent_folder_id',
      'path_key', 'updated_at'] then
      raise exception 'Abortado: tenant_google_folders com colunas diferentes do desenho (%). Rode o VERIFY e mande a saída; nada foi removido.', v_colunas;
    end if;

    select pg_get_indexdef(i.indexrelid) into v_pk
      from pg_index i
      join pg_class t on t.oid = i.indrelid
      join pg_namespace n on n.oid = t.relnamespace
     where n.nspname = 'public'
       and t.relname = 'tenant_google_folders'
       and i.indisprimary;
    if v_pk is null
       or v_pk not like '%(organization_id, environment, path_key)%' then
      raise exception 'Abortado: tenant_google_folders sem a PK (organization_id, environment, path_key). Rode o VERIFY e mande a saída; nada foi removido.';
    end if;
  end if;

  if exists (
    select 1 from pg_trigger tr
      join pg_class t on t.oid = tr.tgrelid
      join pg_namespace n on n.oid = t.relnamespace
      join pg_proc f on f.oid = tr.tgfoid
      join pg_namespace fn on fn.oid = f.pronamespace
     where fn.nspname = 'public'
       and f.proname = '_tenant_google_folders_touch'
       and not (n.nspname = 'public'
                and t.relname = 'tenant_google_folders')
       and not tr.tgisinternal
  ) then
    raise exception 'Abortado: _tenant_google_folders_touch é usada por trigger de outra tabela. Rode o VERIFY e mande a saída; nada foi removido.';
  end if;

  -- Função homônima que não é função de trigger sem argumentos não é a
  -- deste desenho: não remover.
  if exists (
    select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = '_tenant_google_folders_touch'
       and (p.prorettype <> 'pg_catalog.trigger'::regtype
            or p.pronargs <> 0)
  ) then
    raise exception 'Abortado: _tenant_google_folders_touch existe com forma diferente da função de trigger deste desenho. Rode o VERIFY e mande a saída; nada foi removido.';
  end if;
end $$;

do $$
begin
  if to_regclass('public.tenant_google_folders') is not null then
    execute 'drop trigger if exists tenant_google_folders_touch
               on public.tenant_google_folders';
  end if;
end $$;
drop table if exists public.tenant_google_folders;
drop function if exists public._tenant_google_folders_touch();

notify pgrst, 'reload schema';
commit;

-- Depois: rode o VERIFY — última linha tem de voltar a
-- PRONTO_PARA_FORWARD.
select
  to_regclass('public.tenant_google_folders') is null as tabela_removida,
  not exists (
    select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = '_tenant_google_folders_touch') as funcao_removida;
