-- ============================================================================
-- COFRE POR ÁREA — ROLLBACK (16/12/2026).
-- ATENÇÃO: apaga as tabelas do cofre. Segredos já migrados e cujo texto
-- antigo já foi apagado NÃO voltam — só rode se o VERIFY mostrar que ainda
-- não há migração concluída, ou com backup conferido. clients."inssPassword"
-- não é tocado aqui.
-- ============================================================================
begin;

do $$
begin
  if not exists (select 1 from public._parceiros_backup_20261216 where fase = 'COFRE') then
    raise exception 'Abortado: COFRE não consta como aplicado.';
  end if;
end $$;

drop table if exists public.partner_vault_audit;
drop table if exists public.partner_area_values;
drop table if exists public.partner_area_field_defs;

-- Slugs do cofre: remove concessões e depois os slugs. Se alguma outra
-- tabela referenciar permissions e bloquear, o erro mostra qual é;
-- apague as linhas vault.* dela e rode de novo.
delete from public.role_permissions
 where permission_id in (select id from public.permissions where slug like 'vault.%');
delete from public.permissions where slug like 'vault.%';

delete from public._parceiros_backup_20261216 where fase = 'COFRE';

notify pgrst, 'reload schema';
commit;
