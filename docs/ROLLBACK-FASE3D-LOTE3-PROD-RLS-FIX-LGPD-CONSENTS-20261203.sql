-- ROLLBACK — Fix conflito RLS lgpd_consents — 03/12/2026
-- PREPARADO, NÃO EXECUTADO. Restaura policies * none.

begin;

create policy "lgpd_consents delete none" on public.lgpd_consents
  as restrictive for delete to authenticated
  using (false);

create policy "lgpd_consents insert none" on public.lgpd_consents
  as restrictive for insert to authenticated
  with check (false);

create policy "lgpd_consents update none" on public.lgpd_consents
  as restrictive for update to authenticated
  using (false)
  with check (false);

notify pgrst, 'reload schema';

commit;