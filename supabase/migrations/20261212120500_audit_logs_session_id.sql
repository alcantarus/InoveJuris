-- Rastreabilidade por sessao na auditoria.
--
-- audit_logs.session_id e preenchido automaticamente a partir do claim
-- session_id do JWT da aplicacao (auth.jwt()), quando presente. Insercoes sem
-- contexto de sessao (ex.: agente local com service role) permanecem nulas.

alter table public.audit_logs
  add column if not exists session_id uuid;

create index if not exists idx_audit_logs_session_id
  on public.audit_logs (session_id);

create or replace function public._audit_fill_session_id()
returns trigger
language plpgsql
set search_path = public, extensions
as $$
declare
  v_claims jsonb;
begin
  if new.session_id is null then
    begin
      v_claims := auth.jwt();
    exception when others then
      v_claims := null;
    end;
    if v_claims is not null and v_claims ? 'session_id' then
      begin
        new.session_id := nullif(v_claims->>'session_id', '')::uuid;
      exception when others then
        new.session_id := null;
      end;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_fill_session_id on public.audit_logs;
create trigger trg_audit_fill_session_id
before insert on public.audit_logs
for each row execute function public._audit_fill_session_id();

