-- PARCEIROS F1 — ROLLBACK.
-- Restaura RPCs de lista/busca do backup, remove tabelas/colunas novas.
-- NÃO apaga pessoas criadas a partir de indicadores (são cadastros válidos)
-- nem desfaz indicators.client_id de quem foi ligado — apenas remove a
-- coluna. Papéis gravados somem com client_roles: exporte antes se já
-- houve reclassificação manual que precise ser refeita.
begin;

do $$
declare r record;
begin
  if not exists (select 1 from public._parceiros_backup_20261216 where fase = 'F1') then
    raise exception 'Abortado: backup da F1 não encontrado.';
  end if;
  for r in select definicao from public._parceiros_backup_20261216
            where fase = 'F1' and objeto like 'function:%'
  loop
    execute r.definicao;
  end loop;
end $$;

drop function if exists public.grant_client_role(bigint, text, text, text);
drop function if exists public.end_client_role(bigint, text, text, text);
drop function if exists public.get_clients_with_process_summary(int, int, text, text, text[], uuid);

-- Recria a assinatura antiga a partir do backup (já executada acima se a
-- definição salva era a antiga; garante grant histórico).
grant execute on function public.get_clients_with_process_summary(int, int, text, text)
  to anon, authenticated, service_role;
grant execute on function public.search_all(text, text) to anon, authenticated, service_role;

drop table if exists public.partner_payables;
drop table if exists public.partner_supplier_profiles;
drop table if exists public.partner_migration_conflicts;
drop table if exists public.client_roles;

alter table public.indicators
  drop column if exists client_id,
  drop column if exists migrated_at;

drop trigger if exists trg_parceiros_client_document on public.clients;
drop function if exists public.parceiros_normalize_client_document();
drop index if exists public.clients_document_unique_org_env;
alter table public.clients
  drop column if exists document_normalized,
  drop column if exists document_type;

-- A constraint legada UNIQUE(document, environment) NÃO é recriada
-- automaticamente (pode falhar com dados novos); definição no backup F1.

delete from public._parceiros_backup_20261216 where fase = 'F1';
notify pgrst, 'reload schema';
commit;
