-- FORWARD — Fix _auth_company_payload ausente em app_unified_save_company — 03/12/2026
-- Erro: function public._auth_company_payload(organizations) does not exist
-- Correção: retorna company inline via jsonb_build_object.
-- PREPARADO, NÃO EXECUTADO.

begin;

create table if not exists public.backup_app_unified_save_company_payloadfix_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  definicao text not null
);

insert into public.backup_app_unified_save_company_payloadfix_20261203 (definicao)
select pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='app_unified_save_company'
  and pg_get_function_identity_arguments(p.oid) like '%p_slug%'
  and not exists (select 1 from public.backup_app_unified_save_company_payloadfix_20261203);

CREATE OR REPLACE FUNCTION public.app_unified_save_company(p_session_id uuid, p_id uuid, p_name text, p_is_demo boolean, p_slug text DEFAULT NULL::text, p_documento text DEFAULT NULL::text, p_cidade text DEFAULT NULL::text, p_uf text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_company public.organizations%rowtype;
  v_doc     text := nullif(btrim(coalesce(p_documento, '')), '');
  v_cidade  text := nullif(btrim(coalesce(p_cidade, '')), '');
  v_uf      text := nullif(upper(btrim(coalesce(p_uf, ''))), '');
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
    'id', v_company.id,
    'company', jsonb_build_object(
      'id', v_company.id,
      'name', v_company.name,
      'slug', v_company.slug,
      'is_demo', v_company.is_demo,
      'documento', v_company.documento,
      'cidade', v_company.cidade,
      'uf', v_company.uf
    )
  );
end;
$function$;

revoke all on function public.app_unified_save_company(uuid, uuid, text, boolean, text, text, text, text) from public;
grant execute on function public.app_unified_save_company(uuid, uuid, text, boolean, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;