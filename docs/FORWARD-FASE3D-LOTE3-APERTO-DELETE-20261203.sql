-- FORWARD — FASE 3D / LOTE 3: aperto de deletes fora de Administrador
-- Data: 03/12/2026
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
--
-- Contexto: a matriz de perfis (VERIFY-FASE3D-LOTE3-MATRIZ-PERFIS-PROD-20261203)
-- acusou FALHA_DELETE_FORA_ADMIN após o espelhamento aditivo. Decisão: manter
-- *.delete apenas para perfis Administrador (superadmin é flag de usuário,
-- não grant de role). Este forward remove grants *.delete de perfis não-admin.
--
-- O que muda (RESTRITIVO, cirúrgico):
--   - Remove de role_permissions os grants de indicators.delete, prazos.delete
--     e tasks.delete para roles cujo nome NÃO começa com "Administr".
--   - Aplica em TODOS os ambientes para consistência.
--
-- O que NAO muda:
--   - Não remove nenhuma chave do catálogo.
--   - Não remove deletes do perfil Administrador.
--   - Não toca em outras chaves.
--
-- Backup: public.backup_fase3d_lote3_aperto_delete_20261203 guarda as linhas
-- removidas para rollback preciso.
-- Idempotente: rodar novamente não remove nada além do que já foi removido.
-- Rollback: ROLLBACK-FASE3D-LOTE3-APERTO-DELETE-20261203.sql
-- Conferir: VERIFY-FASE3D-LOTE3-APERTO-DELETE-20261203.sql

begin;

create table if not exists public.backup_fase3d_lote3_aperto_delete_20261203 (
  role_id bigint not null,
  permission_id bigint not null,
  environment text,
  role_name text,
  slug text not null,
  removido_em timestamptz not null default now(),
  primary key (role_id, permission_id)
);
alter table public.backup_fase3d_lote3_aperto_delete_20261203 enable row level security;
revoke all on table public.backup_fase3d_lote3_aperto_delete_20261203
  from anon, authenticated;

with alvo as (
  select rp.role_id, rp.permission_id, r.environment, r.name as role_name, p.slug
    from public.role_permissions rp
    join public.roles r on r.id = rp.role_id
    join public.permissions p on p.id = rp.permission_id
   where p.slug in ('indicators.delete', 'prazos.delete', 'tasks.delete')
     and r.name not like 'Administr%'
),
bk as (
  insert into public.backup_fase3d_lote3_aperto_delete_20261203
    (role_id, permission_id, environment, role_name, slug)
  select role_id, permission_id, environment, role_name, slug
    from alvo
  on conflict do nothing
  returning role_id, permission_id
)
delete from public.role_permissions rp
 using bk
 where rp.role_id = bk.role_id
   and rp.permission_id = bk.permission_id;

commit;

-- Resumo desta execucao (somente leitura).
select environment, role_name as perfil, slug, count(*) as linhas_removidas
  from public.backup_fase3d_lote3_aperto_delete_20261203
 group by environment, role_name, slug
 order by environment, role_name, slug;
