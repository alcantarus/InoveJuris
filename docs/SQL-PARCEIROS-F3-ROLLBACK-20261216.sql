-- PARCEIROS F3 — ROLLBACK: restaura RPC anterior (DELETE+INSERT).
-- Histórico já gravado NÃO se perde, mas volta a ser apagado a cada
-- salvamento. Colunas end_reason/proof_document_id são mantidas.
begin;
do $$
declare v_def text;
begin
  select definicao into v_def from public._parceiros_backup_20261216
   where fase = 'F3' and objeto = 'function:save_client_guardians';
  if v_def is null then raise exception 'Abortado: backup da F3 não encontrado.'; end if;
  execute v_def;
end $$;
drop function if exists public.save_client_guardians_v2(bigint, text, jsonb, bigint, text, text);
grant delete on table public.client_relationships to authenticated;
create policy "parceiros relationships delete" on public.client_relationships
  for delete to authenticated
  using (organization_id = public._tenant_claim_organization_id()
         and environment = public._rls_environment()
         and public.user_can('clients.update'));
delete from public._parceiros_backup_20261216 where fase = 'F3';
notify pgrst, 'reload schema';
commit;
