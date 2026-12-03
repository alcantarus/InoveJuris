-- FORWARD — Merge/remover organização duplicada Alcântara Advocacia — 03/12/2026
-- Canônica (manter): eaf29983-1998-40a4-bd07-03ea09b4adfa
-- Duplicada (remover): 1f60ab9f-0cf1-4799-9341-3384a1c3ffbe
--
-- Diagnóstico 03/12/2026: duplicada tem 1 user_organizations (user_id=2, já existe na canônica)
-- e 1 audit_logs. Sem outros dados.
--
-- PREPARADO, NÃO EXECUTADO. Rodar no SQL Editor.

begin;

create table if not exists public.backup_merge_duplicate_org_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  origem text not null,
  payload jsonb not null
);

-- Backup
insert into public.backup_merge_duplicate_org_20261203 (origem, payload)
select 'organizations', to_jsonb(o)
from public.organizations o
where o.id = '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe';

insert into public.backup_merge_duplicate_org_20261203 (origem, payload)
select 'user_organizations', to_jsonb(uo)
from public.user_organizations uo
where uo.organization_id = '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe';

insert into public.backup_merge_duplicate_org_20261203 (origem, payload)
select 'audit_logs', to_jsonb(a)
from public.audit_logs a
where a.organization_id = '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe';

-- Guarda: aborta se duplicada tiver dados inesperados além dos conhecidos
do $guard$
declare
  v_other text;
begin
  select string_agg(tabela || '(' || qtd_duplicada || ')', ', ')
  into v_other
  from (
    select c.table_name as tabela,
           (xpath('/row/cnt/text()', xml_count))[1]::text::bigint as qtd_duplicada
    from information_schema.columns c
    cross join lateral (
      select query_to_xml(
        format('select count(*) as cnt from public.%I where organization_id = %L', c.table_name, '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe'),
        false, true, ''
      ) as xml_count
    ) x
    where c.table_schema='public' and c.column_name='organization_id'
      and c.table_name not in ('organizations','user_organizations','audit_logs')
  ) s
  where qtd_duplicada > 0;
  if v_other is not null then
    raise exception 'Abortado: duplicada ainda tem dados em outras tabelas: %', v_other;
  end if;
end $guard$;

-- 1) Reaponta audit_logs para canônica
update public.audit_logs
set organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'
where organization_id = '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe';

-- 2) Remove vínculos duplicados (usuário já existe na canônica)
delete from public.user_organizations
where organization_id = '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe';

-- 3) Remove a organização duplicada
delete from public.organizations
where id = '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe';

notify pgrst, 'reload schema';

commit;