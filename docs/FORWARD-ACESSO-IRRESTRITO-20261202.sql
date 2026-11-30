-- FORWARD — ACESSO IRRESTRITO: Administrador e Anderson — 02/12/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
--
-- Objetivo:
--   1) Administrador (admin@admin.com) e Anderson (alcantarus@gmail.com)
--      ficam is_superadmin = true.
--   2) Todas as colunas canAccess* desses dois ficam true (todos os modulos
--      e os dois ambientes).
--   3) Trigger _enforce_superadmin_env mantem canAccessProdEnv e
--      canAccessTestEnv true para QUALQUER superadmin, em insert ou update.
--      Isso impede que um "Salvar" no /organizacao desligue a flag de novo.
--
-- Por que o erro acontecia:
--   app_switch_environment e app_complete_login comparam a flag CRUA
--   (coalesce(v_user."canAccessProdEnv", true) = false) sem consultar
--   is_superadmin. Com a flag false, nem superadmin entrava em producao.
--
-- O que NAO muda: nenhuma policy, nenhuma RLS, nenhum dado de negocio,
--   nenhum outro usuario. So os 2 emails acima sao atualizados.
-- Backup: public.backup_acesso_irrestrito_20261202 (snapshot jsonb por usuario).
-- Para desfazer: ROLLBACK-ACESSO-IRRESTRITO-20261202.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

-- 1) Guarda: exige exatamente os dois usuarios
do $guard$
declare
  v integer;
begin
  select count(*) into v
    from public.users
   where lower(btrim(email)) in ('admin@admin.com', 'alcantarus@gmail.com');

  if v <> 2 then
    raise exception 'Abortado: esperava 2 usuarios (admin@admin.com, alcantarus@gmail.com), encontrei %.', v;
  end if;
end
$guard$;

-- 2) Backup integral do estado anterior (nunca sobrescreve)
create table if not exists public.backup_acesso_irrestrito_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  user_id bigint not null,
  email text not null,
  snapshot jsonb not null
);

insert into public.backup_acesso_irrestrito_20261202 (user_id, email, snapshot)
select u.id, u.email, to_jsonb(u)
  from public.users u
 where lower(btrim(u.email)) in ('admin@admin.com', 'alcantarus@gmail.com')
   and not exists (
     select 1
       from public.backup_acesso_irrestrito_20261202 b
      where b.user_id = u.id
   );

-- 3) Superadmin + todas as flags canAccess* true
do $fix$
declare
  c record;
  v_emails text[] := array['admin@admin.com', 'alcantarus@gmail.com'];
begin
  update public.users
     set is_superadmin = true
   where lower(btrim(email)) = any (v_emails);

  for c in
    select column_name
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'users'
       and column_name like 'canAccess%'
  loop
    execute format(
      'update public.users set %I = true where lower(btrim(email)) = any ($1)',
      c.column_name
    ) using v_emails;
  end loop;
end
$fix$;

-- 4) Regra duravel: superadmin sempre tem os dois ambientes
create or replace function public._enforce_superadmin_env()
returns trigger
language plpgsql
as $$
begin
  if coalesce(new.is_superadmin, false) then
    new."canAccessProdEnv" := true;
    new."canAccessTestEnv" := true;
  end if;
  return new;
end $$;

drop trigger if exists trg_enforce_superadmin_env on public.users;
create trigger trg_enforce_superadmin_env
before insert or update of "canAccessProdEnv", "canAccessTestEnv", is_superadmin
on public.users
for each row execute function public._enforce_superadmin_env();

-- 5) Conferencia: aborta se algo nao ficou como pedido
do $check$
declare
  c record;
  v integer;
  v_emails text[] := array['admin@admin.com', 'alcantarus@gmail.com'];
begin
  select count(*) into v
    from public.users
   where lower(btrim(email)) = any (v_emails)
     and coalesce(is_superadmin, false)
     and coalesce("canAccessProdEnv", false)
     and coalesce("canAccessTestEnv", false);

  if v <> 2 then
    raise exception 'Falha: % de 2 usuarios com superadmin + producao + homologacao.', v;
  end if;

  for c in
    select column_name
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'users'
       and column_name like 'canAccess%'
  loop
    execute format(
      'select count(*) from public.users where lower(btrim(email)) = any ($1) and not coalesce(%I, false)',
      c.column_name
    ) into v using v_emails;

    if v > 0 then
      raise exception 'Falha: % ficou false em % usuario(s).', c.column_name, v;
    end if;
  end loop;
end
$check$;

notify pgrst, 'reload schema';

commit;
