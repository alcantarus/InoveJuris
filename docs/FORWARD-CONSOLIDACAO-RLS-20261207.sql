-- ============================================================================
-- FORWARD - Consolidação final de RLS - 07/12/2026
--
-- Objetivo: remover o acesso herdado (default privileges) de anon/authenticated
-- nas tabelas internas de backup/snapshot do schema public. Essas tabelas têm
-- RLS habilitado sem policies (deny-all), mas ainda carregavam GRANTs de tabela
-- para anon/authenticated. Nenhuma tela do sistema as consulta (backup/restore
-- usa service_role no servidor).
--
-- Não altera tabelas de negócio nem policies existentes.
-- ============================================================================

do $$
declare
  r record;
  v_count int := 0;
begin
  for r in
    select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and (
         c.relname like 'backup\_%' escape '\'
         or c.relname like '%\_backup%' escape '\'
         or c.relname like '\_%' escape '\'
       )
  loop
    execute format('revoke all on table public.%I from anon, authenticated', r.relname);
    v_count := v_count + 1;
  end loop;
  raise notice 'Tabelas internas revogadas: %', v_count;
end $$;
