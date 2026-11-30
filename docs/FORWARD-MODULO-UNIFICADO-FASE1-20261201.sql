-- FORWARD — Fase 1 do modulo unificado (01/12/2026)
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda (ADITIVO): catalogo CRUD em permissions, tabela permission_aliases,
--   tabela user_permission_overrides e helper public.user_can(text).
--   Preenche role_permissions dos perfis existentes com as chaves CRUD.
-- O que NAO muda: nenhuma policy, nenhuma flag canAccess*, nenhuma RPC,
--   nenhum comportamento visivel. user_can() ainda NAO e chamado por nada.
-- Backup: public.backup_modulo_unificado_fase1_20261201 (contagens anteriores).
-- Para desfazer: ROLLBACK-MODULO-UNIFICADO-FASE1-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_modulo_unificado_fase1_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  total_permissoes integer,
  total_role_permissions integer,
  total_overrides integer
);

do $bkp$
declare
  v_overrides integer := 0;
begin
  if to_regclass('public.user_permission_overrides') is not null then
    execute 'select count(*) from public.user_permission_overrides' into v_overrides;
  end if;

  insert into public.backup_modulo_unificado_fase1_20261201
    (total_permissoes, total_role_permissions, total_overrides)
  select
    (select count(*) from public.permissions),
    (select count(*) from public.role_permissions),
    v_overrides
  where not exists (select 1 from public.backup_modulo_unificado_fase1_20261201);
end
$bkp$;

-- 1) Catalogo CRUD (chaves canonicas modulo.acao)
insert into public.permissions (slug, description) values
  ('dashboard.read','Ver dashboard'),
  ('clients.read','Visualizar clientes'),
  ('clients.create','Cadastrar clientes'),
  ('clients.update','Editar clientes'),
  ('clients.delete','Excluir clientes'),
  ('lawyers.read','Visualizar advogados'),
  ('lawyers.create','Cadastrar advogados'),
  ('lawyers.update','Editar advogados'),
  ('lawyers.delete','Excluir advogados'),
  ('processes.read','Visualizar processos'),
  ('processes.create','Cadastrar processos'),
  ('processes.update','Editar processos'),
  ('processes.delete','Excluir processos'),
  ('contracts.read','Visualizar contratos'),
  ('contracts.create','Cadastrar contratos'),
  ('contracts.update','Editar contratos'),
  ('contracts.delete','Excluir contratos'),
  ('receivables.read','Visualizar contas a receber'),
  ('receivables.create','Registrar recebimentos'),
  ('receivables.update','Editar contas a receber'),
  ('cashflow.read','Visualizar fluxo de caixa'),
  ('products.read','Visualizar produtos'),
  ('products.create','Cadastrar produtos'),
  ('products.update','Editar produtos'),
  ('indicators.read','Visualizar indicadores'),
  ('reports.read','Visualizar relatorios'),
  ('reports.create','Gerar relatorios'),
  ('prazos.read','Visualizar prazos'),
  ('prazos.create','Cadastrar prazos'),
  ('prazos.update','Editar prazos'),
  ('calendario.read','Visualizar calendario'),
  ('calendario.create','Cadastrar compromissos'),
  ('calendario.update','Editar compromissos'),
  ('publicacoes.read','Visualizar publicacoes'),
  ('publicacoes.create','Cadastrar publicacoes'),
  ('publicacoes.update','Editar publicacoes'),
  ('documents.read','Visualizar documentos'),
  ('documents.create','Enviar documentos'),
  ('documents.update','Editar documentos'),
  ('documents.delete','Excluir documentos'),
  ('doc_templates.read','Visualizar modelos de documento'),
  ('doc_templates.create','Cadastrar modelos'),
  ('doc_templates.update','Editar modelos'),
  ('doc_generation.create','Gerar documentos'),
  ('leads.read','Visualizar leads'),
  ('leads.create','Cadastrar leads'),
  ('leads.update','Editar leads'),
  ('users.read','Visualizar usuarios'),
  ('users.create','Cadastrar usuarios'),
  ('users.update','Editar usuarios'),
  ('users.delete','Excluir usuarios'),
  ('settings.read','Visualizar configuracoes'),
  ('settings.update','Alterar configuracoes'),
  ('audit.read','Visualizar auditoria'),
  ('members.manage','Gerenciar membros da empresa'),
  ('backup.create','Executar backup manual')
on conflict (slug) do nothing;

-- 2) Mapa de aliases: legado -> nova chave (p2 cobre varios modulos, como no Sidebar)
create table if not exists public.permission_aliases (
  legacy_slug text not null,
  new_slug text not null,
  primary key (legacy_slug, new_slug)
);

