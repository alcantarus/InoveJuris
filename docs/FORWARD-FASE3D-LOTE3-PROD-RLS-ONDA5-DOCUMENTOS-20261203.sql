-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 5 (Documentos) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Onda 5: document_templates, template_variables, client_documents.
-- Escopo: environment='production'. Test NÃO afetado.
--
-- Diferença vs Onda 5 test: escrita de templates aceita também doc_templates.create/update/delete
-- (alinhamento granular 20261203 / storage-policy), preservando compatibilidade com documents.*.
--
-- O que muda: 12 policies RESTRICTIVE.
-- O que NÃO muda: P0, policies de test, dados, grants, funções.
-- Para desfazer: ROLLBACK-FASE3D-LOTE3-PROD-RLS-ONDA5-DOCUMENTOS-20261203.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda5_documentos_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda5_documentos_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('document_templates', 'template_variables', 'client_documents')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda5_documentos_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L3 prod crud document_templates select','L3 prod crud document_templates insert',
        'L3 prod crud document_templates update','L3 prod crud document_templates delete',
        'L3 prod crud template_variables select','L3 prod crud template_variables insert',
        'L3 prod crud template_variables update','L3 prod crud template_variables delete',
        'L3 prod crud client_documents select','L3 prod crud client_documents insert',
        'L3 prod crud client_documents update','L3 prod crud client_documents delete'
      )
  ) then
    raise exception 'Abortado: policies L3 prod Onda 5 já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- document_templates
create policy "L3 prod crud document_templates select" on public.document_templates as restrictive for select to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('documents.read')
    or public.user_can('doc_templates.read')
    or public.user_can('doc_generation.create')
  );
create policy "L3 prod crud document_templates insert" on public.document_templates as restrictive for insert to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('documents.create')
    or public.user_can('doc_templates.create')
  );
create policy "L3 prod crud document_templates update" on public.document_templates as restrictive for update to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('documents.update')
    or public.user_can('doc_templates.update')
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('documents.update')
    or public.user_can('doc_templates.update')
  );
create policy "L3 prod crud document_templates delete" on public.document_templates as restrictive for delete to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('documents.delete')
    or public.user_can('doc_templates.delete')
  );

-- template_variables
create policy "L3 prod crud template_variables select" on public.template_variables as restrictive for select to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('documents.read')
    or public.user_can('doc_templates.read')
    or public.user_can('doc_generation.create')
  );
create policy "L3 prod crud template_variables insert" on public.template_variables as restrictive for insert to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('documents.create')
    or public.user_can('doc_templates.create')
  );
create policy "L3 prod crud template_variables update" on public.template_variables as restrictive for update to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('documents.update')
    or public.user_can('doc_templates.update')
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('documents.update')
    or public.user_can('doc_templates.update')
  );
create policy "L3 prod crud template_variables delete" on public.template_variables as restrictive for delete to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('documents.delete')
    or public.user_can('doc_templates.delete')
  );

-- client_documents
create policy "L3 prod crud client_documents select" on public.client_documents as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('documents.read'));
create policy "L3 prod crud client_documents insert" on public.client_documents as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('documents.create'));
create policy "L3 prod crud client_documents update" on public.client_documents as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('documents.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('documents.update'));
create policy "L3 prod crud client_documents delete" on public.client_documents as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('documents.delete'));

notify pgrst, 'reload schema';

commit;
