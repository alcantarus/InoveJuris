-- FORWARD — FASE 3D / LOTE 1B: perfis de produção (PISO + TETO)
-- Data: 02/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- O que muda (ADITIVO — nunca remove nada):
--   A) PISO (paridade): para cada perfil de produção, cada chave legada que
--      ele já tem (access_* / p*) é traduzida para seus aliases CRUD em
--      permission_aliases. Garante que ninguém perde acesso na virada.
--      Resultado esperado: Admin 0, Advogado +1, Estagiário +11,
--      Financeiro +4, Secretária +5 (21 linhas).
--      Observação: a paridade do Estagiário inclui doc_generation.create,
--      porque a flag access_doc_generation já existe hoje.
--   B) TETO (escrita aprovada — Opção 1):
--      Estagiário  -> clients.create, clients.update, contracts.update
--      Secretária  -> clients.update, prazos.update, calendario.update
--
-- O que NÃO muda: nenhuma policy, nenhuma flag canAccess*, nenhum usuário,
--   nenhuma empresa, nenhum perfil de homologação (environment='test').
--   O perfil Administrador de produção não recebe nada (piso = 0 no caso
--   dele e ele não está no teto).
--
-- Idempotente: pode rodar mais de uma vez (on conflict do nothing).
-- Auditoria: public.backup_fase3d_lote1b_added_20261202 guarda exatamente as
--   linhas inseridas por este lote, para ROLLBACK preciso.
-- Para desfazer: ROLLBACK-FASE3D-LOTE1B-PERFIS-20261202.sql
-- Conferir com: VERIFY-FASE3D-LOTE1B-PERFIS-20261202.sql

begin;

-- 0) Auditoria do que este lote inseriu (acesso só por service_role).
create table if not exists public.backup_fase3d_lote1b_added_20261202 (
  role_id bigint not null,
  permission_id bigint not null,
  adicionado_em timestamptz not null default now(),
  primary key (role_id, permission_id)
);
alter table public.backup_fase3d_lote1b_added_20261202 enable row level security;
revoke all on table public.backup_fase3d_lote1b_added_20261202
  from anon, authenticated;

-- 1) PISO — paridade automática: flag legada -> aliases CRUD.
with alvo as (
  select distinct rp.role_id, pc.id as permission_id
    from public.role_permissions rp
    join public.permissions pl
      on pl.id = rp.permission_id
    join public.permission_aliases a
      on a.legacy_slug = pl.slug
    join public.permissions pc
      on pc.slug = a.new_slug
    join public.roles r
      on r.id = rp.role_id
   where r.environment = 'production'
),
ins as (
  insert into public.role_permissions (role_id, permission_id)
  select role_id, permission_id from alvo
  on conflict do nothing
  returning role_id, permission_id
)
insert into public.backup_fase3d_lote1b_added_20261202 (role_id, permission_id)
select role_id, permission_id from ins
on conflict do nothing;

-- 2) TETO — escrita aprovada (somente produção).
--    Casa por prefixo do nome (sem acento) + environment='production'.
with teto(perfil_prefixo, slug) as (
  values
    ('Estagi%', 'clients.create'),
    ('Estagi%', 'clients.update'),
    ('Estagi%', 'contracts.update'),
    ('Secret%', 'clients.update'),
    ('Secret%', 'prazos.update'),
    ('Secret%', 'calendario.update')
),
alvo as (
  select distinct r.id as role_id, p.id as permission_id
    from teto t
    join public.roles r
      on r.name like t.perfil_prefixo
     and r.environment = 'production'
    join public.permissions p
      on p.slug = t.slug
),
ins as (
  insert into public.role_permissions (role_id, permission_id)
  select role_id, permission_id from alvo
  on conflict do nothing
  returning role_id, permission_id
)
insert into public.backup_fase3d_lote1b_added_20261202 (role_id, permission_id)
select role_id, permission_id from ins
on conflict do nothing;

commit;

-- Resumo desta execução (somente leitura).
select r.name as perfil,
       count(*) as chaves_registradas
  from public.backup_fase3d_lote1b_added_20261202 b
  join public.roles r on r.id = b.role_id
 group by r.name
 order by r.name;
