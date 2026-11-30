-- ROLLBACK — ACESSO IRRESTRITO: Administrador e Anderson — 02/12/2026
-- Remove o trigger de superadmin e restaura is_superadmin + canAccess* a partir
-- do snapshot em public.backup_acesso_irrestrito_20261202.
-- Nao mexe em policies, RLS nem em outros usuarios.

begin;

do $guard$
begin
  if to_regclass('public.backup_acesso_irrestrito_20261202') is null then
    raise exception 'Abortado: backup_acesso_irrestrito_20261202 nao encontrado.';
  end if;
end
$guard$;

drop trigger if exists trg_enforce_superadmin_env on public.users;
drop function if exists public._enforce_superadmin_env();

do $restore$
declare
  r record;
  c record;
begin
  for r in
    select user_id, snapshot
      from public.backup_acesso_irrestrito_20261202
     order by id
  loop
    -- is_superadmin primeiro: assim o trigger de ambiente demo nao forca
    -- canAccessProdEnv = false durante a restauracao.
    execute format(
      'update public.users set is_superadmin = %L where id = $1',
      coalesce(r.snapshot->>'is_superadmin', 'false')
    ) using r.user_id;

    for c in
      select column_name
        from information_schema.columns
       where table_schema = 'public'
         and table_name = 'users'
         and column_name like 'canAccess%'
    loop
      execute format(
        'update public.users set %I = %L where id = $1',
        c.column_name,
        coalesce(r.snapshot->>c.column_name, 'false')
      ) using r.user_id;
    end loop;
  end loop;
end
$restore$;

notify pgrst, 'reload schema';

commit;
