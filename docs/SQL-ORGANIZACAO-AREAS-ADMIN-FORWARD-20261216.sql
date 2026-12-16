-- ============================================================================
-- ORGANIZAÇÃO — ÁREAS DO ADMIN — FORWARD (16/12/2026). IDEMPOTENTE.
--
-- O que faz: para todo vínculo ATIVO role_key='admin' já existente, nos
-- dois ambientes (production e test/homologação), grava
-- access_mode='all_enabled' em organization_member_area_access
-- (atualiza a linha se existir, insere se não existir). É o backfill que
-- a exibição do overview pressupõe: admin vê todas as áreas habilitadas
-- da sua organização/ambiente, inclusive as habilitadas no futuro.
--
-- O que NÃO faz: não cria organização, vínculo, usuário nem área; não
-- toca grants individuais (organization_member_area_grants), vínculos
-- inativos, nem outros cargos. Superadmin sem vínculo admin não ganha
-- linha aqui (a tela já o trata por users.is_superadmin).
--
-- environment + organization_id: derivados do vínculo existente e de
-- organizations.is_demo (test) / senão production; gravados na linha de
-- acesso quando essas colunas existem (Fase 1). Antes de tocar, salva o
-- modo anterior em _organizacao_areas_admin_backup_20261216 (só na
-- primeira vez por vínculo), para o ROLLBACK restaurar exatamente.
--
-- Ordem: VERIFY -> este FORWARD -> VERIFY (admin_sem_all_enabled = 0).
-- Rodar de novo é seguro: nada muda e o backup original é preservado.
-- ============================================================================
begin;

do $$
declare
  v_tem_org boolean;
  v_tem_env boolean;
  v_tem_updated boolean;
  v_tem_created boolean;
  v_set_extra text := '';
  v_cols_extra text := '';
  v_vals_extra text := '';
  v_atualizados integer;
  v_inseridos integer;
begin
  if to_regclass('public.organization_member_area_access') is null then
    raise exception 'Abortado: organization_member_area_access não existe. Aplique a base multiarea antes deste backfill.';
  end if;
  if to_regclass('public.user_organizations') is null
     or to_regclass('public.organizations') is null then
    raise exception 'Abortado: user_organizations/organizations não encontradas.';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public'
                    and table_name = 'organization_member_area_access'
                    and column_name = 'membership_id')
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public'
                       and table_name = 'organization_member_area_access'
                       and column_name = 'access_mode') then
    raise exception 'Abortado: organization_member_area_access sem membership_id/access_mode (VERIFY divergiu).';
  end if;

  select exists (select 1 from information_schema.columns
                  where table_schema = 'public'
                    and table_name = 'organization_member_area_access'
                    and column_name = 'organization_id'),
         exists (select 1 from information_schema.columns
                  where table_schema = 'public'
                    and table_name = 'organization_member_area_access'
                    and column_name = 'environment'),
         exists (select 1 from information_schema.columns
                  where table_schema = 'public'
                    and table_name = 'organization_member_area_access'
                    and column_name = 'updated_at'),
         exists (select 1 from information_schema.columns
                  where table_schema = 'public'
                    and table_name = 'organization_member_area_access'
                    and column_name = 'created_at')
    into v_tem_org, v_tem_env, v_tem_updated, v_tem_created;

  -- Backup do estado anterior (uma vez por vínculo; reaplicar não sobrescreve).
  create table if not exists public._organizacao_areas_admin_backup_20261216 (
    membership_id uuid primary key,
    organization_id uuid not null,
    environment text not null check (environment in ('production', 'test')),
    existia boolean not null,
    access_mode_anterior text,
    aplicado_em timestamptz not null default now()
  );

  insert into public._organizacao_areas_admin_backup_20261216
    (membership_id, organization_id, environment, existia, access_mode_anterior)
  select uo.id,
         uo.organization_id,
         case when o.is_demo then 'test' else 'production' end,
         a.membership_id is not null,
         a.access_mode
    from public.user_organizations uo
    join public.organizations o on o.id = uo.organization_id
    left join public.organization_member_area_access a on a.membership_id = uo.id
   where uo.is_active = true
     and uo.role_key = 'admin'
  on conflict (membership_id) do nothing;

  if v_tem_org then
    v_set_extra := v_set_extra || ', organization_id = uo.organization_id';
    v_cols_extra := v_cols_extra || ', organization_id';
    v_vals_extra := v_vals_extra || ', uo.organization_id';
  end if;
  if v_tem_env then
    v_set_extra := v_set_extra || ', environment = case when o.is_demo then ''test'' else ''production'' end';
    v_cols_extra := v_cols_extra || ', environment';
    v_vals_extra := v_vals_extra || ', case when o.is_demo then ''test'' else ''production'' end';
  end if;
  if v_tem_updated then
    v_set_extra := v_set_extra || ', updated_at = now()';
    v_cols_extra := v_cols_extra || ', updated_at';
    v_vals_extra := v_vals_extra || ', now()';
  end if;
  if v_tem_created then
    v_cols_extra := v_cols_extra || ', created_at';
    v_vals_extra := v_vals_extra || ', now()';
  end if;

  -- Atualiza quem já tem linha (só onde ainda não é all_enabled, ou onde
  -- organization/environment estão divergentes do vínculo).
  execute format(
    'update public.organization_member_area_access a
        set access_mode = ''all_enabled'' %s
       from public.user_organizations uo
       join public.organizations o on o.id = uo.organization_id
      where a.membership_id = uo.id
        and uo.is_active = true
        and uo.role_key = ''admin''
        and a.access_mode is distinct from ''all_enabled''',
    v_set_extra);
  get diagnostics v_atualizados = row_count;

  -- Insere quem não tem linha.
  execute format(
    'insert into public.organization_member_area_access (membership_id, access_mode %s)
     select uo.id, ''all_enabled'' %s
       from public.user_organizations uo
       join public.organizations o on o.id = uo.organization_id
      where uo.is_active = true
        and uo.role_key = ''admin''
        and not exists (select 1 from public.organization_member_area_access a
                         where a.membership_id = uo.id)',
    v_cols_extra, v_vals_extra);
  get diagnostics v_inseridos = row_count;

  raise notice 'Áreas do admin: % vínculo(s) atualizado(s), % inserido(s). Rode o VERIFY: admin_sem_all_enabled deve ser 0 em production e test.',
    v_atualizados, v_inseridos;
end $$;

notify pgrst, 'reload schema';
commit;
