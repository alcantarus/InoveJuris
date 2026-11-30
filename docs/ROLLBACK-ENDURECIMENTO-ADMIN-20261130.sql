-- ROLLBACK — Item 4 / endurecimento LOTE 3: administracao e modulos
-- Remove somente as 28 policies restritivas deste lote.
-- Lotes 1 e 2, P0 e dados permanecem intactos.

begin;

drop policy if exists "D demo documentos insert" on public.client_documents;
drop policy if exists "D demo documentos update" on public.client_documents;
drop policy if exists "D demo documentos delete" on public.client_documents;

drop policy if exists "D demo membros select" on public.user_organizations;
drop policy if exists "D demo membros insert" on public.user_organizations;
drop policy if exists "D demo membros update" on public.user_organizations;
drop policy if exists "D demo membros delete" on public.user_organizations;

drop policy if exists "D demo config insert" on public.system_settings;
drop policy if exists "D demo config update" on public.system_settings;
drop policy if exists "D demo config delete" on public.system_settings;

drop policy if exists "D demo marketing templates select" on public.birthday_templates;
drop policy if exists "D demo marketing templates insert" on public.birthday_templates;
drop policy if exists "D demo marketing templates update" on public.birthday_templates;
drop policy if exists "D demo marketing templates delete" on public.birthday_templates;
drop policy if exists "D demo marketing mensagens select" on public.birthday_messages;
drop policy if exists "D demo marketing mensagens insert" on public.birthday_messages;
drop policy if exists "D demo marketing mensagens update" on public.birthday_messages;
drop policy if exists "D demo marketing mensagens delete" on public.birthday_messages;
drop policy if exists "D demo marketing logs select" on public.marketing_logs;
drop policy if exists "D demo marketing logs insert" on public.marketing_logs;
drop policy if exists "D demo marketing logs update" on public.marketing_logs;
drop policy if exists "D demo marketing logs delete" on public.marketing_logs;
drop policy if exists "D demo marketing leads select" on public.leads;
drop policy if exists "D demo marketing leads insert" on public.leads;
drop policy if exists "D demo marketing leads update" on public.leads;
drop policy if exists "D demo marketing leads delete" on public.leads;

drop policy if exists "D demo backup select" on public.backup_logs;
drop policy if exists "D demo backup insert" on public.backup_logs;

commit;
