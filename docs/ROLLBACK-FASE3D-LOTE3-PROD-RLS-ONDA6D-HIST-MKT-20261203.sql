-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6D (Histórico/Marketing) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud process_deadline_history select" on public.process_deadline_history;
drop policy if exists "L3 prod crud process_deadline_history insert" on public.process_deadline_history;
drop policy if exists "L3 prod crud process_deadline_history update" on public.process_deadline_history;
drop policy if exists "L3 prod crud process_deadline_history delete" on public.process_deadline_history;
drop policy if exists "L3 prod crud birthday_templates select" on public.birthday_templates;
drop policy if exists "L3 prod crud birthday_templates insert" on public.birthday_templates;
drop policy if exists "L3 prod crud birthday_templates update" on public.birthday_templates;
drop policy if exists "L3 prod crud birthday_templates delete" on public.birthday_templates;
drop policy if exists "L3 prod crud birthday_messages select" on public.birthday_messages;
drop policy if exists "L3 prod crud birthday_messages insert" on public.birthday_messages;
drop policy if exists "L3 prod crud birthday_messages update" on public.birthday_messages;
drop policy if exists "L3 prod crud birthday_messages delete" on public.birthday_messages;
drop policy if exists "L3 prod crud marketing_logs select" on public.marketing_logs;
drop policy if exists "L3 prod crud marketing_logs insert" on public.marketing_logs;
drop policy if exists "L3 prod crud marketing_logs update" on public.marketing_logs;
drop policy if exists "L3 prod crud marketing_logs delete" on public.marketing_logs;

notify pgrst, 'reload schema';
commit;
