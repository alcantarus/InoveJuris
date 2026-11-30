-- FORWARD — ajuste de slug na criacao de empresa (01/12/2026)
-- Motivo: public.organizations.slug e text NOT NULL e a RPC
--   app_unified_save_company nao informava o campo. Se nao houver default,
--   o INSERT falharia com SQLSTATE 23502.
-- O que muda: recria APENAS app_unified_save_company, gerando o slug a partir
--   do nome (sem acentos, minusculas, hifens) com sufixo curto para unicidade.
--   Se o usuario enviar p_slug, ele e respeitado (normalizado).
-- O que NAO muda: nenhuma outra RPC, policy, tabela ou dado.
-- Backup: public.backup_app_unified_save_company_20261201 (definicao antiga).
-- Para desfazer: ROLLBACK-COMPANY-SLUG-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_app_unified_save_company_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  definicao text not null
);

insert into public.backup_app_unified_save_company_20261201 (definicao)
select pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='app_unified_save_company'
  and not exists (select 1 from public.backup_app_unified_save_company_20261201);

create or replace function public.app_unified_save_company(
  p_session_id uuid, p_id uuid, p_name text, p_is_demo boolean default false,
  p_slug text default null
)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_name text := btrim(coalesce(p_name,''));
  v_slug text;
  v_out uuid;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then return jsonb_build_object('success',false,'error','Sessão inválida.'); end if;
  if not coalesce((v_payload->>'is_superadmin')::boolean,false) then
    return jsonb_build_object('success',false,'error','Acesso negado.');
  end if;
  if v_name = '' then return jsonb_build_object('success',false,'error','Nome obrigatório.'); end if;

  v_slug := lower(btrim(coalesce(p_slug, v_name)));
  v_slug := translate(v_slug,
            'áàâãéêíóôõúüç',
            'aaaaeeiooouuc');
  v_slug := regexp_replace(v_slug, '[^a-z0-9]+', '-', 'g');
  v_slug := btrim(v_slug, '-');
  if v_slug = '' then v_slug := 'empresa'; end if;

  if p_id is null then
    insert into public.organizations (name, slug, is_demo)
    values (v_name, v_slug || '-' || substr(md5(now()::text || v_name),1,6), coalesce(p_is_demo,false))
    returning id into v_out;
  else
    update public.organizations
       set name=v_name,
           slug=case when p_slug is null or btrim(p_slug)='' then slug
                     else v_slug || '-' || substr(md5(p_id::text || v_name),1,4) end,
           is_demo=coalesce(p_is_demo,is_demo)
     where id=p_id returning id into v_out;
    if v_out is null then return jsonb_build_object('success',false,'error','Empresa não encontrada.'); end if;
  end if;

  insert into public.audit_logs (table_name,record_id,action,performed_by,environment,new_data,performed_at)
  values ('organizations',v_out::text,case when p_id is null then 'create' else 'update' end,
          (v_payload->>'id')::bigint, public._rls_environment(),
          jsonb_build_object('name',v_name,'slug',v_slug,'is_demo',p_is_demo), now());

  return jsonb_build_object('success',true,'id',v_out,'slug',v_slug);
end $$;

revoke all on function public.app_unified_save_company(uuid,uuid,text,boolean,text) from public;
grant execute on function public.app_unified_save_company(uuid,uuid,text,boolean,text) to authenticated;

commit;