insert into public.permission_aliases (legacy_slug, new_slug) values
  ('access_dashboard','dashboard.read'),
  ('access_clients','clients.read'),
  ('access_processes','processes.read'),
  ('access_finance','receivables.read'),
  ('access_cashflow','cashflow.read'),
  ('access_products','products.read'),
  ('access_indicators','indicators.read'),
  ('access_reports','reports.read'),
  ('access_audit','audit.read'),
  ('access_users','users.read'),
  ('access_settings','settings.read'),
  ('access_documents','documents.read'),
  ('access_doc_templates','doc_templates.read'),
  ('access_doc_generation','doc_generation.create'),
  ('access_lawyers','lawyers.read'),
  ('access_prazos','prazos.read'),
  ('access_calendario','calendario.read'),
  ('access_publicacoes','publicacoes.read'),
  ('access_leads','leads.read'),
  ('p1','dashboard.read'),
  ('p2','clients.read'), ('p2','lawyers.read'), ('p2','processes.read'),
  ('p2','contracts.read'), ('p2','prazos.read'), ('p2','calendario.read'),
  ('p2','products.read'),
  ('p3','receivables.read'), ('p3','cashflow.read'),
  ('p4','publicacoes.read'), ('p4','indicators.read'), ('p4','reports.read'),
  ('p5','contracts.create'), ('p5','contracts.update'),
  ('p6','receivables.create'),
  ('p7','reports.create'),
  ('p8','documents.read'),
  ('p9','users.read'), ('p9','members.manage'),
  ('p10','settings.read'), ('p10','audit.read'),
  ('p11','leads.read'),
  ('p12','backup.create')
on conflict do nothing;

-- 3) Excecoes por pessoa/empresa (substitui semanticamente demo_permissions)
create table if not exists public.user_permission_overrides (
  id bigserial primary key,
  user_id bigint not null,
  organization_id uuid not null,
  permission_slug text not null,
  allow boolean not null,
  expires_at timestamptz,
  granted_by bigint,
  reason text,
  created_at timestamptz not null default now(),
  constraint uq_user_permission_override
    unique (user_id, organization_id, permission_slug),
  constraint fk_upo_permission foreign key (permission_slug)
    references public.permissions(slug) on update cascade
);

create index if not exists ix_upo_user_org
  on public.user_permission_overrides (user_id, organization_id);

grant select, insert, update, delete on public.user_permission_overrides to authenticated;
grant select on public.permission_aliases to authenticated;
grant select on public.permissions to authenticated;

-- 4) Perfis existentes recebem as chaves CRUD (adicivo; role_permissions
--    hoje nao e usado para decidir acesso, apenas como molde).
do $roles$
declare
  r record;
  v_keys text[];
begin
  for r in select id, lower(name) as nm from public.roles loop
    v_keys := case r.nm
      when 'administrador' then array(select slug from public.permissions)
      when 'advogado' then array[
        'dashboard.read','clients.read','clients.create','clients.update',
        'lawyers.read','lawyers.create','lawyers.update',
        'processes.read','processes.create','processes.update',
        'contracts.read','contracts.create','contracts.update',
        'receivables.read','cashflow.read',
        'prazos.read','prazos.create','prazos.update',
        'calendario.read','calendario.create','calendario.update',
        'publicacoes.read','documents.read','documents.create','documents.update',
        'doc_generation.create','indicators.read','reports.read']
      when 'estagiario' then array[
        'dashboard.read','clients.read','clients.create','clients.update',
        'contracts.read','contracts.create','contracts.update',
        'processes.read','prazos.read','calendario.read','documents.read']
      when 'secretaria' then array[
        'dashboard.read','clients.read','clients.update',
        'prazos.read','prazos.update','calendario.read','calendario.update',
        'indicators.read','documents.read']
      else null
    end;

    if v_keys is not null then
      insert into public.role_permissions (role_id, permission_id)
      select r.id, p.id
        from public.permissions p
       where p.slug = any(v_keys)
      on conflict do nothing;
    end if;
  end loop;
end
$roles$;

-- 5) Helper unico. Ainda nao usado por nada: apenas disponibilizado.
create or replace function public.user_can(p_slug text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_key text := lower(btrim(coalesce(p_slug, '')));
  v_user bigint;
  v_org uuid;
  v_role_id bigint;
  v_allow boolean := false;
  v_deny boolean := false;
  v_allow_ext boolean := false;
begin
  if v_key = '' then return false; end if;
  if public._rls_is_superadmin() then return true; end if;

  v_user := public._rls_user_id();
  if v_user is null then return false; end if;
  v_org := public._rls_organization_id();

  if v_org is not null then
    select uo.role_id into v_role_id
      from public.user_organizations uo
     where uo.user_id = v_user
       and uo.organization_id = v_org
       and uo.is_active
     order by uo.id desc
     limit 1;
  end if;

  if v_role_id is not null then
    select exists (
      select 1
        from public.role_permissions rp
        join public.permissions p on p.id = rp.permission_id
       where rp.role_id = v_role_id
         and p.slug = v_key
    ) into v_allow;
  end if;

  if v_org is not null then
    select
      coalesce(bool_or(o.allow), false),
      coalesce(bool_or(not o.allow), false)
      into v_allow_ext, v_deny
      from public.user_permission_overrides o
     where o.user_id = v_user
       and o.organization_id = v_org
       and o.permission_slug = v_key
       and (o.expires_at is null or o.expires_at > now());

    if v_deny then return false; end if;
    if v_allow_ext then return true; end if;
  end if;

  return coalesce(v_allow, false);
end;
$$;

revoke all on function public.user_can(text) from public;
grant execute on function public.user_can(text) to anon, authenticated;

commit;
