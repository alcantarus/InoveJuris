-- PARCEIROS F2 — FORWARD: capacidade derivada (16/12/2026).
-- capacity_status + emancipação; isMinor vira derivado sincronizado por
-- trigger durante a transição. A faixa impúbere/púbere é calculada da
-- birthDate (lib/parceiros/capacity.ts), não gravada.
begin;

do $$
begin
  if exists (select 1 from public._parceiros_backup_20261216 where fase = 'F2') then
    raise exception 'Abortado: F2 já aplicado.';
  end if;
end $$;
insert into public._parceiros_backup_20261216 (fase, objeto, definicao)
values ('F2', 'marker', 'capacity_status/emancipation');

alter table public.clients
  add column if not exists capacity_status text
    check (capacity_status is null or capacity_status in ('capaz','menor','emancipado','curatelado')),
  add column if not exists emancipation_date date,
  add column if not exists emancipation_basis text;

-- Backfill: curador vigente => curatelado; nascimento manda; checkbox é pista.
update public.clients c
   set capacity_status = case
     when exists (select 1 from public.client_relationships r
                   where r.client_id = c.id and r.relationship_type = 'curador'
                     and (r.valid_until is null or r.valid_until >= current_date))
       then 'curatelado'
     when c."birthDate"::text ~ '^\d{4}-\d{2}-\d{2}'
       then case when substring(c."birthDate"::text, 1, 10)::date > current_date - interval '18 years'
                 then 'menor' else 'capaz' end
     when coalesce(c."isMinor", false) then 'menor'
     else 'capaz'
   end
 where c.capacity_status is null;

create or replace function public.parceiros_sync_capacity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.capacity_status = 'emancipado' then
    new."isMinor" := false;
  elsif new."birthDate"::text ~ '^\d{4}-\d{2}-\d{2}' then
    new."isMinor" := substring(new."birthDate"::text, 1, 10)::date > current_date - interval '18 years';
    if new.capacity_status is null or new.capacity_status in ('capaz','menor') then
      new.capacity_status := case when new."isMinor" then 'menor' else 'capaz' end;
    end if;
  elsif new.capacity_status = 'menor' then
    new."isMinor" := true;
  elsif new.capacity_status = 'capaz' then
    new."isMinor" := false;
  end if;
  return new;
end $$;

drop trigger if exists trg_parceiros_sync_capacity on public.clients;
create trigger trg_parceiros_sync_capacity
  before insert or update of "birthDate", capacity_status, emancipation_date on public.clients
  for each row execute function public.parceiros_sync_capacity();

notify pgrst, 'reload schema';
commit;
