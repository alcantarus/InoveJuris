-- ROLLBACK — Cashflow CRUD keys (20261202)
-- Remove apenas o que o FORWARD adicionou (aliases p6->cashflow.* e permissões se não existiam antes).
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

delete from public.permission_aliases
where legacy_slug='p6' and new_slug in ('cashflow.create','cashflow.update','cashflow.delete');

-- Remove permissões somente se não existiam antes do FORWARD (backup.existed=false)
delete from public.permissions p
using public.backup_cashflow_crud_keys_20261202 b
where p.slug = b.slug
  and b.existed = false
  and b.slug in ('cashflow.create','cashflow.update','cashflow.delete');

notify pgrst, 'reload schema';

commit;
