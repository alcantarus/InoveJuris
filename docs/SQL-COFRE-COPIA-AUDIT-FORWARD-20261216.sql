-- FORWARD: permite action='copy' (copiar senha revelada fica registrado,
-- como no mockup aprovado). Alcança production e test (banco único);
-- isolamento continua por environment + organization_id nas linhas.
begin;
do $$
declare v_conname text;
begin
  select conname into v_conname from pg_constraint
   where conrelid = 'public.partner_vault_audit'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%action%';
  if v_conname is null then
    raise exception 'Abortado: constraint de action não encontrada. Rode o VERIFY.';
  end if;
  execute format('alter table public.partner_vault_audit drop constraint %I', v_conname);
end $$;
alter table public.partner_vault_audit
  add constraint partner_vault_audit_action_check
  check (action in ('reveal','copy','create','update','delete','migrate','legacy_clear','consent'));
commit;
