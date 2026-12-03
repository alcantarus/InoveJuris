-- FORWARD — FASE 3D / LOTE 3: alinhamento de granularidade
-- Data: 03/12/2026 (remontado após reauditoria de chaves faltantes)
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
--
-- Contexto: a reauditoria estática (catálogo x código x rotas x UI) encontrou
-- escritas sem chave CRUD própria ou com guarda desalinhada. Este lote cria
-- APENAS as chaves que faltavam no catalogo e concede cada uma aos mesmos
-- perfis que ja possuem a chave de referencia.
--
-- O que muda (ADITIVO):
--   1) Catalogo: cria
--        audit.delete
--        tasks.read, tasks.create, tasks.update, tasks.delete
--        products.delete
--        diseases.read, diseases.create, diseases.update, diseases.delete
--        indicators.create, indicators.update, indicators.delete
--        doc_templates.delete
--        prazos.delete
--   2) Grants por espelhamento, em TODOS os ambientes:
--        audit.delete       <- audit.read
--        tasks.*            <- dashboard.read
--        products.delete    <- products.update
--        diseases.read      <- products.read
--        diseases.create    <- products.create
--        diseases.update    <- products.update
--        diseases.delete    <- products.update
--        indicators.create  <- indicators.read
--        indicators.update  <- indicators.read
--        indicators.delete  <- indicators.read
--        doc_templates.delete <- documents.delete
--        prazos.delete      <- prazos.update
--      O espelhamento preserva o conjunto efetivo atual (ninguem perde/ganha
--      acesso por este lote); a granularidade fica explicita para o switch CRUD.
--   3) Auditoria: public.backup_fase3d_lote3_granular_20261203 guarda
--      exatamente as linhas inseridas por este lote, para ROLLBACK preciso.
--
-- O que NAO muda:
--   - Nenhuma policy/RLS, nenhuma flag canAccess*, nenhum usuario/organizacao.
--   - Nenhuma linha existente de permissions/role_permissions e removida.
--   - Nao cria chaves sem evidencia de uso: calendario.delete, leads.delete,
--     receivables.delete, publicacoes.delete nao foram encontrados no codigo.
--   - doc_templates.create/update ja existem no catalogo; este lote nao os recria.
--
-- Decisoes registradas (confirmar antes de executar):
--   - diseases.* criado como modulo proprio (tabela `diseases`), espelhado de products.*.
--   - indicators.* espelhado de indicators.read porque a UI atual usa read para escrever.
--   - doc_templates.delete espelhado de documents.delete porque a UI atual usa documents.delete.
--   - prazos.delete espelhado de prazos.update porque a UI atual usa prazos.update.
--
-- Idempotente: pode rodar mais de uma vez (on conflict do nothing).
-- Rollback: ROLLBACK-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql
-- Conferir: VERIFY-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql

begin;

-- 0) Auditoria do que este lote inseriu (acesso so por service_role).
create table if not exists public.backup_fase3d_lote3_granular_20261203 (
  role_id bigint not null,
  permission_id bigint not null,
  adicionado_em timestamptz not null default now(),
  primary key (role_id, permission_id)
);
alter table public.backup_fase3d_lote3_granular_20261203 enable row level security;
revoke all on table public.backup_fase3d_lote3_granular_20261203
  from anon, authenticated;

-- 1) Catalogo CRUD: chaves que faltavam.
insert into public.permissions (slug, description) values
  ('audit.delete', 'Excluir logs de auditoria'),
  ('tasks.read', 'Visualizar tarefas'),
  ('tasks.create', 'Cadastrar tarefas'),
  ('tasks.update', 'Editar tarefas'),
  ('tasks.delete', 'Excluir tarefas'),
  ('products.delete', 'Excluir produtos'),
  ('diseases.read', 'Visualizar doencas'),
  ('diseases.create', 'Cadastrar doencas'),
  ('diseases.update', 'Editar doencas'),
  ('diseases.delete', 'Excluir doencas'),
  ('indicators.create', 'Cadastrar indicadores'),
  ('indicators.update', 'Editar indicadores'),
  ('indicators.delete', 'Excluir indicadores'),
  ('doc_templates.delete', 'Excluir modelos de documento'),
  ('prazos.delete', 'Excluir prazos')
on conflict (slug) do nothing;

-- 2) Grants espelhando a chave de referencia (todos os ambientes).
with alvo(reference_slug, new_slug) as (
  values
    ('audit.read',      'audit.delete'),
    ('dashboard.read',  'tasks.read'),
    ('dashboard.read',  'tasks.create'),
    ('dashboard.read',  'tasks.update'),
    ('dashboard.read',  'tasks.delete'),
    ('products.update', 'products.delete'),
    ('products.read',   'diseases.read'),
    ('products.create', 'diseases.create'),
    ('products.update', 'diseases.update'),
    ('products.update', 'diseases.delete'),
    ('indicators.read', 'indicators.create'),
    ('indicators.read', 'indicators.update'),
    ('indicators.read', 'indicators.delete'),
    ('documents.delete','doc_templates.delete'),
    ('prazos.update',   'prazos.delete')
),
alvo_roles as (
  select distinct rp.role_id, pnew.id as permission_id
    from alvo a
    join public.permissions pref on pref.slug = a.reference_slug
    join public.role_permissions rp on rp.permission_id = pref.id
    join public.permissions pnew on pnew.slug = a.new_slug
),
ins as (
  insert into public.role_permissions (role_id, permission_id)
  select role_id, permission_id from alvo_roles
  on conflict do nothing
  returning role_id, permission_id
)
insert into public.backup_fase3d_lote3_granular_20261203 (role_id, permission_id)
select role_id, permission_id from ins
on conflict do nothing;

commit;

-- Resumo desta execucao (somente leitura).
select r.environment,
       r.name as perfil,
       p.slug as chave,
       count(*) as linhas
  from public.backup_fase3d_lote3_granular_20261203 b
  join public.roles r on r.id = b.role_id
  join public.permissions p on p.id = b.permission_id
 group by r.environment, r.name, p.slug
 order by r.environment, r.name, p.slug;
