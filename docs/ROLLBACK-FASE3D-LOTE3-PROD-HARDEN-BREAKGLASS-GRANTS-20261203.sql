-- ROLLBACK — Hardening grants break_glass_audits — 03/12/2026
-- PREPARADO, NÃO EXECUTADO. Restaura grants observados no diagnóstico 03/12.

begin;

grant select, insert, update, delete, references, trigger, truncate on public.break_glass_audits to authenticated;

commit;