-- PARCEIROS F0 — ROLLBACK: restaura policies/view/RPC do backup e remove
-- organization_id de client_relationships. ATENÇÃO: voltar reabre a leitura
-- permissiva antiga; use só para desfazer uma aplicação que quebrou leitura
-- legítima, e reaplique o FORWARD corrigido em seguida.
begin;

do $$
begin
  if not exists (select 1 from public._parceiros_backup_20261216 where fase = 'F0') then
    raise exception 'Abortado: backup da F0 não encontrado.';
  end if;
end $$;

-- RPC e view originais (definições salvas no FORWARD).
do $$
declare v_def text;
begin
  select definicao into v_def from public._parceiros_backup_20261216
   where fase = 'F0' and objeto = 'function:save_client_guardians';
  if v_def is not null then execute v_def; end if;

  select definicao into v_def from public._parceiros_backup_20261216
   where fase = 'F0' and objeto = 'view:v_client_guardians';
  if v_def is not null then
    execute 'create or replace view public.v_client_guardians as ' || v_def;
  end if;
end $$;

alter view public.v_client_guardians set (security_invoker = false);

-- Policies: remove as da F0 e recria a permissiva original da migration
-- 20261118140000 (as restritivas da Onda 6B, se existiam, estão no backup
-- para recriação manual — ver definicao em _parceiros_backup_20261216).
drop policy if exists "parceiros relationships select" on public.client_relationships;
drop policy if exists "parceiros relationships insert" on public.client_relationships;
drop policy if exists "parceiros relationships update" on public.client_relationships;
drop policy if exists "parceiros relationships delete" on public.client_relationships;

create policy "Permissive access to client relationships"
  on public.client_relationships for all using (true) with check (true);
grant select, insert, update, delete on public.client_relationships to anon, authenticated, service_role;
grant select on public.v_client_guardians to anon, authenticated, service_role;
grant execute on function public.save_client_guardians(bigint, text, jsonb, bigint)
  to anon, authenticated, service_role;

alter table public.client_relationships drop column if exists organization_id;

delete from public._parceiros_backup_20261216 where fase = 'F0';
notify pgrst, 'reload schema';
commit;
