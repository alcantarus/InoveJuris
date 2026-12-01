-- =============================================================================
-- FORWARD-ORG-DOCUMENTO-CIDADE-20261201.sql
-- Adiciona documento (CPF/CNPJ), cidade e uf à tabela organizations
-- e atualiza app_unified_save_company para recebê-los.
-- Execute no SQL Editor do Supabase. Agente não executa SQL.
-- =============================================================================

begin;

-- 1) Colunas novas (idempotente)
alter table public.organizations add column if not exists documento text;
alter table public.organizations add column if not exists cidade text;
alter table public.organizations add column if not exists uf text;

-- 2) Backup da definição anterior da RPC
create table if not exists public.backup_app_unified_save_company_doc_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  definicao text not null
);
insert into public.backup_app_unified_save_company_doc_20261201 (definicao)
select pg_get_functiondef('public.app_unified_save_company(uuid,uuid,text,boolean,text)'::regprocedure)
where not exists (select 1 from public.backup_app_unified_save_company_doc_20261201);

-- 3) Recriar a RPC com os novos parâmetros
drop function if exists public.app_unified_save_company(uuid, uuid, text, boolean, text);

create or replace function public.app_unified_save_company(
  p_session_id uuid,
  p_id         uuid,
  p_name       text,
  p_is_demo    boolean,
  p_slug       text default null,
  p_documento  text default null,
  p_cidade     text default null,
  p_uf         text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_company public.organizations%rowtype;
  v_doc     text := nullif(btrim(coalesce(p_documento, '')), '');
  v_cidade  text := nullif(btrim(coalesce(p_cidade, '')), '');
  v_uf      text := nullif(upper(btrim(coalesce(p_uf, '')), ''), '');
begin
  if p_id is null then
    insert into public.organizations (name, slug, is_demo, documento, cidade, uf)
    values (p_name, nullif(p_slug, ''), p_is_demo, v_doc, v_cidade, v_uf)
    returning * into v_company;
  else
    update public.organizations
       set name      = p_name,
           slug      = nullif(p_slug, ''),
           is_demo   = p_is_demo,
           documento = v_doc,
           cidade    = v_cidade,
           uf        = v_uf
     where id = p_id
     returning * into v_company;
  end if;

  return jsonb_build_object(
    'success', true,
    'company', public._auth_company_payload(v_company)
  );
end;
$$;

revoke all on function public.app_unified_save_company(uuid, uuid, text, boolean, text, text, text, text) from public;
grant execute on function public.app_unified_save_company(uuid, uuid, text, boolean, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;