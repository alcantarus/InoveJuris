-- ============================================================================
-- FORWARD - Hardening da auditoria de 07/12/2026
--
-- Corrige no BANCO (defesa em profundidade, pois as RPCs são executáveis por
-- `authenticated` diretamente via PostgREST):
--   1) app_admin_impersonate: somente superadmin assume superadmin; alvo
--      precisa pertencer a uma organização do chamador.
--   2) app_admin_save_user: senha nova exige >= 12 caracteres, letra e número.
--   3) app_admin_terminate_session: alvo restrito às organizações do chamador.
--   4) app_admin_trust_device: alvo restrito às organizações do chamador.
--
-- Padrão: cada bloco tem GATE. Se a definição viva não contiver a âncora
-- exatamente 1 vez, a transação inteira aborta sem alterar nada.
-- Backup das definições vivas: public.backup_hardening_audit_20261207.
--
-- Executar no SQL Editor do Supabase.
-- Verificação: docs/VERIFY-HARDENING-AUDIT-20261207.sql
-- Rollback:    docs/ROLLBACK-HARDENING-AUDIT-20261207.sql
-- ============================================================================

begin;

create table if not exists public.backup_hardening_audit_20261207 (
  proname text primary key,
  definicao text not null,
  capturado_em timestamptz not null default now()
);

insert into public.backup_hardening_audit_20261207 (proname, definicao)
select 'app_admin_impersonate',
       pg_get_functiondef(to_regprocedure('public.app_admin_impersonate(uuid,bigint,text,text)'))
where to_regprocedure('public.app_admin_impersonate(uuid,bigint,text,text)') is not null
  and not exists (select 1 from public.backup_hardening_audit_20261207 where proname='app_admin_impersonate');

insert into public.backup_hardening_audit_20261207 (proname, definicao)
select 'app_admin_save_user',
       pg_get_functiondef(to_regprocedure('public.app_admin_save_user(uuid,jsonb)'))
where to_regprocedure('public.app_admin_save_user(uuid,jsonb)') is not null
  and not exists (select 1 from public.backup_hardening_audit_20261207 where proname='app_admin_save_user');

insert into public.backup_hardening_audit_20261207 (proname, definicao)
select 'app_admin_terminate_session',
       pg_get_functiondef(to_regprocedure('public.app_admin_terminate_session(uuid,uuid)'))
where to_regprocedure('public.app_admin_terminate_session(uuid,uuid)') is not null
  and not exists (select 1 from public.backup_hardening_audit_20261207 where proname='app_admin_terminate_session');

insert into public.backup_hardening_audit_20261207 (proname, definicao)
select 'app_admin_trust_device',
       pg_get_functiondef(to_regprocedure('public.app_admin_trust_device(uuid,bigint,text,text,text)'))
where to_regprocedure('public.app_admin_trust_device(uuid,bigint,text,text,text)') is not null
  and not exists (select 1 from public.backup_hardening_audit_20261207 where proname='app_admin_trust_device');

-- ---------------------------------------------------------------------------
-- 1) app_admin_impersonate
-- ---------------------------------------------------------------------------
do $do$
declare
  v_def text;
  v_old text := 'select * into v_target from public.users where id = p_target_user_id;';
  v_new text := $new$select * into v_target from public.users where id = p_target_user_id;

  if coalesce(v_target.is_superadmin, false) and not coalesce(v_admin.is_superadmin, false) then
    return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem assumir um superadministrador.');
  end if;

  if not coalesce(v_admin.is_superadmin, false) and not exists (
    select 1
      from public.user_organizations uo
     where uo.user_id = v_target.id
       and uo.is_active
       and uo.organization_id = (select s.organization_id from public.user_sessions s where s.id = p_session_id)
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;$new$;
begin
  select definicao into v_def from public.backup_hardening_audit_20261207 where proname = 'app_admin_impersonate';
  if v_def is null then
    raise exception 'app_admin_impersonate não encontrada; nada foi alterado.';
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Gate 1: âncora de app_admin_impersonate ausente ou duplicada. Abortando.';
  end if;
  execute replace(v_def, v_old, v_new);
end
$do$;

-- ---------------------------------------------------------------------------
-- 2) app_admin_save_user - política de senha
-- ---------------------------------------------------------------------------
do $do$
declare
  v_def text;
  v_old text := 'v_admin := public._auth_require_admin(p_session_id);';
  v_new text := $new$v_admin := public._auth_require_admin(p_session_id);

  if v_password is not null and (
       length(v_password) < 12
       or v_password !~ '[A-Za-z]'
       or v_password !~ '[0-9]'
     ) then
    return jsonb_build_object('success', false, 'error', 'A senha deve ter ao menos 12 caracteres, incluindo letras e números.');
  end if;$new$;
begin
  select definicao into v_def from public.backup_hardening_audit_20261207 where proname = 'app_admin_save_user';
  if v_def is null then
    raise exception 'app_admin_save_user não encontrada; nada foi alterado.';
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Gate 2: âncora de app_admin_save_user ausente ou duplicada. Abortando.';
  end if;
  execute replace(v_def, v_old, v_new);
end
$do$;

-- ---------------------------------------------------------------------------
-- 3) app_admin_terminate_session - escopo de organização
-- ---------------------------------------------------------------------------
do $do$
declare
  v_def text;
  v_old text := 'v_admin := public._auth_require_admin(p_session_id);';
  v_new text := $new$v_admin := public._auth_require_admin(p_session_id);

  if not coalesce(v_admin.is_superadmin, false) and not exists (
    select 1
      from public.user_sessions s
      join public.user_organizations uo
        on uo.user_id = s.user_id and uo.is_active
     where s.id = p_target_session_id
       and uo.organization_id = (select organization_id from public.user_sessions where id = p_session_id)
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;$new$;
begin
  select definicao into v_def from public.backup_hardening_audit_20261207 where proname = 'app_admin_terminate_session';
  if v_def is null then
    raise exception 'app_admin_terminate_session não encontrada; nada foi alterado.';
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Gate 3: âncora de app_admin_terminate_session ausente ou duplicada. Abortando.';
  end if;
  execute replace(v_def, v_old, v_new);
end
$do$;

-- ---------------------------------------------------------------------------
-- 4) app_admin_trust_device - escopo de organização
-- ---------------------------------------------------------------------------
do $do$
declare
  v_def text;
  v_old text := 'v_admin := public._auth_require_admin(p_session_id);';
  v_new text := $new$v_admin := public._auth_require_admin(p_session_id);

  if not coalesce(v_admin.is_superadmin, false) and not exists (
    select 1
      from public.user_organizations uo
     where uo.user_id = p_target_user_id
       and uo.is_active
       and uo.organization_id = (select organization_id from public.user_sessions where id = p_session_id)
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;$new$;
begin
  select definicao into v_def from public.backup_hardening_audit_20261207 where proname = 'app_admin_trust_device';
  if v_def is null then
    raise exception 'app_admin_trust_device não encontrada; nada foi alterado.';
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Gate 4: âncora de app_admin_trust_device ausente ou duplicada. Abortando.';
  end if;
  execute replace(v_def, v_old, v_new);
end
$do$;

commit;
