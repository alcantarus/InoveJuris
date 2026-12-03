-- DIAGNÓSTICO — Duplicidade organizations (Alcântara Advocacia) — 03/12/2026
-- Somente leitura. Execute CADA BLOCO separadamente.

-- BLOCO 1: as duas organizações
select id, name, slug, is_demo, documento, cidade, uf, created_at
from public.organizations
where id in (
  'eaf29983-1998-40a4-bd07-03ea09b4adfa', -- canônica/dia a dia
  '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe'  -- duplicada (onboarding)
)
order by created_at;

-- BLOCO 2: vínculos (user_organizations)
select uo.organization_id, uo.user_id, u.name, u.email, uo.role_id, r.name as role_name, uo.is_active, uo.created_at
from public.user_organizations uo
left join public.users u on u.id = uo.user_id
left join public.roles r on r.id = uo.role_id
where uo.organization_id in (
  'eaf29983-1998-40a4-bd07-03ea09b4adfa',
  '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe'
)
order by uo.organization_id, uo.created_at;

-- BLOCO 3: contagem de dados por organization_id nas tabelas com FK/coluna organization_id
-- (gera uma linha por tabela; execute como está)
do $$
declare
  r record;
  v_sql text;
  v_old uuid := 'eaf29983-1998-40a4-bd07-03ea09b4adfa';
  v_new uuid := '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe';
  v_count_old bigint;
  v_count_new bigint;
begin
  create temp table if not exists tmp_org_dup_counts (
    tabela text, col text, qtd_canonica bigint, qtd_duplicada bigint
  ) on commit drop;
  delete from tmp_org_dup_counts;

  for r in
    select table_name, column_name
    from information_schema.columns
    where table_schema='public' and column_name='organization_id'
    order by table_name
  loop
    execute format('select count(*) from public.%I where organization_id = $1', r.table_name) into v_count_old using v_old;
    execute format('select count(*) from public.%I where organization_id = $1', r.table_name) into v_count_new using v_new;
    if v_count_old > 0 or v_count_new > 0 then
      insert into tmp_org_dup_counts values (r.table_name, r.column_name, v_count_old, v_count_new);
    end if;
  end loop;
end $$;

select * from tmp_org_dup_counts order by qtd_duplicada desc, qtd_canonica desc, tabela;