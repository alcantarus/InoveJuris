-- ROLLBACK — FASE 3, PARTE 1: remove helpers novos e restaura defs substituidas.
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
-- Ordem de rollback recomendada: RLS-DEMO -> BACKFILL-DEMO -> HELPERS.
-- ATENCAO: se RLS-DEMO ainda estiver ativo, NAO rode este rollback antes de
-- ROLLBACK-FASE3-RLS-DEMO, pois app_my_permissions/user_permissions_for podem
-- ser usados por fluxos dependentes.

begin;

-- Restaura funcoes que ja existiam antes do FORWARD (se houver backup)
do $rb_defs$
declare r record;
begin
  if to_regclass('public.backup_fase3_helpers_defs_20261201') is null then
    raise notice 'backup_fase3_helpers_defs_20261201 nao existe; funcoes pre-existentes nao serao restauradas automaticamente.';
    return;
  end if;
  for r in
    select proname, identity_args, definicao
      from public.backup_fase3_helpers_defs_20261201
     order by id desc
  loop
    execute r.definicao;
    raise notice 'Restaurada %.%(%).', 'public', r.proname, r.identity_args;
  end loop;
end
$rb_defs$;

-- Remove funcoes novas criadas pela Fase 3 (nao existiam antes)
drop function if exists public.user_can_for(bigint, uuid, text);
drop function if exists public.user_can_any_for(bigint, uuid, text[]);
drop function if exists public.user_permissions_for(bigint, uuid);
drop function if exists public.user_alias_slugs(text);

-- Se app_my_permissions/app_unified_replace_access nao existiam antes e nao
-- foram restauradas pelo backup, avalie manualmente antes de dropar.
-- Este rollback NAO as dropa por seguranca.

notify pgrst, 'reload schema';

commit;