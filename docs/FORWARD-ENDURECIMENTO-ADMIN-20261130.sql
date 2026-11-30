-- FORWARD — Item 4 / endurecimento LOTE 3: administracao e modulos
-- Data: 30/11/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: adiciona policies AS RESTRICTIVE para p8..p12.
-- O que NAO muda: producao (helper devolve true), policies P0, lotes 1 e 2.
-- Mapeamento:
--   p8  enviar documentos ......... client_documents (escrita)
--   p9  gerenciar membros ......... user_organizations (leitura/escrita)
--   p10 configuracoes ............. system_settings (escrita; leitura livre
--       para nao quebrar o bootstrap de configuracoes da aplicacao)
--   p11 marketing ................. birthday_templates, birthday_messages,
--       marketing_logs, leads (leitura/escrita)
--   p12 backup manual ............. backup_logs (leitura/insercao)
-- Para desfazer: ROLLBACK-ENDURECIMENTO-ADMIN-20261130.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $guard$
declare
  v_escrita integer;
begin
  select count(*) into v_escrita
    from pg_policy p
   where p.polname like 'D demo escrita %';

  if v_escrita <> 15 then
    raise exception 'Abortado: execute antes os lotes 1 e 2 (escrita=%).', v_escrita;
  end if;
end
$guard$;

-- p8: enviar documentos
drop policy if exists "D demo documentos insert" on public.client_documents;
create policy "D demo documentos insert"
on public.client_documents as restrictive for insert to public
with check (public._rls_demo_allowed('p8'));
drop policy if exists "D demo documentos update" on public.client_documents;
create policy "D demo documentos update"
on public.client_documents as restrictive for update to public
using (public._rls_demo_allowed('p8'))
with check (public._rls_demo_allowed('p8'));
drop policy if exists "D demo documentos delete" on public.client_documents;
create policy "D demo documentos delete"
on public.client_documents as restrictive for delete to public
using (public._rls_demo_allowed('p8'));

-- p9: gerenciar membros
drop policy if exists "D demo membros select" on public.user_organizations;
create policy "D demo membros select"
on public.user_organizations as restrictive for select to public
using (public._rls_demo_allowed('p9'));
drop policy if exists "D demo membros insert" on public.user_organizations;
create policy "D demo membros insert"
on public.user_organizations as restrictive for insert to public
with check (public._rls_demo_allowed('p9'));
drop policy if exists "D demo membros update" on public.user_organizations;
create policy "D demo membros update"
on public.user_organizations as restrictive for update to public
using (public._rls_demo_allowed('p9'))
with check (public._rls_demo_allowed('p9'));
drop policy if exists "D demo membros delete" on public.user_organizations;
create policy "D demo membros delete"
on public.user_organizations as restrictive for delete to public
using (public._rls_demo_allowed('p9'));

-- p10: configuracoes (somente escrita; leitura permanece livre)
drop policy if exists "D demo config insert" on public.system_settings;
create policy "D demo config insert"
on public.system_settings as restrictive for insert to public
with check (public._rls_demo_allowed('p10'));
drop policy if exists "D demo config update" on public.system_settings;
create policy "D demo config update"
on public.system_settings as restrictive for update to public
using (public._rls_demo_allowed('p10'))
with check (public._rls_demo_allowed('p10'));
drop policy if exists "D demo config delete" on public.system_settings;
create policy "D demo config delete"
on public.system_settings as restrictive for delete to public
using (public._rls_demo_allowed('p10'));

-- p11: marketing
drop policy if exists "D demo marketing templates select" on public.birthday_templates;
create policy "D demo marketing templates select"
on public.birthday_templates as restrictive for select to public
using (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing templates insert" on public.birthday_templates;
create policy "D demo marketing templates insert"
on public.birthday_templates as restrictive for insert to public
with check (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing templates update" on public.birthday_templates;
create policy "D demo marketing templates update"
on public.birthday_templates as restrictive for update to public
using (public._rls_demo_allowed('p11'))
with check (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing templates delete" on public.birthday_templates;
create policy "D demo marketing templates delete"
on public.birthday_templates as restrictive for delete to public
using (public._rls_demo_allowed('p11'));

drop policy if exists "D demo marketing mensagens select" on public.birthday_messages;
create policy "D demo marketing mensagens select"
on public.birthday_messages as restrictive for select to public
using (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing mensagens insert" on public.birthday_messages;
create policy "D demo marketing mensagens insert"
on public.birthday_messages as restrictive for insert to public
with check (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing mensagens update" on public.birthday_messages;
create policy "D demo marketing mensagens update"
on public.birthday_messages as restrictive for update to public
using (public._rls_demo_allowed('p11'))
with check (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing mensagens delete" on public.birthday_messages;
create policy "D demo marketing mensagens delete"
on public.birthday_messages as restrictive for delete to public
using (public._rls_demo_allowed('p11'));

drop policy if exists "D demo marketing logs select" on public.marketing_logs;
create policy "D demo marketing logs select"
on public.marketing_logs as restrictive for select to public
using (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing logs insert" on public.marketing_logs;
create policy "D demo marketing logs insert"
on public.marketing_logs as restrictive for insert to public
with check (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing logs update" on public.marketing_logs;
create policy "D demo marketing logs update"
on public.marketing_logs as restrictive for update to public
using (public._rls_demo_allowed('p11'))
with check (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing logs delete" on public.marketing_logs;
create policy "D demo marketing logs delete"
on public.marketing_logs as restrictive for delete to public
using (public._rls_demo_allowed('p11'));

drop policy if exists "D demo marketing leads select" on public.leads;
create policy "D demo marketing leads select"
on public.leads as restrictive for select to public
using (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing leads insert" on public.leads;
create policy "D demo marketing leads insert"
on public.leads as restrictive for insert to public
with check (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing leads update" on public.leads;
create policy "D demo marketing leads update"
on public.leads as restrictive for update to public
using (public._rls_demo_allowed('p11'))
with check (public._rls_demo_allowed('p11'));
drop policy if exists "D demo marketing leads delete" on public.leads;
create policy "D demo marketing leads delete"
on public.leads as restrictive for delete to public
using (public._rls_demo_allowed('p11'));

-- p12: backup manual
drop policy if exists "D demo backup select" on public.backup_logs;
create policy "D demo backup select"
on public.backup_logs as restrictive for select to public
using (public._rls_demo_allowed('p12'));
drop policy if exists "D demo backup insert" on public.backup_logs;
create policy "D demo backup insert"
on public.backup_logs as restrictive for insert to public
with check (public._rls_demo_allowed('p12'));

commit;
