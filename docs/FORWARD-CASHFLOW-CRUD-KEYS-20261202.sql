-- FORWARD — Cashflow CRUD keys (20261202)
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Objetivo: adicionar chaves granulares de escrita para Fluxo de Caixa.
-- Hoje só existe cashflow.read; isso impede bloquear escrita por CRUD.
--
-- O que muda: insere permissions cashflow.create/update/delete (idempotente)
--   e aliases p6 -> cashflow.create/update/delete (compatível com endurecimento p6:
--   pagamentos/transações financeiras).
-- O que NÃO muda: grants existentes de roles/overrides, dados, policies, produção runtime.
-- Para desfazer: ROLLBACK-CASHFLOW-CRUD-KEYS-20261202.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_cashflow_crud_keys_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  slug text not null,
  description text,
  existed boolean not null
);

insert into public.backup_cashflow_crud_keys_20261202 (slug, description, existed)
select v.slug, p.description, (p.slug is not null)
from (values
  ('cashflow.create'),
  ('cashflow.update'),
  ('cashflow.delete')
) as v(slug)
left join public.permissions p on p.slug = v.slug
where not exists (
  select 1 from public.backup_cashflow_crud_keys_20261202 b where b.slug = v.slug
);

insert into public.permissions (slug, description) values
  ('cashflow.create','Cadastrar lançamentos/contas/categorias financeiras'),
  ('cashflow.update','Editar lançamentos/contas/categorias financeiras'),
  ('cashflow.delete','Excluir lançamentos/contas/categorias financeiras')
on conflict (slug) do nothing;

-- Aliases legados: p6 cobre pagamentos/transações financeiras no endurecimento.
insert into public.permission_aliases (legacy_slug, new_slug) values
  ('p6','cashflow.create'),
  ('p6','cashflow.update'),
  ('p6','cashflow.delete')
on conflict do nothing;

notify pgrst, 'reload schema';

commit;
