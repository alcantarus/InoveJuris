-- PARCEIROS F5 — VERIFY (somente leitura).
select alert_type, environment, count(*) filter (where acknowledged_at is null) as abertos,
       count(*) as total
  from public.partner_alerts group by 1, 2 order by 2, 1;

-- Próximos marcos 16/18 em 90 dias (conferência manual):
select id, name, "birthDate", environment
  from public.clients
 where "birthDate"::text ~ '^\d{4}-\d{2}-\d{2}'
   and ((substring("birthDate"::text,1,10)::date + interval '16 years')::date
          between current_date and current_date + 90
     or (substring("birthDate"::text,1,10)::date + interval '18 years')::date
          between current_date and current_date + 90)
 order by name;
