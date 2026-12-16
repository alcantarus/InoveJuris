-- PARCEIROS F2 — VERIFY (somente leitura).
select capacity_status, environment, count(*) from public.clients
 group by 1, 2 order by 2, 1;

-- Divergências para revisão (menor sem nascimento / checkbox x idade):
select id, name, "birthDate", "isMinor", capacity_status, environment
  from public.clients
 where (capacity_status = 'menor' and "birthDate" is null)
    or ("birthDate" is not null and capacity_status in ('capaz','menor')
        and coalesce("isMinor", false) <> ("birthDate"::date > current_date - interval '18 years'))
 order by name;
