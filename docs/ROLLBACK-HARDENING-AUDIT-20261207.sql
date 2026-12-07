-- ============================================================================
-- ROLLBACK - Hardening da auditoria de 07/12/2026
--
-- Restaura as definições originais capturadas em
-- public.backup_hardening_audit_20261207. Não apaga o backup.
-- Executar no SQL Editor do Supabase.
-- ============================================================================

begin;

do $do$
declare
  r record;
begin
  for r in
    select proname, definicao
      from public.backup_hardening_audit_20261207
     order by proname
  loop
    execute r.definicao;
    raise notice 'Restaurada: %', r.proname;
  end loop;
end
$do$;

commit;

-- Verificação pós-rollback (esperado: situacao = 'FALHA: marcador não encontrado'):
-- select 'app_admin_impersonate' as proname,
--        case when position('Somente superadministradores podem assumir'
--              in pg_get_functiondef('public.app_admin_impersonate(uuid,bigint,text,text)'::regprocedure)) > 0
--             then 'AINDA COM HARDENING' else 'ROLLBACK OK' end;
