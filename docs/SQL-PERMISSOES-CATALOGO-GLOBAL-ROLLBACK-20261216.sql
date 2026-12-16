-- ============================================================================
-- PERMISSÕES — CATÁLOGO GLOBAL: ROLLBACK (16/12/2026).
-- Restaura a definição viva das RPCs e a origem dos slugs a partir dos
-- backups criados pelo FORWARD. Não mexe em concessão nenhuma: acesso
-- gravado continua gravado; só volta o comportamento anterior das RPCs
-- (inclusive o defeito de divergência em homologação).
-- ============================================================================
begin;

do $$
declare
  r record;
begin
  if to_regclass('public._permissoes_funcoes_backup_20261216') is null then
    raise exception 'Abortado: backup de funções não existe. O FORWARD foi aplicado?';
  end if;

  for r in
    select definicao from public._permissoes_funcoes_backup_20261216
  loop
    execute r.definicao;
  end loop;
end $$;

update public.permissions p
   set environment = b.environment,
       organization_id = b.organization_id
  from public._permissoes_catalogo_backup_20261216 b
 where b.slug = p.slug;

commit;

-- Depois: rode o VERIFY — bloco 1 volta ao censo de origem anterior.
