-- PARCEIROS F4 — VERIFY (somente leitura).
-- Menores em guarda compartilhada com menos de 2 responsáveis vigentes:
select r.client_id, c.name, count(distinct r.related_client_id) as responsaveis_vigentes
  from public.client_relationships r
  join public.clients c on c.id = r.client_id
 where r.valid_until is null
   and lower(coalesce(r.guardianship_type, '')) like '%compartilhada%'
 group by r.client_id, c.name
having count(distinct r.related_client_id) < 2
 order by c.name;

select count(*) as dispensas_registradas from public.shared_custody_waivers;
