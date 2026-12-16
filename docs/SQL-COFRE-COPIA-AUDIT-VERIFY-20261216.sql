-- VERIFY (somente leitura): constraint atual de partner_vault_audit.action
select conname, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conrelid = 'public.partner_vault_audit'::regclass and contype = 'c';
select environment, organization_id, action, count(*) as linhas
  from public.partner_vault_audit
 group by environment, organization_id, action
 order by environment, organization_id, action;
