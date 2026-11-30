-- Diagnostico do erro "Nao foi possivel concluir (app_unified_link_member)"
-- com vinculo em empresa de homologacao. ROLLBACK no fim: nada e gravado.

begin;

-- 1) O que a RPC faria com a organizacao demo (sem gravar)
select
  o.id, o.name, o.slug, o.is_demo,
  case when coalesce(o.is_demo,false) then 'test' else 'production' end as ambiente_derivado,
  (select count(*) from public.roles r
    where r.environment = case when coalesce(o.is_demo,false) then 'test' else 'production' end) as perfis_no_ambiente
from public.organizations o
where o.is_demo;

-- 2) Colunas da organizacao demo
select column_name, data_type
from information_schema.columns
where table_schema='public' and table_name='organizations'
order by ordinal_position;

-- 3) Chamada controlada (substitua 1 pelo id da pessoa que tentou vincular)
select public.app_unified_link_member(
  (select id from public.user_sessions where logout_at is null order by login_at desc limit 1),
  1,
  (select id from public.organizations where is_demo limit 1)
) as resultado;

rollback;
