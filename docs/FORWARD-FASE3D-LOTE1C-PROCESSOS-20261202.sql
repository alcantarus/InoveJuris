-- FORWARD — FASE 3D / LOTE 1C: processes.update no perfil Estagiário
-- Data: 02/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- O que muda (ADITIVO): uma linha em role_permissions —
--   perfil Estagiário (production) recebe processes.update ("Editar processos").
-- Não concede create/delete de processos.
--
-- O que NÃO muda: nenhuma policy, flag, usuário ou empresa; homologação
--   (environment='test') intocada; Administrador intocado.
--
-- Idempotente (on conflict do nothing). Auditoria em
--   public.backup_fase3d_lote1c_added_20261202 para ROLLBACK preciso.
-- Para desfazer: ROLLBACK-FASE3D-LOTE1C-PROCESSOS-20261202.sql
-- Conferir com: VERIFY-FASE3D-LOTE1C-PROCESSOS-20261202.sql

begin;

do $guard$
declare
  v_roles integer;
begin
  select count(*) into v_roles
    from public.roles
   where environment = 'production'
     and name like 'Estagi%';
  if v_roles <> 1 then
    raise exception 'Esperava 1 perfil Estagiário em production, achei %', v_roles;
  end if;
  if not exists (select 1 from public.permissions where slug = 'processes.update') then
    raise exception 'Permissão processes.update não existe no catálogo.';
  end if;
end
$guard$;

create table if not exists public.backup_fase3d_lote1c_added_20261202 (
  role_id bigint not null,
  permission_id bigint not null,
  adicionado_em timestamptz not null default now(),
  primary key (role_id, permission_id)
);
alter table public.backup_fase3d_lote1c_added_20261202 enable row level security;
revoke all on table public.backup_fase3d_lote1c_added_20261202
  from anon, authenticated;

with alvo as (
  select r.id as role_id, p.id as permission_id
    from public.roles r
    join public.permissions p on p.slug = 'processes.update'
   where r.environment = 'production'
     and r.name like 'Estagi%'
),
ins as (
  insert into public.role_permissions (role_id, permission_id)
  select role_id, permission_id from alvo
  on conflict do nothing
  returning role_id, permission_id
)
insert into public.backup_fase3d_lote1c_added_20261202 (role_id, permission_id)
select role_id, permission_id from ins
on conflict do nothing;

commit;

select r.name as perfil, p.slug as chave
  from public.backup_fase3d_lote1c_added_20261202 b
  join public.roles r on r.id = b.role_id
  join public.permissions p on p.id = b.permission_id
 order by r.name, p.slug;
