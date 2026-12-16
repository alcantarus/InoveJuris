-- ROLLBACK: volta a constraint sem 'copy'. Só vale se não houver linha
-- action='copy' (apague/arquive essas linhas antes, com decisão registrada).
begin;
alter table public.partner_vault_audit drop constraint partner_vault_audit_action_check;
alter table public.partner_vault_audit
  add constraint partner_vault_audit_action_check
  check (action in ('reveal','create','update','delete','migrate','legacy_clear','consent'));
commit;
