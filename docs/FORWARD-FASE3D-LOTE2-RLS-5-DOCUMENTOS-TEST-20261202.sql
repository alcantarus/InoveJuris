-- FORWARD — Fase 3D Lote 2 RLS Onda 5 (Documentos/TEST) — 02/12/2026
-- Onda 5: fecha a 3B (Documentos) — document_templates, template_variables
-- e client_documents. Escopo: environment='test' apenas.
-- Produção continua intocada (flags canAccess* até o Lote 3).
-- PREPARADO, NÃO EXECUTADO.
begin;

-- 1) Backup das policies atuais das tabelas do lote.
create table if not exists public.backup_fase3d_lote2_rls_5_documentos_test_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);
insert into public.backup_fase3d_lote2_rls_5_documentos_test_20261202 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname,
         'tablename', p.tablename,
         'policyname', p.policyname,
         'permissive', p.permissive,
         'roles', p.roles,
         'cmd', p.cmd,
         'qual', p.qual,
         'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('document_templates', 'template_variables', 'client_documents')
  and not exists (
    select 1
    from public.backup_fase3d_lote2_rls_5_documentos_test_20261202 b
    where b.tabela = p.tablename
      and b.policyname = p.policyname
      and b.cmd = p.cmd
  );

-- 2) Guarda de reaplicação.
do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L2 test crud document_templates select','L2 test crud document_templates insert',
        'L2 test crud document_templates update','L2 test crud document_templates delete',
        'L2 test crud template_variables select','L2 test crud template_variables insert',
        'L2 test crud template_variables update','L2 test crud template_variables delete',
        'L2 test crud client_documents select','L2 test crud client_documents insert',
        'L2 test crud client_documents update','L2 test crud client_documents delete'
      )
  ) then
    raise exception 'Abortado: policies L2 Onda 5 já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- 3) document_templates
--    Leitura: quem gerencia modelos (doc_templates.read), gera documentos
--    (doc_generation.create) ou acessa o módulo Documentos (documents.read).
--    Escrita: CRUD granular de documents.* (mesmo mapa da UI/organização).
create policy "L2 test crud document_templates select" on public.document_templates as restrictive for select to public
using (
  coalesce(environment, 'production') <> 'test'
  or public.user_can('documents.read')
  or public.user_can('doc_templates.read')
  or public.user_can('doc_generation.create')
);
create policy "L2 test crud document_templates insert" on public.document_templates as restrictive for insert to public
with check (coalesce(environment, 'production') <> 'test' or public.user_can('documents.create'));
create policy "L2 test crud document_templates update" on public.document_templates as restrictive for update to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('documents.update'))
with check (coalesce(environment, 'production') <> 'test' or public.user_can('documents.update'));
create policy "L2 test crud document_templates delete" on public.document_templates as restrictive for delete to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('documents.delete'));

-- 4) template_variables (pertencem ao modelo; seguem as mesmas chaves)
create policy "L2 test crud template_variables select" on public.template_variables as restrictive for select to public
using (
  coalesce(environment, 'production') <> 'test'
  or public.user_can('documents.read')
  or public.user_can('doc_templates.read')
  or public.user_can('doc_generation.create')
);
create policy "L2 test crud template_variables insert" on public.template_variables as restrictive for insert to public
with check (coalesce(environment, 'production') <> 'test' or public.user_can('documents.create'));
create policy "L2 test crud template_variables update" on public.template_variables as restrictive for update to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('documents.update'))
with check (coalesce(environment, 'production') <> 'test' or public.user_can('documents.update'));
create policy "L2 test crud template_variables delete" on public.template_variables as restrictive for delete to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('documents.delete'));

-- 5) client_documents (documentos anexados ao cliente; dado sensível)
create policy "L2 test crud client_documents select" on public.client_documents as restrictive for select to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('documents.read'));
create policy "L2 test crud client_documents insert" on public.client_documents as restrictive for insert to public
with check (coalesce(environment, 'production') <> 'test' or public.user_can('documents.create'));
create policy "L2 test crud client_documents update" on public.client_documents as restrictive for update to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('documents.update'))
with check (coalesce(environment, 'production') <> 'test' or public.user_can('documents.update'));
create policy "L2 test crud client_documents delete" on public.client_documents as restrictive for delete to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('documents.delete'));

notify pgrst, 'reload schema';
commit;
