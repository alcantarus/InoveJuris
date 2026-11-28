-- ============================================================================
-- FORWARD — auditoria com organization_id (exclusão das 704 linhas antigas)
-- 28/11/2026 — PREPARADO, NÃO EXECUTADO
--
-- Decisão explícita do usuário: excluir as 704 linhas existentes de
-- audit_logs em vez de fazer backfill. Antes do DELETE, faz backup integral
-- em tabela no banco (não colado no chat) e trava um gate de contagem.
--
-- Depois: coluna organization_id + trigger existente preenchendo a org das
-- novas linhas a partir de environment. Nenhum dado de negócio é alterado.
-- ============================================================================

begin;

-- 1. Backup integral das linhas atuais (somente no banco).
create table if not exists public.backup_audit_logs_exclusao_20261128 as
select * from public.audit_logs;

do $guard$
declare
  v_backup bigint;
  v_atual  bigint;
begin
  select count(*) into v_backup
    from public.backup_audit_logs_exclusao_20261128;

  select count(*) into v_atual
    from public.audit_logs;

  if v_backup <> 704 then
    raise exception
      'Abortado: backup tem % linhas; esperado 704. Não apagar nada.',
      v_backup;
  end if;

  if v_atual <> 704 then
    raise exception
      'Abortado: audit_logs tem % linhas; esperado 704. Remedir antes de apagar.',
      v_atual;
  end if;
end
$guard$;

-- 2. Coluna nova (nullable) e índice para consultas por tenant.
alter table public.audit_logs
  add column if not exists organization_id uuid
  references public.organizations(id) on delete set null;

create index if not exists idx_audit_logs_organization_environment
  on public.audit_logs (organization_id, environment);

-- 3. Trigger para preencher organization_id em todo INSERT futuro.
drop trigger if exists trg_fill_organization_id on public.audit_logs;

create trigger trg_fill_organization_id
  before insert on public.audit_logs
  for each row execute function public.fn_fill_organization_id_on_insert();

-- 4. Exclusão autorizada das 704 linhas antigas.
delete from public.audit_logs;

select current_database() as database,
       (select count(*) from public.audit_logs) as linhas_restantes,
       (select count(*) from public.backup_audit_logs_exclusao_20261128) as linhas_no_backup,
       (select count(*) from information_schema.columns
         where table_schema = 'public'
           and table_name = 'audit_logs'
           and column_name = 'organization_id') as coluna_org,
       (select count(*) from pg_trigger
         where tgrelid = 'public.audit_logs'::regclass
           and tgname = 'trg_fill_organization_id'
           and not tgisinternal) as trigger_org;

commit;
