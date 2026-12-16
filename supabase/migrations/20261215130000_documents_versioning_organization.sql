-- =============================================================================
-- Motor de Documentos - Etapa 1.1: organization_id no versionamento
-- =============================================================================
-- document_templates e multiempresa (organization_id), mas as tabelas criadas
-- na Etapa 1 nao tinham a coluna. Sem ela, a API teria que fazer join em toda
-- consulta para isolar organizacao.
--
-- Idempotente. Nao altera dados das tabelas legadas.
-- =============================================================================

begin;

alter table public.document_template_versions
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;

alter table public.template_variable_bindings
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;

update public.document_template_versions v
set organization_id = t.organization_id
from public.document_templates t
where v.template_id = t.id
  and v.organization_id is null;

update public.template_variable_bindings b
set organization_id = v.organization_id
from public.document_template_versions v
where b.version_id = v.id
  and b.organization_id is null;

create index if not exists idx_dtv_organization
  on public.document_template_versions (organization_id);
create index if not exists idx_tvb_organization
  on public.template_variable_bindings (organization_id);

-- Só exige NOT NULL quando o backfill deixou tudo preenchido.
do $$
begin
  if not exists (select 1 from public.document_template_versions where organization_id is null) then
    alter table public.document_template_versions alter column organization_id set not null;
  end if;
  if not exists (select 1 from public.template_variable_bindings where organization_id is null) then
    alter table public.template_variable_bindings alter column organization_id set not null;
  end if;
end $$;

commit;

-- Validacao:
-- select count(*) from public.document_template_versions where organization_id is null;  -- 0
-- select count(*) from public.template_variable_bindings where organization_id is null;  -- 0
