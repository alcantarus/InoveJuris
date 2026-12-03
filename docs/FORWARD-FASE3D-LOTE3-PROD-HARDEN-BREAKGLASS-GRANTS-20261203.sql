-- FORWARD — Fase 3D Lote 3: Hardening grants break_glass_audits — 03/12/2026
-- REGRA: banco único; production/test são valores de environment.
-- Defesa em profundidade: RLS já bloqueia writes, mas grants de authenticated são amplos.
-- Revoga writes/truncate/trigger/references de authenticated; mantém SELECT.
-- PREPARADO, NÃO EXECUTADO.

begin;

revoke insert, update, delete, truncate, references, trigger on public.break_glass_audits from authenticated;
revoke all on public.break_glass_audits from anon;
-- Mantém: authenticated SELECT (RLS limita a superadmin/org admin)

commit;